import {ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import { Lease as LeaseRow, Property as PropertyRow } from '@tpma-api/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from '../properties/properties.service';
import { Lease, LeaseStatus } from './lease.model';
import { hasOrgAccess, KeycloakToken } from "../auth/entitlements";

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class LeasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly properties: PropertiesService,
  ) {}

  async findForResident(residentSub: string): Promise<Lease[]> {
    const rows = await this.prisma.lease.findMany({
      where: { residentSub },
      include: { property: true },
      orderBy: { startDate: 'desc' },
    });
    const today = isoDate(new Date());
    return rows.map((row) => this.toLease(row, today));
  }

  private toLease(row: LeaseRow & { property: PropertyRow }, today: string): Lease {
    const startDate = isoDate(row.startDate);
    const endDate = isoDate(row.endDate);
    let status: LeaseStatus;
    if (today < startDate) {
      status = LeaseStatus.UPCOMING;
    } else if (today > endDate) {
      status = LeaseStatus.ENDED;
    } else {
      status = LeaseStatus.ACTIVE;
    }
    return {
      id: row.id,
      property: this.properties.toProperty(row.property),
      startDate,
      endDate,
      rentCents: row.rentCents,
      depositCents: row.depositCents,
      status,
      residentSub: row.residentSub
    };
  }

  async findByOrg(org: string): Promise<Lease[]> {
    const rows = await this.prisma.lease.findMany({
      where: { property: { org } },
      include: { property: true },
      orderBy: { startDate: 'desc' },
    });
    const today = isoDate(new Date());
    return rows.map((row) => this.toLease(row, today));
  }

  async deleteLease(id: string, user: KeycloakToken): Promise<boolean> {
    const row = await this.prisma.lease.findUnique({
      where: { id },
      include: { property: true },
    });
    if (!row) throw new NotFoundException('Lease not found.');
    if (!hasOrgAccess(user, row.property.org)) {
      throw new ForbiddenException('Not authorized to delete leases for this organization.');
    }
    await this.prisma.lease.delete({ where: { id } });
    return true;
  }
}
