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
import { LeasesResolver } from './leases.resolver';
import { LeasesService } from './leases.service';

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

describe('LeasesResolver', () => {
  const service = { findForResident: vi.fn(), findByOrg: vi.fn(), deleteLease: vi.fn() };
  const resolver = new LeasesResolver(service as unknown as LeasesService);
  const meta = (key: string, method: keyof LeasesResolver) =>
    Reflect.getMetadata(key, LeasesResolver.prototype[method]);

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("myLeases() returns the caller's leases by token sub", async () => {
    service.findForResident.mockResolvedValue(['lease']);
    await expect(resolver.myLeases({ sub: 'res-1' })).resolves.toEqual(['lease']);
    expect(service.findForResident).toHaveBeenCalledWith('res-1');
  });

  describe('leasesByOrg()', () => {
    it("returns the org's leases for a manager of that org", async () => {
      service.findByOrg.mockResolvedValue(['lease']);
      await expect(resolver.leasesByOrg(token(['MANAGER'], ['havenwood']), 'havenwood')).resolves.toEqual(['lease']);
      expect(service.findByOrg).toHaveBeenCalledWith('havenwood');
    });

    it('lets ADMIN list any org', async () => {
      service.findByOrg.mockResolvedValue([]);
      await resolver.leasesByOrg(token(['ADMIN'], []), 'palmetto-pearl');
      expect(service.findByOrg).toHaveBeenCalledWith('palmetto-pearl');
    });

    // leasesByOrg is not async, so the org check throws synchronously.
    it.each([
      ['another org', token(['MANAGER'], ['palmetto-pearl'])],
      ['a token without orgs', token(['MANAGER'])],
    ])('throws ForbiddenException for %s without querying', (_label, user) => {
      expect(() => resolver.leasesByOrg(user, 'havenwood')).toThrow(
        new ForbiddenException('Not authorized to view leases for this organization.'),
      );
      expect(service.findByOrg).not.toHaveBeenCalled();
    });

    // Likely authz gap: leasesByOrg only requires lease:read + org membership, and
    // RESIDENT has both for their own org, so a resident can list every lease in the
    // org (with residentSub). Flip to `it` once this is restricted to staff.
    it.fails('forbids a RESIDENT from listing every lease in their org', () => {
      const resident = token(['RESIDENT'], ['havenwood']);
      expect(passesEntitlementsGuard(LeasesResolver, LeasesResolver.prototype.leasesByOrg, resident)).toBe(false);
    });
  });

  describe('deleteLease()', () => {
    it('delegates to the service with the id and caller', async () => {
      const user = token(['MANAGER'], ['havenwood']);
      service.deleteLease.mockResolvedValue(true);
      await expect(resolver.deleteLease(user, 'l1')).resolves.toBe(true);
      expect(service.deleteLease).toHaveBeenCalledWith('l1', user);
    });

    it('propagates service rejections', async () => {
      service.deleteLease.mockRejectedValue(new ForbiddenException());
      await expect(resolver.deleteLease(token(['MANAGER']), 'l1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('guards', () => {
    it.each([
      ['myLeases', 'lease:read'],
      ['leasesByOrg', 'lease:read'],
      ['deleteLease', 'lease:delete'],
    ] as const)('guards %s with JWT then %s', (method, ent) => {
      expect(meta(GUARDS_METADATA, method)).toEqual([JwtAuthGuard, EntitlementsGuard]);
      expect(meta(ENTITLEMENTS_KEY, method)).toEqual([ent]);
    });

    it.each([
      ['MANAGER', true],
      ['ADMIN', true],
      ['RESIDENT', false],
      ['EMPLOYEE', false],
      ['OWNER', false],
      ['GUEST', false],
    ])('lets %s past the deleteLease entitlement check: %s', (role, allowed) => {
      expect(passesEntitlementsGuard(LeasesResolver, LeasesResolver.prototype.deleteLease, token([role]))).toBe(allowed);
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [GraphQLSchemaBuilderModule] }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([LeasesResolver]);
    });

    it('exposes `leasesByOrg(org: String!): [Lease!]!`', () => {
      expect(describeField(schema.getQueryType(), 'leasesByOrg')).toEqual({
        type: '[Lease!]!',
        args: { org: 'String!' },
      });
    });

    it('exposes `deleteLease(id: ID!): Boolean!`', () => {
      expect(describeField(schema.getMutationType(), 'deleteLease')).toEqual({
        type: 'Boolean!',
        args: { id: 'ID!' },
      });
    });

    it('adds a non-null residentSub to Lease', () => {
      expect(describeField(schema.getType('Lease') as GraphQLObjectType, 'residentSub').type).toBe('String!');
    });
  });
});
