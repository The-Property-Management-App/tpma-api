import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { BookStayInput } from './stay.model';
import { StaysResolver } from './stays.resolver';
import { StaysService } from './stays.service';

describe('StaysResolver', () => {
  const service = { findForGuest: vi.fn(), findBookedRanges: vi.fn(), bookStay: vi.fn() };
  const resolver = new StaysResolver(service as unknown as StaysService);
  const input: BookStayInput = { propertyId: 'pp-1', checkIn: '2026-07-01', checkOut: '2026-07-04', guestCount: 2 };
  const meta = (key: string, method: keyof StaysResolver) => Reflect.getMetadata(key, StaysResolver.prototype[method]);

  beforeEach(() => vi.clearAllMocks());

  it("myStays() returns the caller's stays by token sub", async () => {
    service.findForGuest.mockResolvedValue(['stay']);
    await expect(resolver.myStays({ sub: 'g1' })).resolves.toEqual(['stay']);
    expect(service.findForGuest).toHaveBeenCalledWith('g1');
  });

  it('bookedDates() delegates to findBookedRanges', async () => {
    service.findBookedRanges.mockResolvedValue([]);
    await resolver.bookedDates('pp-1');
    expect(service.findBookedRanges).toHaveBeenCalledWith('pp-1');
  });

  describe('bookStay()', () => {
    it("books with the caller's sub, known roles and orgs", async () => {
      service.bookStay.mockResolvedValue('booked');
      const token = { sub: 'g1', orgs: ['havenwood'], realm_access: { roles: ['RESIDENT', 'offline_access'] } };
      await expect(resolver.bookStay(token, input)).resolves.toBe('booked');
      expect(service.bookStay).toHaveBeenCalledWith('g1', input, ['RESIDENT'], ['havenwood']);
    });

    it('lets a first-time user with no roles or orgs book (they get onboarded)', async () => {
      await resolver.bookStay({ sub: 'new' }, input);
      expect(service.bookStay).toHaveBeenCalledWith('new', input, [], []);
    });

    it.each(['EMPLOYEE', 'MANAGER', 'ADMIN'])('forbids %s accounts from booking', (role) => {
      expect(() => resolver.bookStay({ sub: 's', realm_access: { roles: ['GUEST', role] } }, input)).toThrow(
        new ForbiddenException('Staff accounts cannot create guest bookings.'),
      );
      expect(service.bookStay).not.toHaveBeenCalled();
    });
  });

  describe('guards', () => {
    it('guards myStays with JWT then reservation:read', () => {
      expect(meta(GUARDS_METADATA, 'myStays')).toEqual([JwtAuthGuard, EntitlementsGuard]);
      expect(meta(ENTITLEMENTS_KEY, 'myStays')).toEqual(['reservation:read']);
    });

    it('leaves bookedDates public so the booking page works signed out', () => {
      expect(meta(GUARDS_METADATA, 'bookedDates')).toBeUndefined();
    });

    it('requires sign-in but no entitlement to book', () => {
      expect(meta(GUARDS_METADATA, 'bookStay')).toEqual([JwtAuthGuard]);
      expect(meta(ENTITLEMENTS_KEY, 'bookStay')).toBeUndefined();
    });
  });
});
