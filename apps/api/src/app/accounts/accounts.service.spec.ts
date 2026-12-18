import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { KeycloakToken } from '../auth/entitlements';
import { KeycloakAdminService } from '../auth/services/keycloak-admin.service';
import { LeasesService } from '../leases/leases.service';
import { PrismaService } from '../prisma/prisma.service';
import { StaysService } from '../stays/stays.service';
import { AccountsService } from './accounts.service';

const token = (sub: string, roles: string[], orgs?: string[]): KeycloakToken => ({
  sub,
  realm_access: { roles },
  ...(orgs ? { orgs } : {}),
});

describe('AccountsService', () => {
  let keycloak: {
    listOrgCustomers: ReturnType<typeof vi.fn>;
    getUserGroups: ReturnType<typeof vi.fn>;
    deleteCustomerUser: ReturnType<typeof vi.fn>;
  };
  let stays: { findByOrg: ReturnType<typeof vi.fn> };
  let leases: { findByOrg: ReturnType<typeof vi.fn> };
  let prisma: {
    $transaction: ReturnType<typeof vi.fn>;
    stay: { deleteMany: ReturnType<typeof vi.fn> };
    lease: { deleteMany: ReturnType<typeof vi.fn> };
  };
  let service: AccountsService;

  beforeEach(() => {
    keycloak = {
      listOrgCustomers: vi.fn(async () => []),
      getUserGroups: vi.fn(async () => ['havenwood']),
      deleteCustomerUser: vi.fn(async () => undefined),
    };
    stays = { findByOrg: vi.fn(async () => []) };
    leases = { findByOrg: vi.fn(async () => []) };
    prisma = {
      $transaction: vi.fn(async (ops: unknown[]) => ops),
      stay: { deleteMany: vi.fn(() => 'stay-op') },
      lease: { deleteMany: vi.fn(() => 'lease-op') },
    };
    service = new AccountsService(
      keycloak as unknown as KeycloakAdminService,
      stays as unknown as StaysService,
      leases as unknown as LeasesService,
      prisma as unknown as PrismaService,
    );
  });

  describe('listByOrg', () => {
    const customer = (sub: string) => ({ sub, username: sub, name: sub, email: null, roles: ['GUEST'] });

    it('loads customers, stays and leases for the org', async () => {
      await service.listByOrg('havenwood');
      expect(keycloak.listOrgCustomers).toHaveBeenCalledWith('havenwood');
      expect(stays.findByOrg).toHaveBeenCalledWith('havenwood');
      expect(leases.findByOrg).toHaveBeenCalledWith('havenwood');
    });

    it('starts all three lookups before any resolves', async () => {
      keycloak.listOrgCustomers.mockReturnValue(new Promise(() => undefined));
      void service.listByOrg('havenwood');
      await Promise.resolve();
      expect(stays.findByOrg).toHaveBeenCalled();
      expect(leases.findByOrg).toHaveBeenCalled();
    });

    it("attaches each customer's own stays and leases, keeping their order", async () => {
      keycloak.listOrgCustomers.mockResolvedValue([customer('c1'), customer('c2'), customer('c3')]);
      stays.findByOrg.mockResolvedValue([
        { id: 's2', guestSub: 'c1' },
        { id: 's9', guestSub: 'stranger' },
        { id: 's1', guestSub: 'c1' },
        { id: 's3', guestSub: 'c2' },
      ]);
      leases.findByOrg.mockResolvedValue([{ id: 'l1', residentSub: 'c2' }]);

      await expect(service.listByOrg('havenwood')).resolves.toEqual([
        { ...customer('c1'), stays: [{ id: 's2', guestSub: 'c1' }, { id: 's1', guestSub: 'c1' }], leases: [] },
        { ...customer('c2'), stays: [{ id: 's3', guestSub: 'c2' }], leases: [{ id: 'l1', residentSub: 'c2' }] },
        { ...customer('c3'), stays: [], leases: [] },
      ]);
    });

    it('drops stays and leases whose owner is not a listed customer', async () => {
      stays.findByOrg.mockResolvedValue([{ id: 's1', guestSub: 'staff-or-deleted' }]);
      await expect(service.listByOrg('havenwood')).resolves.toEqual([]);
    });

    it('propagates a Keycloak failure', async () => {
      const err = new Error('keycloak down');
      keycloak.listOrgCustomers.mockRejectedValue(err);
      await expect(service.listByOrg('havenwood')).rejects.toBe(err);
    });
  });

  describe('deleteCustomer', () => {
    const manager = token('m1', ['MANAGER'], ['havenwood']);

    it('verifies membership, deletes the Keycloak user, then their stays and leases in one transaction', async () => {
      await expect(service.deleteCustomer('havenwood', 'c1', manager)).resolves.toBe(true);

      expect(keycloak.getUserGroups).toHaveBeenCalledWith('c1');
      expect(keycloak.deleteCustomerUser).toHaveBeenCalledWith('c1');
      expect(prisma.stay.deleteMany).toHaveBeenCalledWith({ where: { guestSub: 'c1' } });
      expect(prisma.lease.deleteMany).toHaveBeenCalledWith({ where: { residentSub: 'c1' } });
      expect(prisma.$transaction).toHaveBeenCalledWith(['stay-op', 'lease-op']);
      expect(keycloak.deleteCustomerUser.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.$transaction.mock.invocationCallOrder[0],
      );
    });

    it('refuses to let the caller delete themselves, before any lookup', async () => {
      await expect(service.deleteCustomer('havenwood', 'm1', manager)).rejects.toThrow(
        new ForbiddenException('You cannot delete your own account.'),
      );
      expect(keycloak.getUserGroups).not.toHaveBeenCalled();
    });

    it('checks self-deletion before org access', async () => {
      await expect(service.deleteCustomer('palmetto-pearl', 'm1', manager)).rejects.toThrow(
        'You cannot delete your own account.',
      );
    });

    it.each([
      ['another org', token('m1', ['MANAGER'], ['palmetto-pearl'])],
      ['a token without orgs', token('m1', ['MANAGER'])],
    ])('forbids a manager of %s without calling Keycloak', async (_label, actor) => {
      await expect(service.deleteCustomer('havenwood', 'c1', actor)).rejects.toThrow(
        new ForbiddenException('Not authorized to manage users for this organization.'),
      );
      expect(keycloak.getUserGroups).not.toHaveBeenCalled();
      expect(keycloak.deleteCustomerUser).not.toHaveBeenCalled();
    });

    it('forbids deleting a user who is not in the org', async () => {
      keycloak.getUserGroups.mockResolvedValue(['palmetto-pearl']);
      await expect(service.deleteCustomer('havenwood', 'c1', manager)).rejects.toThrow(
        new ForbiddenException('User does not belong to this organization.'),
      );
      expect(keycloak.deleteCustomerUser).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('lets ADMIN delete a user outside the org (but still looks up their groups)', async () => {
      keycloak.getUserGroups.mockResolvedValue([]);
      await expect(service.deleteCustomer('havenwood', 'c1', token('a1', ['ADMIN'], []))).resolves.toBe(true);
      expect(keycloak.getUserGroups).toHaveBeenCalledWith('c1');
      expect(keycloak.deleteCustomerUser).toHaveBeenCalledWith('c1');
    });

    it('propagates NotFound from the group lookup without deleting', async () => {
      keycloak.getUserGroups.mockRejectedValue(new NotFoundException('User not found.'));
      await expect(service.deleteCustomer('havenwood', 'c1', manager)).rejects.toThrow(NotFoundException);
      expect(keycloak.deleteCustomerUser).not.toHaveBeenCalled();
    });

    it('leaves the database alone when Keycloak refuses (e.g. a staff account)', async () => {
      keycloak.deleteCustomerUser.mockRejectedValue(new ForbiddenException('Staff accounts cannot be deleted'));
      await expect(service.deleteCustomer('havenwood', 'c1', manager)).rejects.toThrow(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    // Current behavior: the Keycloak user is deleted before the database rows, so a
    // failed transaction leaves stays/leases behind for a user that no longer exists.
    it('propagates a transaction failure after the Keycloak user is already gone', async () => {
      const err = new Error('db down');
      prisma.$transaction.mockRejectedValue(err);
      await expect(service.deleteCustomer('havenwood', 'c1', manager)).rejects.toBe(err);
      expect(keycloak.deleteCustomerUser).toHaveBeenCalledWith('c1');
    });

    // Likely authz gap: membership only requires the user to be in *this* org, but the
    // whole Keycloak account and every stay/lease (all orgs) is deleted. A havenwood
    // manager can therefore wipe a customer's palmetto-pearl history. Flip to `it` once
    // deletion is scoped to the org or refused for multi-org customers.
    it.fails('does not delete a customer who also belongs to an org the manager does not manage', async () => {
      keycloak.getUserGroups.mockResolvedValue(['havenwood', 'palmetto-pearl']);
      await expect(service.deleteCustomer('havenwood', 'c1', manager)).rejects.toThrow(ForbiddenException);
      expect(keycloak.deleteCustomerUser).not.toHaveBeenCalled();
    });
  });
});
