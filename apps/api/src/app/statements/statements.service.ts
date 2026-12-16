import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Statement, StatementLine, StatementLineKind, StatementStatus } from './statement.model';

const DAY_MS = 86_400_000;
const periodOf = (d: Date) => d.toISOString().slice(0, 7);

@Injectable()
export class StatementsService {
  constructor(private readonly prisma: PrismaService) {}

  async findForOwner(ownerSub: string): Promise<Statement[]> {
    const properties = await this.prisma.property.findMany({
      where: { ownerSub },
      include: { leases: true, stays: true },
    });
    const currentPeriod = periodOf(new Date());
    const groups = new Map<string, { org: string; period: string; lines: StatementLine[] }>();

    const add = (org: string, period: string, line: StatementLine) => {
      if (period > currentPeriod) return;
      const id = `${org}-${period}`;
      const group = groups.get(id) ?? { org, period, lines: [] };
      group.lines.push(line);
      groups.set(id, group);
    };

    for (const p of properties) {
      const fee = (gross: number) => Math.round((gross * (p.managementFeeBps ?? 0)) / 10_000);

      for (const lease of p.leases) {
        for (const monthStart of rentMonths(lease.startDate, lease.endDate)) {
          add(p.org, periodOf(monthStart), {
            kind: StatementLineKind.RENT,
            sourceId: lease.id,
            propertyId: p.id,
            propertyName: p.name,
            nights: null,
            grossCents: lease.rentCents,
            feeCents: fee(lease.rentCents),
          });
        }
      }

      for (const stay of p.stays) {
        for (const [period, nights] of nightsByPeriod(stay.checkIn, stay.checkOut)) {
          const gross = nights * stay.nightlyRateCents;
          add(p.org, period, {
            kind: StatementLineKind.STAY,
            sourceId: stay.id,
            propertyId: p.id,
            propertyName: p.name,
            nights,
            grossCents: gross,
            feeCents: fee(gross),
          });
        }
      }
    }

    return [...groups.entries()]
      .map(([id, g]) => {
        const grossCents = g.lines.reduce((sum, l) => sum + l.grossCents, 0);
        const managementFeeCents = g.lines.reduce((sum, l) => sum + l.feeCents, 0);
        return {
          id,
          org: g.org,
          period: g.period,
          status: g.period < currentPeriod ? StatementStatus.CLOSED : StatementStatus.OPEN,
          grossCents,
          managementFeeCents,
          netCents: grossCents - managementFeeCents,
          lines: g.lines,
        };
      })
      .sort((a, b) => b.period.localeCompare(a.period) || a.org.localeCompare(b.org));
  }
}

/** The 1st of each month the lease is active on, in UTC. */
function rentMonths(start: Date, end: Date): Date[] {
  const months: Date[] = [];
  const offset = start.getUTCDate() === 1 ? 0 : 1;
  let m = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, 1));
  while (m <= end) {
    months.push(m);
    m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
  }
  return months;
}

/** Nights per "YYYY-MM"; each night counts in the month of its date. Checkout day isn't a night. */
function nightsByPeriod(checkIn: Date, checkOut: Date): Map<string, number> {
  const counts = new Map<string, number>();
  for (let t = checkIn.getTime(); t < checkOut.getTime(); t += DAY_MS) {
    const period = periodOf(new Date(t));
    counts.set(period, (counts.get(period) ?? 0) + 1);
  }
  return counts;
}
