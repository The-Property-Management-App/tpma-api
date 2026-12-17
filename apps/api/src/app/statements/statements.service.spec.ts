import { PrismaService } from '../prisma/prisma.service';
import { StatementLineKind, StatementStatus } from './statement.model';
import { StatementsService } from './statements.service';

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

type Lease = { id: string; startDate: Date; endDate: Date; rentCents: number };
type Stay = { id: string; checkIn: Date; checkOut: Date; nightlyRateCents: number };

function property(overrides: { id?: string; org?: string; name?: string; managementFeeBps?: number | null; leases?: Lease[]; stays?: Stay[] } = {}) {
  return { id: 'hw-1', org: 'havenwood', name: 'Oakridge', managementFeeBps: 1000, leases: [], stays: [], ...overrides };
}
const lease = (id: string, start: string, end: string, rentCents = 200000): Lease => ({ id, startDate: d(start), endDate: d(end), rentCents });
const stay = (id: string, checkIn: string, checkOut: string, nightlyRateCents = 30000): Stay => ({ id, checkIn: d(checkIn), checkOut: d(checkOut), nightlyRateCents });

describe('StatementsService', () => {
  let prisma: { property: { findMany: ReturnType<typeof vi.fn> } };
  let service: StatementsService;

  const statementsFor = async (...properties: ReturnType<typeof property>[]) => {
    prisma.property.findMany.mockResolvedValue(properties);
    return service.findForOwner('owner-1');
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    prisma = { property: { findMany: vi.fn(async () => []) } };
    service = new StatementsService(prisma as unknown as PrismaService);
  });

  afterEach(() => vi.useRealTimers());

  it("loads the owner's properties with their leases and stays", async () => {
    await service.findForOwner('owner-1');
    expect(prisma.property.findMany).toHaveBeenCalledWith({
      where: { ownerSub: 'owner-1' },
      include: { leases: true, stays: true },
    });
  });

  it('returns no statements for an owner with no income', async () => {
    await expect(statementsFor(property())).resolves.toEqual([]);
  });

  describe('rent', () => {
    it('adds one RENT line per month on the 1st, up to the current month', async () => {
      const result = await statementsFor(property({ leases: [lease('l1', '2026-04-01', '2026-12-31')] }));
      expect(result.map((s) => s.period)).toEqual(['2026-06', '2026-05', '2026-04']);
      expect(result[0].lines).toEqual([
        { kind: StatementLineKind.RENT, sourceId: 'l1', propertyId: 'hw-1', propertyName: 'Oakridge', nights: null, grossCents: 200000, feeCents: 20000 },
      ]);
    });

    it('starts billing the month after a mid-month start', async () => {
      const result = await statementsFor(property({ leases: [lease('l1', '2026-04-15', '2026-12-31')] }));
      expect(result.map((s) => s.period)).toEqual(['2026-06', '2026-05']);
    });

    it('stops after the last 1st on or before the end date', async () => {
      const result = await statementsFor(property({ leases: [lease('l1', '2026-01-01', '2026-03-01')] }));
      expect(result.map((s) => s.period)).toEqual(['2026-03', '2026-02', '2026-01']);
    });

    it('bills nothing for a lease that starts and ends inside one month after the 1st', async () => {
      await expect(statementsFor(property({ leases: [lease('l1', '2026-05-10', '2026-05-20')] }))).resolves.toEqual([]);
    });
  });

  describe('stays', () => {
    it('counts nights in the month of each night, not counting check-out day', async () => {
      const result = await statementsFor(property({ stays: [stay('s1', '2026-05-30', '2026-06-02')] }));
      const lines = Object.fromEntries(result.map((s) => [s.period, s.lines[0]]));
      expect(lines['2026-05']).toMatchObject({ kind: StatementLineKind.STAY, sourceId: 's1', nights: 2, grossCents: 60000, feeCents: 6000 });
      expect(lines['2026-06']).toMatchObject({ nights: 1, grossCents: 30000, feeCents: 3000 });
    });

    it('drops nights in future months', async () => {
      const result = await statementsFor(property({ stays: [stay('s1', '2026-06-29', '2026-07-03')] }));
      expect(result.map((s) => [s.period, s.lines[0].nights])).toEqual([['2026-06', 2]]);
    });
  });

  describe('fees and totals', () => {
    it('rounds the management fee to the nearest cent', async () => {
      const [s] = await statementsFor(property({ managementFeeBps: 1000, stays: [stay('s1', '2026-06-01', '2026-06-02', 12345)] }));
      expect(s.lines[0].feeCents).toBe(1235);
    });

    it('charges no fee when the property has no fee rate', async () => {
      const [s] = await statementsFor(property({ managementFeeBps: null, leases: [lease('l1', '2026-06-01', '2026-12-31')] }));
      expect(s).toMatchObject({ grossCents: 200000, managementFeeCents: 0, netCents: 200000 });
    });

    it('sums lines from every property in the same org and month', async () => {
      const [s] = await statementsFor(
        property({ id: 'hw-1', leases: [lease('l1', '2026-06-01', '2026-12-31', 200000)] }),
        property({ id: 'hw-2', name: 'Maple', managementFeeBps: 500, stays: [stay('s1', '2026-06-05', '2026-06-08', 10000)] }),
      );
      expect(s.id).toBe('havenwood-2026-06');
      expect(s.lines.map((l) => l.propertyId)).toEqual(['hw-1', 'hw-2']);
      expect(s).toMatchObject({ grossCents: 230000, managementFeeCents: 21500, netCents: 208500 });
    });
  });

  describe('grouping and ordering', () => {
    it('marks past months CLOSED and the current month OPEN', async () => {
      const result = await statementsFor(property({ leases: [lease('l1', '2026-05-01', '2026-12-31')] }));
      expect(result.map((s) => [s.period, s.status])).toEqual([
        ['2026-06', StatementStatus.OPEN],
        ['2026-05', StatementStatus.CLOSED],
      ]);
    });

    it('keeps orgs separate and sorts by period desc, then org', async () => {
      const result = await statementsFor(
        property({ id: 'pp-1', org: 'palmetto-pearl', stays: [stay('s1', '2026-05-10', '2026-05-11')] }),
        property({ id: 'hw-1', org: 'havenwood', leases: [lease('l1', '2026-05-01', '2026-06-30')] }),
      );
      expect(result.map((s) => s.id)).toEqual(['havenwood-2026-06', 'havenwood-2026-05', 'palmetto-pearl-2026-05']);
      expect(result.map((s) => s.org)).toEqual(['havenwood', 'havenwood', 'palmetto-pearl']);
    });
  });
});
