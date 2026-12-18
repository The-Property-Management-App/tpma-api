import 'reflect-metadata';
import { GUARDS_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import {
  GraphQLModule,
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import type { GraphQLObjectType, GraphQLSchema } from 'graphql';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { KeycloakToken } from '../auth/entitlements';
import { FeatureFlag } from './flags.model';
import { FlagsResolver } from './flags.resolver';
import { FlagsService } from './flags.service';

// Real JwtAuthGuard + EntitlementsGuard run in the endpoint tests; jose is stubbed
// so each "<name>.token" verifies to the matching payload below.
const TOKENS: Record<string, object> = {
  'manager.token': { sub: 'm', orgs: ['havenwood'], realm_access: { roles: ['MANAGER'] } },
  'admin.token': { sub: 'a', orgs: [], realm_access: { roles: ['ADMIN'] } },
  'resident.token': { sub: 'r', orgs: ['havenwood'], realm_access: { roles: ['RESIDENT'] } },
  'noroles.token': { sub: 'n' },
};

vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(() => Symbol('jwks')),
  jwtVerify: vi.fn(async (token: string) => {
    if (token in TOKENS) return { payload: TOKENS[token] };
    throw new Error('signature verification failed');
  }),
}));

const flag = (overrides: Partial<FeatureFlag> = {}): FeatureFlag => ({
  org: 'havenwood',
  key: 'k',
  enabled: true,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('FlagsResolver', () => {
  describe('unit', () => {
    let service: {
      listByOrg: ReturnType<typeof vi.fn>;
      setFlag: ReturnType<typeof vi.fn>;
      asyncIterableIterator: ReturnType<typeof vi.fn>;
    };
    let resolver: FlagsResolver;

    beforeEach(() => {
      service = {
        listByOrg: vi.fn(),
        setFlag: vi.fn(),
        asyncIterableIterator: vi.fn(),
      };
      resolver = new FlagsResolver(service as unknown as FlagsService);
    });

    it('flags() delegates to listByOrg with the org', () => {
      const result = [flag()];
      service.listByOrg.mockReturnValue(result);

      expect(resolver.flags('havenwood')).toBe(result);
      expect(service.listByOrg).toHaveBeenCalledWith('havenwood');
    });

    const user = (roles: string[], orgs?: string[]): KeycloakToken => ({
      sub: 'u1',
      realm_access: { roles },
      ...(orgs ? { orgs } : {}),
    });
    const manager = user(['MANAGER'], ['havenwood']);

    it('setFlag() delegates to the service and returns its promise result', async () => {
      const updated = flag({ enabled: false });
      service.setFlag.mockResolvedValue(updated);

      await expect(resolver.setFlag(manager, 'havenwood', 'k', false)).resolves.toBe(updated);
      expect(service.setFlag).toHaveBeenCalledWith('havenwood', 'k', false);
    });

    it('setFlag() propagates service rejections', async () => {
      service.setFlag.mockRejectedValue(new Error('boom'));
      await expect(resolver.setFlag(manager, 'havenwood', 'k', true)).rejects.toThrow('boom');
    });

    it('setFlag() allows a user for any org listed in their token', async () => {
      service.setFlag.mockResolvedValue(flag({ org: 'palmetto-pearl' }));
      const u = user(['MANAGER'], ['havenwood', 'palmetto-pearl']);

      await resolver.setFlag(u, 'palmetto-pearl', 'k', true);
      expect(service.setFlag).toHaveBeenCalledWith('palmetto-pearl', 'k', true);
    });

    it('setFlag() allows ADMIN for an org not listed in their token', async () => {
      service.setFlag.mockResolvedValue(flag({ org: 'palmetto-pearl' }));

      await resolver.setFlag(user(['ADMIN'], []), 'palmetto-pearl', 'k', true);
      expect(service.setFlag).toHaveBeenCalledWith('palmetto-pearl', 'k', true);
    });

    // setFlag is not async, so the org check throws synchronously rather than
    // returning a rejected promise.
    it.each([
      ['an org outside their token', user(['MANAGER'], ['havenwood'])],
      ['a token without orgs', user(['MANAGER'])],
    ])('setFlag() throws ForbiddenException for %s without calling the service', (_label, u) => {
      expect(() => resolver.setFlag(u, 'palmetto-pearl', 'k', true)).toThrow(ForbiddenException);
      expect(service.setFlag).not.toHaveBeenCalled();
    });

    it('setFlag() names the org in the ForbiddenException message', () => {
      expect(() => resolver.setFlag(manager, 'palmetto-pearl', 'k', true)).toThrow(
        'Not authorized to manage flags for org "palmetto-pearl"',
      );
    });

    it('flagChanged() returns the service iterator regardless of org', () => {
      const iterator = Symbol('iterator');
      service.asyncIterableIterator.mockReturnValue(iterator);

      expect(resolver.flagChanged('havenwood')).toBe(iterator);
      expect(resolver.flagChanged('palmetto-pearl')).toBe(iterator);
      expect(service.asyncIterableIterator).toHaveBeenCalledTimes(2);
    });
  });

  describe('guard metadata', () => {
    const handler = (name: keyof FlagsResolver) => FlagsResolver.prototype[name];

    it('protects setFlag with JwtAuthGuard then EntitlementsGuard', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler('setFlag'))).toEqual([
        JwtAuthGuard,
        EntitlementsGuard,
      ]);
    });

    it('requires the flags:manage entitlement on setFlag', () => {
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, handler('setFlag'))).toEqual(['flags:manage']);
    });

    it('injects the current user as the first setFlag argument', () => {
      const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, FlagsResolver, 'setFlag');
      const userArg = Object.values(args as Record<string, { index: number; factory?: unknown }>)
        .find((a) => a.index === 0);
      expect(userArg?.factory).toBeTypeOf('function');

      // Compare with the factory CurrentUser registers on a throwaway class.
      class Probe {
        handler(_u: unknown) {
          return _u;
        }
      }
      CurrentUser()(Probe.prototype, 'handler', 0);
      const probe = Reflect.getMetadata(ROUTE_ARGS_METADATA, Probe, 'handler');
      expect(userArg?.factory).toBe(Object.values(probe as Record<string, { factory: unknown }>)[0].factory);
    });

    it.each(['flags', 'flagChanged'] as const)('leaves %s unguarded', (name) => {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler(name))).toBeUndefined();
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, handler(name))).toBeUndefined();
    });

    it('has no class-level guards or entitlements', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, FlagsResolver)).toBeUndefined();
      expect(Reflect.getMetadata(ENTITLEMENTS_KEY, FlagsResolver)).toBeUndefined();
    });
  });

  describe('schema', () => {
    let schema: GraphQLSchema;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [GraphQLSchemaBuilderModule],
      }).compile();
      schema = await moduleRef.get(GraphQLSchemaFactory).create([FlagsResolver]);
    });

    // Types are compared as strings: vitest loads graphql's ESM build while Nest
    // uses the CJS build, so instanceof / printSchema across the two would fail.
    const describeField = (type: GraphQLObjectType | null | undefined, name: string) => {
      const field = type?.getFields()[name];
      return {
        type: String(field?.type),
        args: Object.fromEntries((field?.args ?? []).map((a) => [a.name, String(a.type)])),
      };
    };

    it('exposes `flags(org: String!): [FeatureFlag!]!`', () => {
      expect(describeField(schema.getQueryType(), 'flags')).toEqual({
        type: '[FeatureFlag!]!',
        args: { org: 'String!' },
      });
    });

    it('exposes `setFlag(org: String!, key: String!, enabled: Boolean!): FeatureFlag!`', () => {
      expect(describeField(schema.getMutationType(), 'setFlag')).toEqual({
        type: 'FeatureFlag!',
        args: { org: 'String!', key: 'String!', enabled: 'Boolean!' },
      });
    });

    it('exposes `flagChanged(org: String!): FeatureFlag!` as a subscription', () => {
      expect(describeField(schema.getSubscriptionType(), 'flagChanged')).toEqual({
        type: 'FeatureFlag!',
        args: { org: 'String!' },
      });
    });

    it('defines FeatureFlag with non-null org, key, enabled and updatedAt', () => {
      const type = schema.getType('FeatureFlag') as GraphQLObjectType | undefined;
      const fields = Object.fromEntries(
        Object.entries(type?.getFields() ?? {}).map(([k, f]) => [k, String(f.type)]),
      );
      expect(fields).toEqual({
        org: 'String!',
        key: 'String!',
        enabled: 'Boolean!',
        updatedAt: 'String!',
      });
    });
  });

  describe('GraphQL endpoint', () => {
    let app: INestApplication;
    let url: string;

    const FLAGS = 'query ($org: String!) { flags(org: $org) { org key enabled updatedAt } }';
    const SET_FLAG = `mutation ($org: String!, $key: String!, $enabled: Boolean!) {
      setFlag(org: $org, key: $key, enabled: $enabled) { org key enabled updatedAt }
    }`;

    const post = (body: unknown, token?: string) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      }).then((r) => r.json());

    beforeEach(async () => {
      // Fresh app per test so the in-memory store starts from seed data.
      const moduleRef = await Test.createTestingModule({
        imports: [
          GraphQLModule.forRoot<ApolloDriverConfig>({
            driver: ApolloDriver,
            autoSchemaFile: true,
            context: ({ req }: { req: unknown }) => ({ req }),
          }),
        ],
        providers: [FlagsResolver, FlagsService],
      }).compile();
      app = moduleRef.createNestApplication({ logger: false });
      await app.listen(0, '127.0.0.1');
      url = `${await app.getUrl()}/graphql`.replace('[::1]', '127.0.0.1');
    });

    afterEach(async () => {
      await app?.close();
    });

    describe('flags query', () => {
      it('returns seeded flags for an org without authentication', async () => {
        const body = await post({ query: FLAGS, variables: { org: 'havenwood' } });
        expect(body.errors).toBeUndefined();
        expect(body.data.flags.map((f: FeatureFlag) => f.key)).toEqual([
          'payments.pay_rent',
          'maintenance.requests',
        ]);
      });

      it('returns [] for an unknown org', async () => {
        const body = await post({ query: FLAGS, variables: { org: 'nope' } });
        expect(body.data).toEqual({ flags: [] });
      });

      it('requires the org argument', async () => {
        const body = await post({ query: '{ flags { key } }' });
        expect(body.errors?.[0]?.message).toMatch(/argument "org".*required/i);
      });
    });

    describe('setFlag mutation', () => {
      const vars = { org: 'havenwood', key: 'payments.pay_rent', enabled: false };

      it.each(['manager.token', 'admin.token'])('allows %s and persists the change', async (token) => {
        const body = await post({ query: SET_FLAG, variables: vars }, token);

        expect(body.errors).toBeUndefined();
        expect(body.data.setFlag).toMatchObject({
          org: 'havenwood',
          key: 'payments.pay_rent',
          enabled: false,
        });
        expect(new Date(body.data.setFlag.updatedAt).toISOString()).toBe(
          body.data.setFlag.updatedAt,
        );

        const after = await post({ query: FLAGS, variables: { org: 'havenwood' } });
        expect(after.data.flags[0]).toEqual(body.data.setFlag);
      });

      it.each([
        ['no token', undefined],
        ['a token that fails verification', 'bad.token'],
      ])('rejects %s as Unauthorized and leaves the flag unchanged', async (_label, token) => {
        const body = await post({ query: SET_FLAG, variables: vars }, token);
        expect(body.data).toBeNull();
        expect(body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

        const after = await post({ query: FLAGS, variables: { org: 'havenwood' } });
        expect(after.data.flags[0].enabled).toBe(true);
      });

      it.each(['resident.token', 'noroles.token'])(
        'rejects %s as Forbidden and leaves the flag unchanged',
        async (token) => {
          const body = await post({ query: SET_FLAG, variables: vars }, token);
          expect(body.data).toBeNull();
          expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

          const after = await post({ query: FLAGS, variables: { org: 'havenwood' } });
          expect(after.data.flags[0].enabled).toBe(true);
        },
      );

      it('rejects a non-boolean enabled value before running guards', async () => {
        const body = await post(
          { query: SET_FLAG, variables: { ...vars, enabled: 'yes' } },
          'manager.token',
        );
        expect(body.errors?.[0]?.message).toMatch(/Boolean/);
      });

      const otherOrg = { org: 'palmetto-pearl', key: 'payments.pay_stay', enabled: false };

      it('forbids a MANAGER from changing flags of an org they do not belong to', async () => {
        const body = await post({ query: SET_FLAG, variables: otherOrg }, 'manager.token');
        expect(body.data).toBeNull();
        expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
        expect(body.errors?.[0]?.message).toBe(
          'Not authorized to manage flags for org "palmetto-pearl"',
        );

        const after = await post({ query: FLAGS, variables: { org: 'palmetto-pearl' } });
        expect(after.data.flags[0].enabled).toBe(true);
      });

      it('allows ADMIN to change flags of an org outside their token', async () => {
        const body = await post({ query: SET_FLAG, variables: otherOrg }, 'admin.token');
        expect(body.errors).toBeUndefined();
        expect(body.data.setFlag).toMatchObject(otherOrg);
      });
    });
  });
});
