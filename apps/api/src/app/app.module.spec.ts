import 'reflect-metadata';

// ConfigModule.forRoot validates env when app.module is imported, so set fake values
// first. Explicit values also win over anything Nx loads from the workspace .env,
// so these tests never see real credentials. vi.hoisted runs before the imports.
vi.hoisted(() => {
  Object.assign(process.env, {
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/test',
    IMAGE_BASE_URL: 'http://images.test',
    KEYCLOAK_ADMIN_URL: 'http://keycloak.test',
    KEYCLOAK_REALM: 'tpma-test',
    KEYCLOAK_ADMIN_CLIENT_ID: 'test-client',
    KEYCLOAK_ADMIN_CLIENT_SECRET: 'test-secret',
  });
});

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client, createClient } from 'graphql-ws';
import WebSocket from 'ws';
import { AccountsResolver } from './accounts/accounts.resolver';
import { AccountsService } from './accounts/accounts.service';
import { AppModule } from './app.module';
import { ServiceTasksResolver } from './service-tasks/service-tasks.resolver';
import { ServiceTasksService } from './service-tasks/service-tasks.service';
import { KeycloakAdminService } from './auth/services/keycloak-admin.service';
import { LeasesResolver } from './leases/leases.resolver';
import { LeasesService } from './leases/leases.service';
import { OrganizationsResolver } from './organizations/organizations.resolver';
import { OrganizationsService } from './organizations/organizations.service';
import { PrismaService } from './prisma/prisma.service';
import { PropertiesResolver } from './properties/properties.resolver';
import { PropertiesService } from './properties/properties.service';
import { StatementsResolver } from './statements/statements.resolver';
import { StatementsService } from './statements/statements.service';
import { StaysResolver } from './stays/stays.resolver';
import { StaysService } from './stays/stays.service';
import { FeatureFlag } from './flags/flags.model';
import { FlagsResolver } from './flags/flags.resolver';
import { FlagsService } from './flags/flags.service';
import { HealthResolver } from './health.resolver';
import { MeResolver } from './me/me.resolver';
import { ReportsResolver } from './reports/reports.resolver';

const TOKENS: Record<string, object> = {
  'manager.token': { sub: 'm', orgs: ['havenwood'], realm_access: { roles: ['MANAGER'] } },
  'multi-org-manager.token': {
    sub: 'mm',
    orgs: ['havenwood', 'palmetto-pearl'],
    realm_access: { roles: ['MANAGER'] },
  },
};

vi.mock('jose', () => ({
  createRemoteJWKSet: vi.fn(() => Symbol('jwks')),
  jwtVerify: vi.fn(async (token: string) => {
    if (token in TOKENS) return { payload: TOKENS[token] };
    throw new Error('signature verification failed');
  }),
}));

const SET_FLAG = `mutation ($org: String!, $key: String!, $enabled: Boolean!) {
  setFlag(org: $org, key: $key, enabled: $enabled) { org key enabled updatedAt }
}`;
const FLAG_CHANGED =
  'subscription ($org: String!) { flagChanged(org: $org) { org key enabled updatedAt } }';

