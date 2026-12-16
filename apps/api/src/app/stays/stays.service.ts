import { Injectable } from '@nestjs/common';
import { Property as PropertyRow, Stay as StayRow } from '@tpma-api/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from '../properties/properties.service';
import { Stay, StayStatus } from './stay.model';

const DAY_MS = 86_400_000;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class StaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly properties: PropertiesService,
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

  private toStay(row: StayRow & { property: PropertyRow }, today: string): Stay {
    const checkIn = isoDate(row.checkIn);
    const checkOut = isoDate(row.checkOut);
    const nights = Math.round((row.checkOut.getTime() - row.checkIn.getTime()) / DAY_MS);
    const status =
      today < checkIn ? StayStatus.UPCOMING
      : today >= checkOut ? StayStatus.COMPLETED
      : StayStatus.IN_PROGRESS;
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
    };
  }
}
