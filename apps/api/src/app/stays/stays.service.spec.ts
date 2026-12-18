import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { KeycloakToken } from '../auth/entitlements';
import { KeycloakAdminService } from '../auth/services/keycloak-admin.service';
import { FlagsService } from '../flags/flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from '../properties/properties.service';
import { BookStayInput, StayStatus } from './stay.model';
import { StaysService } from './stays.service';

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

const nightly = { id: 'pp-1', org: 'palmetto-pearl', ratePeriod: 'NIGHT', rateCents: 32500, cleaningFeeCents: 15000 };

function stayRow(checkIn: string, checkOut: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 'st1',
    propertyId: 'pp-1',
    guestSub: 'g1',
    checkIn: d(checkIn),
    checkOut: d(checkOut),
    guestCount: 2,
    nightlyRateCents: 32500,
    cleaningFeeCents: 15000,
    property: { id: 'pp-1' },
    ...overrides,
  };
}

describe('StaysService', () => {
  const mapped = { id: 'pp-1', name: 'Mapped' };
  let prisma: {
    stay: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    property: { findUnique: ReturnType<typeof vi.fn> };
  };
  let properties: { toProperty: ReturnType<typeof vi.fn> };
  let keycloak: { grantGuestAccess: ReturnType<typeof vi.fn> };
  let flags: { isEnabled: ReturnType<typeof vi.fn> };
  let service: StaysService;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    prisma = {
      stay: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => stayRow('2026-07-01', '2026-07-04', { property: { id: 'pp-1', org: 'palmetto-pearl' } })),
        create: vi.fn(async () => stayRow('2026-07-01', '2026-07-04')),
        delete: vi.fn(async () => undefined),
      },
      property: { findUnique: vi.fn(async () => nightly) },
    };
    properties = { toProperty: vi.fn(() => mapped) };
    keycloak = { grantGuestAccess: vi.fn(async () => undefined) };
    flags = { isEnabled: vi.fn(() => true) };
    service = new StaysService(
      prisma as unknown as PrismaService,
      properties as unknown as PropertiesService,
      keycloak as unknown as KeycloakAdminService,
      flags as unknown as FlagsService,
    );
  });

  afterEach(() => vi.useRealTimers());

  describe('findForGuest', () => {
    it("queries the guest's stays with their property, latest check-in first", async () => {
      await service.findForGuest('g1');
      expect(prisma.stay.findMany).toHaveBeenCalledWith({
        where: { guestSub: 'g1' },
        include: { property: true },
        orderBy: { checkIn: 'desc' },
      });
    });

    it('maps dates, nights, totals and the property', async () => {
      prisma.stay.findMany.mockResolvedValue([stayRow('2026-07-01', '2026-07-04')]);
      const [stay] = await service.findForGuest('g1');
      expect(stay).toEqual({
        id: 'st1',
        property: mapped,
        checkIn: '2026-07-01',
        checkOut: '2026-07-04',
        nights: 3,
        guestCount: 2,
        nightlyRateCents: 32500,
        cleaningFeeCents: 15000,
        totalCents: 3 * 32500 + 15000,
        status: StayStatus.UPCOMING,
        guestSub: 'g1',
      });
    });

    it.each([
      ['2026-06-16', '2026-06-20', StayStatus.UPCOMING],
      ['2026-06-15', '2026-06-18', StayStatus.IN_PROGRESS],
      ['2026-06-10', '2026-06-16', StayStatus.IN_PROGRESS],
      ['2026-06-10', '2026-06-15', StayStatus.COMPLETED],
    ])('a stay from %s to %s is %s on 2026-06-15 (UTC)', async (checkIn, checkOut, status) => {
      prisma.stay.findMany.mockResolvedValue([stayRow(checkIn, checkOut)]);
      const [stay] = await service.findForGuest('g1');
      expect(stay.status).toBe(status);
    });
  });

  describe('findByOrg', () => {
    it("queries stays on the org's properties with their property, latest check-in first", async () => {
      await service.findByOrg('palmetto-pearl');
      expect(prisma.stay.findMany).toHaveBeenCalledWith({
        where: { property: { org: 'palmetto-pearl' } },
        include: { property: true },
        orderBy: { checkIn: 'desc' },
      });
    });

    it("maps every guest's stay, including guestSub and status", async () => {
      prisma.stay.findMany.mockResolvedValue([
        stayRow('2026-07-01', '2026-07-04', { id: 'st2', guestSub: 'g2' }),
        stayRow('2026-06-10', '2026-06-15'),
      ]);
      const result = await service.findByOrg('palmetto-pearl');
      expect(result.map((s) => [s.id, s.guestSub, s.status])).toEqual([
        ['st2', 'g2', StayStatus.UPCOMING],
        ['st1', 'g1', StayStatus.COMPLETED],
      ]);
      expect(result[0].property).toBe(mapped);
    });

    it('returns [] for an org with no stays', async () => {
      await expect(service.findByOrg('nope')).resolves.toEqual([]);
    });
  });

  describe('deleteStay', () => {
    const user = (roles: string[], orgs?: string[]): KeycloakToken => ({
      sub: 'm',
      realm_access: { roles },
      ...(orgs ? { orgs } : {}),
    });
    const manager = user(['MANAGER'], ['palmetto-pearl']);

    it('looks the stay up with its property', async () => {
      await service.deleteStay('st1', manager);
      expect(prisma.stay.findUnique).toHaveBeenCalledWith({ where: { id: 'st1' }, include: { property: true } });
    });

    it("deletes a stay in the caller's org and resolves true", async () => {
      await expect(service.deleteStay('st1', manager)).resolves.toBe(true);
      expect(prisma.stay.delete).toHaveBeenCalledWith({ where: { id: 'st1' } });
    });

    it('lets ADMIN delete a stay in any org', async () => {
      await expect(service.deleteStay('st1', user(['ADMIN'], []))).resolves.toBe(true);
      expect(prisma.stay.delete).toHaveBeenCalled();
    });

    it('rejects an unknown stay with 404 and deletes nothing', async () => {
      prisma.stay.findUnique.mockResolvedValue(null);
      await expect(service.deleteStay('nope', manager)).rejects.toThrow(new NotFoundException('Stay not found.'));
      expect(prisma.stay.delete).not.toHaveBeenCalled();
    });

    it.each([
      ['in another org', user(['MANAGER'], ['havenwood'])],
      ['without orgs', user(['MANAGER'])],
    ])('forbids a manager %s and deletes nothing', async (_label, u) => {
      await expect(service.deleteStay('st1', u)).rejects.toThrow(
        new ForbiddenException('Not authorized to delete stays for this organization.'),
      );
      expect(prisma.stay.delete).not.toHaveBeenCalled();
    });

    it('does not touch Keycloak guest access', async () => {
      await service.deleteStay('st1', manager);
      expect(keycloak.grantGuestAccess).not.toHaveBeenCalled();
    });

    it('propagates delete failures', async () => {
      const err = new Error('db down');
      prisma.stay.delete.mockRejectedValue(err);
      await expect(service.deleteStay('st1', manager)).rejects.toBe(err);
    });
  });

  describe('findBookedRanges', () => {
    it('only returns stays that check out after today (UTC midnight), in date order', async () => {
      prisma.stay.findMany.mockResolvedValue([{ checkIn: d('2026-06-20'), checkOut: d('2026-06-25') }]);
      await expect(service.findBookedRanges('pp-1')).resolves.toEqual([{ checkIn: '2026-06-20', checkOut: '2026-06-25' }]);
      expect(prisma.stay.findMany).toHaveBeenCalledWith({
        where: { propertyId: 'pp-1', checkOut: { gt: d('2026-06-15') } },
        select: { checkIn: true, checkOut: true },
        orderBy: { checkIn: 'asc' },
      });
    });
  });

  describe('bookStay', () => {
    const input = (overrides: Partial<BookStayInput> = {}): BookStayInput => ({
      propertyId: 'pp-1',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      guestCount: 2,
      ...overrides,
    });
    const guest = ['GUEST'];
    const inOrg = ['palmetto-pearl'];
    const book = (i = input(), roles = guest, orgs = inOrg) => service.bookStay('g1', i, roles, orgs);

    describe('validation', () => {
      it.each([
        ['checkIn', { checkIn: '7/1/2026' }, 'checkIn must be YYYY-MM-DD.'],
        ['checkOut', { checkOut: '2026-7-4' }, 'checkOut must be YYYY-MM-DD.'],
        ['an impossible checkIn', { checkIn: '2026-02-30' }, 'checkIn is not a valid calendar date.'],
        ['an impossible checkOut', { checkOut: '2026-13-01' }, 'checkOut is not a valid calendar date.'],
        ['a past check-in', { checkIn: '2026-06-14' }, 'Check-in cannot be in the past.'],
        ['same-day check-out', { checkOut: '2026-07-01' }, 'Check-out must be after check-in.'],
        ['check-out before check-in', { checkOut: '2026-06-30' }, 'Check-out must be after check-in.'],
        ['zero guests', { guestCount: 0 }, 'Guest count must be between 1 and 20.'],
        ['21 guests', { guestCount: 21 }, 'Guest count must be between 1 and 20.'],
        ['a fractional guest count', { guestCount: 2.5 }, 'Guest count must be between 1 and 20.'],
      ])('rejects %s', async (_label, overrides, message) => {
        await expect(book(input(overrides))).rejects.toThrow(new BadRequestException(message));
        expect(prisma.property.findUnique).not.toHaveBeenCalled();
      });

      it('allows checking in today', async () => {
        await expect(book(input({ checkIn: '2026-06-15', checkOut: '2026-06-16' }))).resolves.toBeDefined();
      });

      it.each([1, 20])('allows %i guests', async (guestCount) => {
        await expect(book(input({ guestCount }))).resolves.toBeDefined();
      });

      it('rejects an unknown property', async () => {
        prisma.property.findUnique.mockResolvedValue(null);
        await expect(book()).rejects.toThrow(new NotFoundException('Property not found.'));
        expect(prisma.property.findUnique).toHaveBeenCalledWith({ where: { id: 'pp-1' } });
      });

      it('rejects monthly leases', async () => {
        prisma.property.findUnique.mockResolvedValue({ ...nightly, ratePeriod: 'MONTH' });
        await expect(book()).rejects.toThrow(new BadRequestException('Only nightly vacation rentals can be booked.'));
        expect(prisma.stay.create).not.toHaveBeenCalled();
      });

      it('rejects monthly leases before checking the short-term flag', async () => {
        prisma.property.findUnique.mockResolvedValue({ ...nightly, ratePeriod: 'MONTH' });
        flags.isEnabled.mockReturnValue(false);
        await expect(book()).rejects.toThrow(BadRequestException);
        expect(flags.isEnabled).not.toHaveBeenCalled();
      });
    });

    describe('bookings.short_term flag', () => {
      it("checks the flag for the property's org", async () => {
        await book();
        expect(flags.isEnabled).toHaveBeenCalledWith('palmetto-pearl', 'bookings.short_term');
      });

      it('uses the property org, not the caller orgs', async () => {
        prisma.property.findUnique.mockResolvedValue({ ...nightly, org: 'havenwood' });
        await book(input(), guest, ['palmetto-pearl']);
        expect(flags.isEnabled).toHaveBeenCalledWith('havenwood', 'bookings.short_term');
      });

      it('forbids booking when the flag is off, without creating a stay or onboarding', async () => {
        flags.isEnabled.mockReturnValue(false);
        await expect(book(input(), [], [])).rejects.toThrow(
          new ForbiddenException('Short-term bookings are currently disabled for this organization.'),
        );
        expect(prisma.stay.create).not.toHaveBeenCalled();
        expect(keycloak.grantGuestAccess).not.toHaveBeenCalled();
      });

      it('does not check the flag when validation fails first', async () => {
        await expect(book(input({ guestCount: 0 }))).rejects.toThrow(BadRequestException);
        expect(flags.isEnabled).not.toHaveBeenCalled();
      });

      it('does not check the flag for an unknown property', async () => {
        prisma.property.findUnique.mockResolvedValue(null);
        await expect(book()).rejects.toThrow(NotFoundException);
        expect(flags.isEnabled).not.toHaveBeenCalled();
      });

      it('books against a real FlagsService seed (palmetto-pearl on, havenwood unset)', async () => {
        service = new StaysService(
          prisma as unknown as PrismaService,
          properties as unknown as PropertiesService,
          keycloak as unknown as KeycloakAdminService,
          new FlagsService(),
        );
        await expect(book()).resolves.toMatchObject({ id: 'st1' });

        prisma.property.findUnique.mockResolvedValue({ ...nightly, org: 'havenwood' });
        await expect(book()).rejects.toThrow(ForbiddenException);
      });
    });

    describe('creating the stay', () => {
      it("snapshots the property's current rate and cleaning fee", async () => {
        await book();
        expect(prisma.stay.create).toHaveBeenCalledWith({
          data: {
            propertyId: 'pp-1',
            guestSub: 'g1',
            checkIn: d('2026-07-01'),
            checkOut: d('2026-07-04'),
            guestCount: 2,
            nightlyRateCents: 32500,
            cleaningFeeCents: 15000,
          },
          include: { property: true },
        });
      });

      it('stores a zero cleaning fee when the property has none', async () => {
        prisma.property.findUnique.mockResolvedValue({ ...nightly, cleaningFeeCents: null });
        await book();
        expect(prisma.stay.create.mock.calls[0][0].data.cleaningFeeCents).toBe(0);
      });

      it('returns the mapped stay', async () => {
        await expect(book()).resolves.toMatchObject({ id: 'st1', nights: 3, status: StayStatus.UPCOMING, property: mapped });
      });

      it.each([
        ['the exclusion constraint name', new Error('violates exclusion constraint "stay_no_overlapping_dates"')],
        ['the 23P01 SQLSTATE in the message', new Error('db error 23P01')],
        ['a driver adapter originalCode', Object.assign(new Error('x'), { meta: { driverAdapterError: { cause: { originalCode: '23P01' } } } })],
        ['a driver adapter code', Object.assign(new Error('x'), { meta: { driverAdapterError: { cause: { code: '23P01' } } } })],
        ['a non-Error rejection', 'stay_no_overlapping_dates'],
      ])('turns an overlap detected by %s into a 409', async (_label, err) => {
        prisma.stay.create.mockRejectedValue(err);
        await expect(book()).rejects.toThrow(new ConflictException('Those dates are already booked.'));
        expect(keycloak.grantGuestAccess).not.toHaveBeenCalled();
      });

      it('rethrows other database errors unchanged', async () => {
        const err = Object.assign(new Error('unique violation'), { meta: { driverAdapterError: { cause: { code: '23505' } } } });
        prisma.stay.create.mockRejectedValue(err);
        await expect(book()).rejects.toBe(err);
      });
    });

    describe('guest onboarding', () => {
      it('skips Keycloak for an existing guest of the org', async () => {
        await book(input(), ['GUEST', 'RESIDENT'], ['havenwood', 'palmetto-pearl']);
        expect(keycloak.grantGuestAccess).not.toHaveBeenCalled();
      });

      it.each([
        ['without the GUEST role', ['RESIDENT'], inOrg],
        ['outside the property org', guest, ['havenwood']],
        ['with no roles or orgs', [], []],
      ])('grants guest access to a user %s', async (_label, roles, orgs) => {
        await book(input(), roles, orgs);
        expect(keycloak.grantGuestAccess).toHaveBeenCalledWith('g1', 'palmetto-pearl');
      });

      it('deletes the stay and rethrows when onboarding fails', async () => {
        const err = new ServiceUnavailableException('Keycloak down');
        keycloak.grantGuestAccess.mockRejectedValue(err);
        await expect(book(input(), [], [])).rejects.toBe(err);
        expect(prisma.stay.delete).toHaveBeenCalledWith({ where: { id: 'st1' } });
      });

      it('still surfaces the onboarding error if the cleanup delete fails', async () => {
        const err = new ServiceUnavailableException('Keycloak down');
        keycloak.grantGuestAccess.mockRejectedValue(err);
        prisma.stay.delete.mockRejectedValue(new Error('delete failed'));
        await expect(book(input(), [], [])).rejects.toBe(err);
      });
    });
  });
});
