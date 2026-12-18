import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException
} from '@nestjs/common';
import { Property as PropertyRow, RatePeriod, Stay as StayRow } from '@tpma-api/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from '../properties/properties.service';
import { BookedRange, BookStayInput, Stay, StayStatus } from './stay.model';
import { KeycloakAdminService } from '../auth/services/keycloak-admin.service';
import { FlagsService } from '../flags/flags.service'
import { hasOrgAccess, KeycloakToken } from "../auth/entitlements";

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

function parseIsoDate(value: string, label: string): Date {
  if (!ISO_DATE_RE.test(value)) {
    throw new BadRequestException(`${label} must be YYYY-MM-DD.`);
  }
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || isoDate(d) !== value) {
    throw new BadRequestException(`${label} is not a valid calendar date.`);
  }
  return d;
}

function isOverlapError(err: unknown): boolean {
  let text = '';
  if (err instanceof Error) {
    text = err.message;
  } else if (typeof err === 'string') {
    text = err;
  }
  if (text.includes('stay_no_overlapping_dates') || text.includes('23P01')) {
    return true;
  }
  const cause = (
    err as { meta?: { driverAdapterError?: { cause?: { originalCode?: string; code?: string } } } }
  )?.meta?.driverAdapterError?.cause;
  return cause?.originalCode === '23P01' || cause?.code === '23P01';
}

@Injectable()
export class StaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly properties: PropertiesService,
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly flags: FlagsService,
  ) {}

  async findForGuest(guestSub: string): Promise<Stay[]> {
    const rows = await this.prisma.stay.findMany({
      where: { guestSub },
      include: { property: true },
      orderBy: { checkIn: 'desc' },
    });
    const today = isoDate(new Date());
    return rows.map((row) => this.toStay(row, today));
  }

  async findBookedRanges(propertyId: string): Promise<BookedRange[]> {
    const today = new Date(`${isoDate(new Date())}T00:00:00.000Z`);
    const rows = await this.prisma.stay.findMany({
      where: { propertyId, checkOut: { gt: today } },
      select: { checkIn: true, checkOut: true },
      orderBy: { checkIn: 'asc' },
    });
    return rows.map((r) => ({ checkIn: isoDate(r.checkIn), checkOut: isoDate(r.checkOut) }));
  }

  async bookStay(
    guestSub: string,
    input: BookStayInput,
    currentRoles: string[],
    currentOrgs: string[],
  ): Promise<Stay> {
    const checkIn = parseIsoDate(input.checkIn, 'checkIn');
    const checkOut = parseIsoDate(input.checkOut, 'checkOut');
    const today = isoDate(new Date());
    if (input.checkIn < today) {
      throw new BadRequestException('Check-in cannot be in the past.');
    }
    if (input.checkOut <= input.checkIn) {
      throw new BadRequestException('Check-out must be after check-in.');
    }
    if (!Number.isInteger(input.guestCount) || input.guestCount < 1 || input.guestCount > 20) {
      throw new BadRequestException('Guest count must be between 1 and 20.');
    }

    const property = await this.prisma.property.findUnique({ where: { id: input.propertyId } });
    if (!property) {
      throw new NotFoundException('Property not found.');
    }
    if (property.ratePeriod !== RatePeriod.NIGHT) {
      throw new BadRequestException('Only nightly vacation rentals can be booked.');
    }
    if (!this.flags.isEnabled(property.org, 'bookings.short_term')) {
      throw new ForbiddenException('Short-term bookings are currently disabled for this organization.');
    }

    let row: StayRow & { property: PropertyRow };
    try {
      row = await this.prisma.stay.create({
        data: {
          propertyId: property.id,
          guestSub,
          checkIn,
          checkOut,
          guestCount: input.guestCount,
          nightlyRateCents: property.rateCents,
          cleaningFeeCents: property.cleaningFeeCents ?? 0,
        },
        include: { property: true },
      });
    } catch (err) {
      if (isOverlapError(err)) {
        throw new ConflictException('Those dates are already booked.');
      }
      throw err;
    }

    const needsOnboarding =
      !currentRoles.includes('GUEST') || !currentOrgs.includes(property.org);
    if (needsOnboarding) {
      try {
        await this.keycloakAdmin.grantGuestAccess(guestSub, property.org);
      } catch (onboardErr) {
        await this.prisma.stay.delete({ where: { id: row.id } }).catch(() => undefined);
        throw onboardErr;
      }
    }

    return this.toStay(row, today);
  }

  private toStay(row: StayRow & { property: PropertyRow }, today: string): Stay {
    const checkIn = isoDate(row.checkIn);
    const checkOut = isoDate(row.checkOut);
    const nights = Math.round((row.checkOut.getTime() - row.checkIn.getTime()) / DAY_MS);
    let status: StayStatus;
    if (today < checkIn) {
      status = StayStatus.UPCOMING;
    } else if (today >= checkOut) {
      status = StayStatus.COMPLETED;
    } else {
      status = StayStatus.IN_PROGRESS;
    }
    return {
      id: row.id,
      property: this.properties.toProperty(row.property),
      checkIn,
      checkOut,
      nights,
      guestCount: row.guestCount,
      nightlyRateCents: row.nightlyRateCents,
      cleaningFeeCents: row.cleaningFeeCents,
      totalCents: nights * row.nightlyRateCents + row.cleaningFeeCents,
      status,
      guestSub: row.guestSub
    };
  }

  async findByOrg(org: string): Promise<Stay[]> {
    const rows = await this.prisma.stay.findMany({
      where: { property: { org } },
      include: { property: true },
      orderBy: { checkIn: 'desc' },
    });
    const today = isoDate(new Date());
    return rows.map((row) => this.toStay(row, today));
  }

  async deleteStay(id: string, user: KeycloakToken): Promise<boolean> {
    const row = await this.prisma.stay.findUnique({
      where: { id },
      include: { property: true },
    });
    if (!row) throw new NotFoundException('Stay not found.');
    if (!hasOrgAccess(user, row.property.org)) {
      throw new ForbiddenException('Not authorized to delete stays for this organization.');
    }
    await this.prisma.stay.delete({ where: { id } });
    return true;
  }
}
