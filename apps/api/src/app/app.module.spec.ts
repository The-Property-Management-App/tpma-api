import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client, createClient } from 'graphql-ws';
import WebSocket from 'ws';
import { AppModule } from './app.module';
import { FeatureFlag } from './flags/flags.model';
import { FlagsResolver } from './flags/flags.resolver';
import { FlagsService } from './flags/flags.service';
import { HealthResolver } from './health.resolver';
import { MeResolver } from './me/me.resolver';
import { ReportsResolver } from './reports/reports.resolver';

const TOKENS: Record<string, object> = {
  'manager.token': { sub: 'm', orgs: ['havenwood'], realm_access: { roles: ['MANAGER'] } },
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

  const setFlag = (org: string, key: string, enabled: boolean) =>
    post({ query: SET_FLAG, variables: { org, key, enabled } }, 'manager.token');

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

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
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
    it.each([HealthResolver, MeResolver, ReportsResolver, FlagsResolver, FlagsService])(
      'registers %o',
      (provider) => {
        expect(app.get(provider)).toBeInstanceOf(provider);
      },
    );

    it('shares a single FlagsService between the resolver and the module', () => {
      const resolver = app.get(FlagsResolver) as unknown as { flagsService: FlagsService };
      expect(resolver.flagsService).toBe(app.get(FlagsService));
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
      ]);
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
  });
});
