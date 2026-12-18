import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import {
  GraphQLModule,
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import type { GraphQLSchema } from 'graphql';
import { jwtVerify } from 'jose';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { ReportsResolver } from './reports.resolver';

// Real JwtAuthGuard + EntitlementsGuard run in the endpoint tests; jose is stubbed
// so "<role>.token" verifies to a token carrying that single realm role.
const ROLE_TOKENS: Record<string, object> = Object.fromEntries(
  ['GUEST', 'RESIDENT', 'OWNER', 'EMPLOYEE', 'MANAGER', 'ADMIN'].map((role) => [
    `${role.toLowerCase()}.token`,
    { sub: role, realm_access: { roles: [role] } },
  ]),
);
const TOKENS: Record<string, object> = {
  ...ROLE_TOKENS,
  'noroles.token': { sub: 'n' },
  'unknownrole.token': { sub: 'u', realm_access: { roles: ['offline_access'] } },
  'mixed.token': { sub: 'x', realm_access: { roles: ['GUEST', 'MANAGER'] } },
};

vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(() => Symbol('jwks')),
  jwtVerify: vi.fn(async (token: string) => {
    if (token in TOKENS) return { payload: TOKENS[token] };
    throw new Error('signature verification failed');
  }),
}));

const SUMMARY = 'Reports summary (authorized)';

describe('ReportsResolver', () => {
  describe('unit', () => {
    it('returns the summary string', () => {
      expect(new ReportsResolver().reportsSummary()).toBe(SUMMARY);
    });

    it('is stable across calls and instances', () => {
      const resolver = new ReportsResolver();
      expect(resolver.reportsSummary()).toBe(resolver.reportsSummary());
      expect(new ReportsResolver().reportsSummary()).toBe(resolver.reportsSummary());
    });
  });

  describe('guard metadata', () => {
    const handler = ReportsResolver.prototype.reportsSummary;

    it('protects reportsSummary with JwtAuthGuard then EntitlementsGuard', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
        JwtAuthGuard,
        EntitlementsGuard,
      ]);
    });

    it('requires exactly the reports:read entitlement', () => {
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, handler)).toEqual(['reports:read']);
    });

    it('has no class-level guards or entitlements', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, ReportsResolver)).toBeUndefined();
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, ReportsResolver)).toBeUndefined();
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [GraphQLSchemaBuilderModule],
      }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([ReportsResolver]);
    });

    // Types are compared as strings: vitest loads graphql's ESM build while Nest
    // uses the CJS build, so instanceof / printSchema across the two would fail.
    it('exposes a non-null String `reportsSummary` query with no arguments', () => {
      const field = schema.getQueryType()?.getFields()['reportsSummary'];
      expect(String(field?.type)).toBe('String!');
      expect(field?.args).toHaveLength(0);
    });

    it('contributes only the reportsSummary query', () => {
      expect(schema.getMutationType()).toBeFalsy();
      expect(schema.getSubscriptionType()).toBeFalsy();
      expect(Object.keys(schema.getQueryType()?.getFields() ?? {})).toEqual(['reportsSummary']);
    });
  });

  describe('GraphQL endpoint', () => {
    let app: INestApplication;
    let url: string;
    const QUERY = '{ reportsSummary }';

    const post = (body: unknown, authorization?: string) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify(body),
      }).then((r) => r.json());

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [
          GraphQLModule.forRoot<ApolloDriverConfig>({
            driver: ApolloDriver,
            autoSchemaFile: true,
            context: ({ req }: { req: unknown }) => ({ req }),
          }),
        ],
        providers: [ReportsResolver],
      }).compile();
      app = moduleRef.createNestApplication({ logger: false });
      await app.listen(0, '127.0.0.1');
      url = `${await app.getUrl()}/graphql`.replace('[::1]', '127.0.0.1');
    });

    afterAll(async () => {
      await app?.close();
    });

    beforeEach(() => {
      vi.mocked(jwtVerify).mockClear();
    });

    it.each(['manager.token', 'admin.token', 'mixed.token'])(
      'returns the summary for %s',
      async (token) => {
        const body = await post({ query: QUERY }, `Bearer ${token}`);
        expect(body).toEqual({ data: { reportsSummary: SUMMARY } });
      },
    );

    it('verifies the bearer token without the "Bearer " prefix', async () => {
      await post({ query: QUERY }, 'Bearer manager.token');
      expect(vi.mocked(jwtVerify).mock.calls[0][0]).toBe('manager.token');
    });

    it.each([
      ['no Authorization header', undefined],
      ['a non-Bearer scheme', 'Basic dXNlcjpwYXNz'],
      ['a lowercase bearer scheme', 'bearer manager.token'],
      ['a token that fails verification', 'Bearer bad.token'],
    ])('rejects a request with %s as Unauthorized', async (_label, authorization) => {
      const body = await post({ query: QUERY }, authorization);
      expect(body.data).toBeNull();
      expect(body.errors?.[0]?.message).toBe('Unauthorized');
      expect(body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    });

    it.each([
      'guest.token',
      'resident.token',
      'owner.token',
      'employee.token',
      'noroles.token',
      'unknownrole.token',
    ])('rejects %s as Forbidden', async (token) => {
      const body = await post({ query: QUERY }, `Bearer ${token}`);
      expect(body.data).toBeNull();
      expect(body.errors?.[0]?.message).toBe('Forbidden');
      expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    });

    it('does not reach the guards for an invalid query', async () => {
      const body = await post({ query: '{ reportsSummary { x } }' }, 'Bearer manager.token');
      expect(body.errors?.[0]?.message).toMatch(/must not have a selection/i);
      expect(jwtVerify).not.toHaveBeenCalled();
    });
  });
});
