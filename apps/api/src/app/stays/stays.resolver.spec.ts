import 'reflect-metadata';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext, GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import type { GraphQLObjectType, GraphQLSchema } from 'graphql';
import { KeycloakToken } from '../auth/entitlements';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { BookStayInput } from './stay.model';
import { StaysResolver } from './stays.resolver';
import { StaysService } from './stays.service';

/**
 * Runs the real EntitlementsGuard against a resolver method's metadata, so a test can
 * check what a given token gets past before the resolver's own org check.
 */
function passesEntitlementsGuard(target: object, handler: (...args: never[]) => unknown, user: KeycloakToken): boolean {
  vi.spyOn(GqlExecutionContext, 'create').mockReturnValue({
    getContext: () => ({ req: { user } }),
  } as unknown as GqlExecutionContext);
  const ctx = { getHandler: () => handler, getClass: () => target } as unknown as ExecutionContext;
  try {
    return new EntitlementsGuard(new Reflector()).canActivate(ctx);
  } catch {
    return false;
  }
}

const token = (roles: string[], orgs?: string[]): KeycloakToken => ({
  sub: 'u1',
  realm_access: { roles },
  ...(orgs ? { orgs } : {}),
});

// Types are compared as strings: vitest loads graphql's ESM build while Nest
// uses the CJS build, so instanceof across the two would fail.
const describeField = (type: GraphQLObjectType | null | undefined, name: string) => {
  const field = type?.getFields()[name];
  return {
    type: String(field?.type),
    args: Object.fromEntries((field?.args ?? []).map((a) => [a.name, String(a.type)])),
  };
};

describe('StaysResolver', () => {
  const service = {
    findForGuest: vi.fn(),
    findBookedRanges: vi.fn(),
    bookStay: vi.fn(),
    findByOrg: vi.fn(),
    deleteStay: vi.fn(),
  };
  const resolver = new StaysResolver(service as unknown as StaysService);
  const input: BookStayInput = { propertyId: 'pp-1', checkIn: '2026-07-01', checkOut: '2026-07-04', guestCount: 2 };
  const meta = (key: string, method: keyof StaysResolver) => Reflect.getMetadata(key, StaysResolver.prototype[method]);

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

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

  describe('staysByOrg()', () => {
    it("returns the org's stays for a manager of that org", async () => {
      service.findByOrg.mockResolvedValue(['stay']);
      await expect(resolver.staysByOrg(token(['MANAGER'], ['palmetto-pearl']), 'palmetto-pearl')).resolves.toEqual([
        'stay',
      ]);
      expect(service.findByOrg).toHaveBeenCalledWith('palmetto-pearl');
    });

    it('lets ADMIN list any org', async () => {
      service.findByOrg.mockResolvedValue([]);
      await resolver.staysByOrg(token(['ADMIN'], []), 'havenwood');
      expect(service.findByOrg).toHaveBeenCalledWith('havenwood');
    });

    // staysByOrg is not async, so the org check throws synchronously.
    it.each([
      ['another org', token(['MANAGER'], ['havenwood'])],
      ['a token without orgs', token(['MANAGER'])],
    ])('throws ForbiddenException for %s without querying', (_label, user) => {
      expect(() => resolver.staysByOrg(user, 'palmetto-pearl')).toThrow(
        new ForbiddenException('Not authorized to view stays for this organization.'),
      );
      expect(service.findByOrg).not.toHaveBeenCalled();
    });

    // Likely authz gap: staysByOrg only requires reservation:read + org membership.
    // GUEST has reservation:read and booking adds the org to their token, so any
    // guest can list every stay in the org (with guestSub). Flip to `it` once this
    // is restricted to staff.
    it.fails('forbids a GUEST from listing every stay in their org', () => {
      const guest = token(['GUEST'], ['palmetto-pearl']);
      expect(passesEntitlementsGuard(StaysResolver, StaysResolver.prototype.staysByOrg, guest)).toBe(false);
    });
  });

  describe('deleteStay()', () => {
    it('delegates to the service with the id and caller', async () => {
      const user = token(['MANAGER'], ['palmetto-pearl']);
      service.deleteStay.mockResolvedValue(true);
      await expect(resolver.deleteStay(user, 'st1')).resolves.toBe(true);
      expect(service.deleteStay).toHaveBeenCalledWith('st1', user);
    });

    it('propagates service rejections', async () => {
      service.deleteStay.mockRejectedValue(new ForbiddenException());
      await expect(resolver.deleteStay(token(['MANAGER']), 'st1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('guards', () => {
    it.each([
      ['myStays', 'reservation:read'],
      ['staysByOrg', 'reservation:read'],
      ['deleteStay', 'reservation:delete'],
    ] as const)('guards %s with JWT then %s', (method, ent) => {
      expect(meta(GUARDS_METADATA, method)).toEqual([JwtAuthGuard, EntitlementsGuard]);
      expect(meta(ENTITLEMENTS_KEY, method)).toEqual([ent]);
    });

    it.each([
      ['MANAGER', true],
      ['ADMIN', true],
      ['GUEST', false],
      ['RESIDENT', false],
      ['EMPLOYEE', false],
      ['OWNER', false],
    ])('lets %s past the deleteStay entitlement check: %s', (role, allowed) => {
      expect(passesEntitlementsGuard(StaysResolver, StaysResolver.prototype.deleteStay, token([role]))).toBe(allowed);
    });

    it('leaves bookedDates public so the booking page works signed out', () => {
      expect(meta(GUARDS_METADATA, 'bookedDates')).toBeUndefined();
    });

    it('requires sign-in but no entitlement to book', () => {
      expect(meta(GUARDS_METADATA, 'bookStay')).toEqual([JwtAuthGuard]);
      expect(meta(ENTITLEMENTS_KEY, 'bookStay')).toBeUndefined();
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [GraphQLSchemaBuilderModule] }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([StaysResolver]);
    });

    it('exposes `staysByOrg(org: String!): [Stay!]!`', () => {
      expect(describeField(schema.getQueryType(), 'staysByOrg')).toEqual({
        type: '[Stay!]!',
        args: { org: 'String!' },
      });
    });

    it('exposes `deleteStay(id: ID!): Boolean!`', () => {
      expect(describeField(schema.getMutationType(), 'deleteStay')).toEqual({
        type: 'Boolean!',
        args: { id: 'ID!' },
      });
    });

    it('adds a non-null guestSub to Stay', () => {
      expect(describeField(schema.getType('Stay') as GraphQLObjectType, 'guestSub').type).toBe('String!');
    });
  });
});
