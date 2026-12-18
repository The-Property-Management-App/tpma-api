import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { KeycloakToken } from '../auth/entitlements';
import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from '../properties/properties.service';
import { LeaseStatus } from './lease.model';
import { LeasesService } from './leases.service';

describe('LeasesService', () => {
  const property = { id: 'hw-2', name: 'Mapped' };
  let prisma: {
    lease: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };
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
    prisma = {
      lease: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => ({ ...lease('2026-01-01', '2026-12-31'), property: { id: 'hw-2', org: 'havenwood' } })),
        delete: vi.fn(async () => undefined),
      },
    };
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
      residentSub: 'res-1',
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

  describe('findByOrg', () => {
    it("queries leases on the org's properties with their property, newest first", async () => {
      await service.findByOrg('havenwood');
      expect(prisma.lease.findMany).toHaveBeenCalledWith({
        where: { property: { org: 'havenwood' } },
        include: { property: true },
        orderBy: { startDate: 'desc' },
      });
    });

    it('maps every row the same way as findForResident, including residentSub', async () => {
      prisma.lease.findMany.mockResolvedValue([
        { ...lease('2026-07-01', '2027-06-30', 'l2'), residentSub: 'res-2' },
        lease('2025-01-01', '2025-12-31', 'l1'),
      ]);
      const result = await service.findByOrg('havenwood');
      expect(result.map((l) => [l.id, l.residentSub, l.status])).toEqual([
        ['l2', 'res-2', LeaseStatus.UPCOMING],
        ['l1', 'res-1', LeaseStatus.ENDED],
      ]);
      expect(result[0].property).toBe(property);
    });

    it('returns [] for an org with no leases', async () => {
      await expect(service.findByOrg('nope')).resolves.toEqual([]);
    });
  });

  describe('deleteLease', () => {
    const user = (roles: string[], orgs?: string[]): KeycloakToken => ({
      sub: 'm',
      realm_access: { roles },
      ...(orgs ? { orgs } : {}),
    });
    const manager = user(['MANAGER'], ['havenwood']);

    it('looks the lease up with its property', async () => {
      await service.deleteLease('l1', manager);
      expect(prisma.lease.findUnique).toHaveBeenCalledWith({ where: { id: 'l1' }, include: { property: true } });
    });

    it("deletes a lease in the caller's org and resolves true", async () => {
      await expect(service.deleteLease('l1', manager)).resolves.toBe(true);
      expect(prisma.lease.delete).toHaveBeenCalledWith({ where: { id: 'l1' } });
    });

    it('lets ADMIN delete a lease in any org', async () => {
      await expect(service.deleteLease('l1', user(['ADMIN'], []))).resolves.toBe(true);
      expect(prisma.lease.delete).toHaveBeenCalled();
    });

    it('rejects an unknown lease with 404 and deletes nothing', async () => {
      prisma.lease.findUnique.mockResolvedValue(null);
      await expect(service.deleteLease('nope', manager)).rejects.toThrow(new NotFoundException('Lease not found.'));
      expect(prisma.lease.delete).not.toHaveBeenCalled();
    });

    it.each([
      ['in another org', user(['MANAGER'], ['palmetto-pearl'])],
      ['without orgs', user(['MANAGER'])],
    ])('forbids a manager %s and deletes nothing', async (_label, u) => {
      await expect(service.deleteLease('l1', u)).rejects.toThrow(
        new ForbiddenException('Not authorized to delete leases for this organization.'),
      );
      expect(prisma.lease.delete).not.toHaveBeenCalled();
    });

    it('propagates delete failures', async () => {
      const err = new Error('fk violation');
      prisma.lease.delete.mockRejectedValue(err);
      await expect(service.deleteLease('l1', manager)).rejects.toBe(err);
    });
  });
});
