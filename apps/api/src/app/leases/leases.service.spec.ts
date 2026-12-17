import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from '../properties/properties.service';
import { LeaseStatus } from './lease.model';
import { LeasesService } from './leases.service';

describe('LeasesService', () => {
  const property = { id: 'hw-2', name: 'Mapped' };
  let prisma: { lease: { findMany: ReturnType<typeof vi.fn> } };
  let properties: { toProperty: ReturnType<typeof vi.fn> };
  let service: LeasesService;

  const lease = (startDate: string, endDate: string, id = 'l1') => ({
    id,
    propertyId: 'hw-2',
    residentSub: 'res-1',
    startDate: new Date(`${startDate}T00:00:00Z`),
    endDate: new Date(`${endDate}T00:00:00Z`),
    rentCents: 215000,
    depositCents: 430000,
    property: { id: 'hw-2' },
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    prisma = { lease: { findMany: vi.fn(async () => []) } };
    properties = { toProperty: vi.fn(() => property) };
    service = new LeasesService(prisma as unknown as PrismaService, properties as unknown as PropertiesService);
  });

  afterEach(() => vi.useRealTimers());

  it("queries the resident's leases with their property, newest first", async () => {
    await service.findForResident('res-1');
    expect(prisma.lease.findMany).toHaveBeenCalledWith({
      where: { residentSub: 'res-1' },
      include: { property: true },
      orderBy: { startDate: 'desc' },
    });
  });

  it('maps dates to YYYY-MM-DD, money as-is and the property via PropertiesService', async () => {
    prisma.lease.findMany.mockResolvedValue([lease('2026-01-01', '2026-12-31')]);
    const [result] = await service.findForResident('res-1');
    expect(result).toEqual({
      id: 'l1',
      property,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      rentCents: 215000,
      depositCents: 430000,
      status: LeaseStatus.ACTIVE,
    });
    expect(properties.toProperty).toHaveBeenCalledWith({ id: 'hw-2' });
  });

  it.each([
    ['2026-07-01', '2027-06-30', LeaseStatus.UPCOMING],
    ['2026-06-16', '2027-06-15', LeaseStatus.UPCOMING],
    ['2026-06-15', '2027-06-14', LeaseStatus.ACTIVE],
    ['2025-06-15', '2026-06-15', LeaseStatus.ACTIVE],
    ['2025-06-14', '2026-06-14', LeaseStatus.ENDED],
  ])('a lease from %s to %s is %s on 2026-06-15 (UTC)', async (start, end, status) => {
    prisma.lease.findMany.mockResolvedValue([lease(start, end)]);
    const [result] = await service.findForResident('res-1');
    expect(result.status).toBe(status);
  });

  it('returns an empty list for a resident with no leases', async () => {
    await expect(service.findForResident('nobody')).resolves.toEqual([]);
  });
});
