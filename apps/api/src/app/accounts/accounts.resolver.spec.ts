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
import { AccountsResolver } from './accounts.resolver';
import { AccountsService } from './accounts.service';

/** Runs the real EntitlementsGuard against a resolver method's metadata. */
function passesEntitlementsGuard(handler: (...args: never[]) => unknown, user: KeycloakToken): boolean {
  vi.spyOn(GqlExecutionContext, 'create').mockReturnValue({
    getContext: () => ({ req: { user } }),
  } as unknown as GqlExecutionContext);
  const ctx = { getHandler: () => handler, getClass: () => AccountsResolver } as unknown as ExecutionContext;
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

describe('AccountsResolver', () => {
  const service = { listByOrg: vi.fn(), deleteCustomer: vi.fn() };
  const resolver = new AccountsResolver(service as unknown as AccountsService);
  const meta = (key: string, method: keyof AccountsResolver) =>
    Reflect.getMetadata(key, AccountsResolver.prototype[method]);

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  describe('orgAccounts()', () => {
    it("returns the org's accounts for a member of that org", async () => {
      service.listByOrg.mockResolvedValue(['account']);
      await expect(resolver.orgAccounts(token(['EMPLOYEE'], ['havenwood']), 'havenwood')).resolves.toEqual(['account']);
      expect(service.listByOrg).toHaveBeenCalledWith('havenwood');
    });

    it('lets ADMIN list any org', async () => {
      service.listByOrg.mockResolvedValue([]);
      await resolver.orgAccounts(token(['ADMIN'], []), 'palmetto-pearl');
      expect(service.listByOrg).toHaveBeenCalledWith('palmetto-pearl');
    });

    // orgAccounts is not async, so the org check throws synchronously.
    it.each([
      ['another org', token(['MANAGER'], ['palmetto-pearl'])],
      ['a token without orgs', token(['MANAGER'])],
    ])('throws ForbiddenException for %s without querying', (_label, user) => {
      expect(() => resolver.orgAccounts(user, 'havenwood')).toThrow(
        new ForbiddenException('Not authorized to view accounts for this organization.'),
      );
      expect(service.listByOrg).not.toHaveBeenCalled();
    });
  });

  describe('deleteCustomerAccount()', () => {
    it('delegates to the service with org, user sub and caller', async () => {
      const user = token(['MANAGER'], ['havenwood']);
      service.deleteCustomer.mockResolvedValue(true);
      await expect(resolver.deleteCustomerAccount(user, 'havenwood', 'c1')).resolves.toBe(true);
      expect(service.deleteCustomer).toHaveBeenCalledWith('havenwood', 'c1', user);
    });

    it('propagates service rejections', async () => {
      service.deleteCustomer.mockRejectedValue(new ForbiddenException());
      await expect(resolver.deleteCustomerAccount(token(['MANAGER']), 'havenwood', 'c1')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('guards', () => {
    it.each([
      ['orgAccounts', 'account:read'],
      ['deleteCustomerAccount', 'user:delete'],
    ] as const)('guards %s with JWT then %s', (method, ent) => {
      expect(meta(GUARDS_METADATA, method)).toEqual([JwtAuthGuard, EntitlementsGuard]);
      expect(meta(ENTITLEMENTS_KEY, method)).toEqual([ent]);
    });

    it('has no class-level guards or entitlements', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, AccountsResolver)).toBeUndefined();
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, AccountsResolver)).toBeUndefined();
    });

    it.each([
      ['EMPLOYEE', true],
      ['MANAGER', true],
      ['ADMIN', true],
      ['GUEST', false],
      ['RESIDENT', false],
      ['OWNER', false],
    ])('lets %s past the orgAccounts entitlement check: %s', (role, allowed) => {
      expect(passesEntitlementsGuard(AccountsResolver.prototype.orgAccounts, token([role]))).toBe(allowed);
    });

    it.each([
      ['MANAGER', true],
      ['ADMIN', true],
      ['EMPLOYEE', false],
      ['GUEST', false],
      ['RESIDENT', false],
      ['OWNER', false],
    ])('lets %s past the deleteCustomerAccount entitlement check: %s', (role, allowed) => {
      expect(passesEntitlementsGuard(AccountsResolver.prototype.deleteCustomerAccount, token([role]))).toBe(allowed);
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [GraphQLSchemaBuilderModule] }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([AccountsResolver]);
    });

    it('exposes `orgAccounts(org: String!): [CustomerAccount!]!`', () => {
      expect(describeField(schema.getQueryType(), 'orgAccounts')).toEqual({
        type: '[CustomerAccount!]!',
        args: { org: 'String!' },
      });
    });

    it('exposes `deleteCustomerAccount(org: String!, userSub: ID!): Boolean!`', () => {
      expect(describeField(schema.getMutationType(), 'deleteCustomerAccount')).toEqual({
        type: 'Boolean!',
        args: { org: 'String!', userSub: 'ID!' },
      });
    });

    it('defines CustomerAccount with a nullable email and nested stays and leases', () => {
      const type = schema.getType('CustomerAccount') as GraphQLObjectType | undefined;
      const fields = Object.fromEntries(
        Object.entries(type?.getFields() ?? {}).map(([k, f]) => [k, String(f.type)]),
      );
      expect(fields).toEqual({
        sub: 'ID!',
        username: 'String!',
        name: 'String!',
        email: 'String',
        roles: '[String!]!',
        stays: '[Stay!]!',
        leases: '[Lease!]!',
      });
    });
  });
});