describe('AppModule', () => {
  let app: INestApplication;
  let httpUrl: string;
  let wsUrl: string;
  const clients: Client[] = [];

  const post = (body: unknown, token?: string) =>
    fetch(httpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }).then((r) => r.json());

  // setFlag is org-scoped, so use a manager whose token lists both seeded orgs.
  const setFlag = (org: string, key: string, enabled: boolean) =>
    post({ query: SET_FLAG, variables: { org, key, enabled } }, 'multi-org-manager.token');

  /** Subscribes to flagChanged for an org; resolves once the server has acknowledged. */
  async function subscribe(org: string) {
    const events: FeatureFlag[] = [];
    const errors: unknown[] = [];
    let onEvent: (() => void) | undefined;

    const client = createClient({
      url: wsUrl,
      webSocketImpl: WebSocket,
      lazy: false,
      retryAttempts: 0,
    });
    clients.push(client);

    await new Promise<void>((resolve, reject) => {
      client.on('connected', () => resolve());
      client.on('error', reject);
    });

    client.subscribe<{ flagChanged: FeatureFlag }>(
      { query: FLAG_CHANGED, variables: { org } },
      {
        next: (r) => {
          if (r.errors) errors.push(...r.errors);
          if (r.data) events.push(r.data.flagChanged);
          onEvent?.();
        },
        error: (e) => errors.push(e),
        complete: () => undefined,
      },
    );
    // Give the server a moment to register the subscription before publishing.
    await new Promise((r) => setTimeout(r, 50));

    const waitForEvents = (n: number, timeoutMs = 2000) =>
      new Promise<FeatureFlag[]>((resolve, reject) => {
        if (events.length >= n) return resolve(events);
        const timer = setTimeout(
          () => reject(new Error(`timed out waiting for ${n} event(s), got ${events.length}`)),
          timeoutMs,
        );
        onEvent = () => {
          if (events.length >= n) {
            clearTimeout(timer);
            resolve(events);
          }
        };
      });

    return { events, errors, waitForEvents };
  }

  // Stands in for Postgres: no connection is made and each test controls the rows.
  let prisma: {
    organization: { findMany: ReturnType<typeof vi.fn> };
    property: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
    lease: { findMany: ReturnType<typeof vi.fn> };
    stay: { findMany: ReturnType<typeof vi.fn> };
  };

  beforeEach(async () => {
    prisma = {
      organization: { findMany: vi.fn(async () => []) },
      property: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) },
      lease: { findMany: vi.fn(async () => []) },
      stay: { findMany: vi.fn(async () => []) },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    httpUrl = `${await app.getUrl()}/graphql`.replace('[::1]', '127.0.0.1');
    wsUrl = httpUrl.replace(/^http/, 'ws');
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.dispose()));
    await app?.close();
  });

  describe('providers', () => {
    it.each([
      HealthResolver,
      MeResolver,
      ReportsResolver,
      FlagsResolver,
      FlagsService,
      PropertiesResolver,
      PropertiesService,
      LeasesResolver,
      LeasesService,
      StaysResolver,
      StaysService,
      StatementsResolver,
      StatementsService,
      OrganizationsResolver,
      OrganizationsService,
      KeycloakAdminService,
      AccountsResolver,
      AccountsService,
      ServiceTasksService,
      ServiceTasksResolver,
    ])(
      'registers %o',
      (provider) => {
        expect(app.get(provider)).toBeInstanceOf(provider);
      },
    );

    it('wires AccountsService to the shared Keycloak, stays and leases providers', () => {
      const accounts = app.get(AccountsService) as unknown as {
        keycloakAdmin: KeycloakAdminService;
        stays: StaysService;
        leases: LeasesService;
        prisma: unknown;
      };
      expect(accounts.keycloakAdmin).toBe(app.get(KeycloakAdminService));
      expect(accounts.stays).toBe(app.get(StaysService));
      expect(accounts.leases).toBe(app.get(LeasesService));
      expect(accounts.prisma).toBe(prisma);
    });

    it('wires ServiceTasksService to Prisma and the shared Keycloak admin service', () => {
      const tasks = app.get(ServiceTasksService) as unknown as {
        prisma: unknown;
        keycloakAdmin: KeycloakAdminService;
      };
      expect(tasks.prisma).toBe(prisma);
      expect(tasks.keycloakAdmin).toBe(app.get(KeycloakAdminService));
      const resolver = app.get(ServiceTasksResolver) as unknown as { serviceTasks: ServiceTasksService };
      expect(resolver.serviceTasks).toBe(app.get(ServiceTasksService));
    });

    it('shares a single FlagsService between the resolver and the module', () => {
      const resolver = app.get(FlagsResolver) as unknown as { flagsService: FlagsService };
      expect(resolver.flagsService).toBe(app.get(FlagsService));
    });

    it('injects the same FlagsService into StaysService', () => {
      const stays = app.get(StaysService) as unknown as { flags: FlagsService };
      expect(stays.flags).toBe(app.get(FlagsService));
    });
  });

  describe('HTTP', () => {
    it('still serves the existing health query', async () => {
      await expect(post({ query: '{ health }' })).resolves.toEqual({ data: { health: 'ok' } });
    });

    it('serves the flags query', async () => {
      const body = await post({
        query: 'query ($org: String!) { flags(org: $org) { key } }',
        variables: { org: 'palmetto-pearl' },
      });
      expect(body.data.flags).toEqual([
        { key: 'payments.pay_stay' },
        { key: 'maintenance.requests' },
        { key: 'bookings.short_term' },
      ]);
    });

    it('serves organizations from Prisma', async () => {
      prisma.organization.findMany.mockResolvedValue([{ id: 'havenwood', name: 'Havenwood' }]);
      const body = await post({ query: '{ organizations { id name } }' });
      expect(body).toEqual({ data: { organizations: [{ id: 'havenwood', name: 'Havenwood' }] } });
    });

    it('builds property image URLs from IMAGE_BASE_URL', async () => {
      prisma.property.findUnique.mockResolvedValue({
        id: 'hw-1', org: 'havenwood', name: 'Home', location: 'Canton, GA', type: 'Single-Family',
        rateCents: 215000, ratePeriod: 'MONTH', beds: 3, baths: 2, sqft: 1800, available: true,
        imagePath: 'havenwood/hw-1.webp', summary: '', cleaningFeeCents: null,
      });
      const body = await post({ query: '{ property(id: "hw-1") { imageUrl rateLabel } }' });
      expect(body.data.property).toEqual({ imageUrl: 'http://images.test/havenwood/hw-1.webp', rateLabel: '$2,150 / mo' });
    });

    it.each([
      ['myLeases', '{ myLeases { id } }'],
      ['myStays', '{ myStays { id } }'],
      ['myStatements', '{ myStatements { id } }'],
      ['myOwnedProperties', '{ myOwnedProperties { id } }'],
    ])('requires a bearer token for %s', async (_name, query) => {
      const body = await post({ query });
      expect(body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    });

    it('forbids a signed-in user without the entitlement', async () => {
      // MANAGER has lease:read but not statement:read.
      const body = await post({ query: '{ myStatements { id } }' }, 'manager.token');
      expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
      expect(prisma.property.findMany).not.toHaveBeenCalled();
    });

    it('passes the request into the GraphQL context so guards can read headers', async () => {
      const body = await post(
        { query: SET_FLAG, variables: { org: 'havenwood', key: 'x', enabled: true } },
        'manager.token',
      );
      expect(body.errors).toBeUndefined();
      expect(body.data.setFlag.key).toBe('x');
    });
  });

  describe('graphql-ws subscriptions', () => {
    it('accepts graphql-ws connections on /graphql', async () => {
      const { errors } = await subscribe('havenwood');
      expect(errors).toEqual([]);
    });

    it('pushes flagChanged events for the subscribed org', async () => {
      const sub = await subscribe('havenwood');

      const res = await setFlag('havenwood', 'payments.pay_rent', false);
      const [event] = await sub.waitForEvents(1);

      expect(event).toEqual(res.data.setFlag);
      expect(sub.errors).toEqual([]);
    });

    it('filters out events for other orgs', async () => {
      const haven = await subscribe('havenwood');
      const palm = await subscribe('palmetto-pearl');

      await setFlag('palmetto-pearl', 'payments.pay_stay', false);
      await setFlag('havenwood', 'payments.pay_rent', false);

      await haven.waitForEvents(1);
      await palm.waitForEvents(1);
      // Allow any stray cross-org deliveries to arrive before asserting.
      await new Promise((r) => setTimeout(r, 50));

      expect(haven.events.map((e) => e.org)).toEqual(['havenwood']);
      expect(palm.events.map((e) => e.org)).toEqual(['palmetto-pearl']);
    });

    it('delivers successive changes in order', async () => {
      const sub = await subscribe('havenwood');

      await setFlag('havenwood', 'payments.pay_rent', false);
      await setFlag('havenwood', 'payments.pay_rent', true);

      const events = await sub.waitForEvents(2);
      expect(events.map((e) => e.enabled)).toEqual([false, true]);
    });

    it('does not emit when a setFlag call is rejected', async () => {
      const sub = await subscribe('havenwood');

      const body = await post({
        query: SET_FLAG,
        variables: { org: 'havenwood', key: 'payments.pay_rent', enabled: false },
      });
      expect(body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

      await new Promise((r) => setTimeout(r, 100));
      expect(sub.events).toEqual([]);
    });

    it('does not emit when setFlag is forbidden for an org outside the token', async () => {
      const sub = await subscribe('palmetto-pearl');

      const body = await post(
        { query: SET_FLAG, variables: { org: 'palmetto-pearl', key: 'payments.pay_stay', enabled: false } },
        'manager.token',
      );
      expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      await new Promise((r) => setTimeout(r, 100));
      expect(sub.events).toEqual([]);
    });
  });
});
