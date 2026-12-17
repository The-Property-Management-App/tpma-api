import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KeycloakAdminService } from './keycloak-admin.service';

const CONFIG: Record<string, string> = {
  KEYCLOAK_ADMIN_URL: 'http://kc.test/',
  KEYCLOAK_REALM: 'tpma realm',
  KEYCLOAK_ADMIN_CLIENT_ID: 'admin-cli',
  KEYCLOAK_ADMIN_CLIENT_SECRET: 's3cret',
};

const config = (overrides: Record<string, string | undefined> = {}) => {
  const values = { ...CONFIG, ...overrides };
  return {
    getOrThrow: vi.fn((key: string) => {
      const v = values[key];
      if (v === undefined) throw new Error(`Missing ${key}`);
      return v;
    }),
  } as unknown as ConfigService;
};

type Reply = { status?: number; body?: unknown; text?: string; headers?: Record<string, string> };

/** Builds a minimal fetch Response. */
const reply = ({ status = 200, body, text, headers = {} }: Reply = {}) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => text ?? JSON.stringify(body ?? ''),
    headers: { get: (h: string) => headers[h.toLowerCase()] ?? null },
  }) as unknown as Response;

const BASE = 'http://kc.test/admin/realms/tpma%20realm';
const TOKEN_URL = 'http://kc.test/realms/tpma%20realm/protocol/openid-connect/token';

describe('KeycloakAdminService', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  /** Replies in order: token, role lookup, role assign, group lookup, group join. */
  function happyPath(overrides: Partial<Record<'token' | 'role' | 'assign' | 'groups' | 'join', Reply>> = {}) {
    const replies = [
      overrides.token ?? { body: { access_token: 'svc-token', expires_in: 300 } },
      overrides.role ?? { body: { id: 'role-guest', name: 'GUEST' } },
      overrides.assign ?? { status: 204 },
      overrides.groups ?? { body: [{ id: 'g-other', name: 'havenwood-old' }, { id: 'g/1', name: 'havenwood' }] },
      overrides.join ?? { status: 204 },
    ];
    for (const r of replies) fetchMock.mockResolvedValueOnce(reply(r));
  }

  /** Queues the four admin-API replies without a token request (for a cached token). */
  function adminRepliesOnly() {
    fetchMock.mockResolvedValueOnce(reply({ body: { id: 'role-guest', name: 'GUEST' } }));
    fetchMock.mockResolvedValueOnce(reply({ status: 204 }));
    fetchMock.mockResolvedValueOnce(reply({ body: [{ id: 'g1', name: 'havenwood' }] }));
    fetchMock.mockResolvedValueOnce(reply({ status: 204 }));
  }

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('configuration', () => {
    it('reads every Keycloak setting with getOrThrow', () => {
      const cfg = config();
      new KeycloakAdminService(cfg);
      expect(vi.mocked(cfg.getOrThrow).mock.calls.map(([k]) => k)).toEqual(Object.keys(CONFIG));
    });

    it('fails fast when a setting is missing', () => {
      expect(() => new KeycloakAdminService(config({ KEYCLOAK_ADMIN_CLIENT_SECRET: undefined }))).toThrow(
        'Missing KEYCLOAK_ADMIN_CLIENT_SECRET',
      );
    });
  });

  describe('grantGuestAccess', () => {
    it('gets a client-credentials token, assigns GUEST and joins the org group', async () => {
      happyPath();
      await new KeycloakAdminService(config()).grantGuestAccess('user/1', 'havenwood');

      const calls = fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET']);
      expect(calls).toEqual([
        [TOKEN_URL, 'POST'],
        [`${BASE}/roles/GUEST`, 'GET'],
        [`${BASE}/users/user%2F1/role-mappings/realm`, 'POST'],
        [`${BASE}/groups?search=havenwood&exact=true`, 'GET'],
        [`${BASE}/users/user%2F1/groups/g%2F1`, 'PUT'],
      ]);
    });

    it('sends the client credentials as a form body', async () => {
      happyPath();
      await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood');
      const [, init] = fetchMock.mock.calls[0];
      expect(init.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
      expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
        grant_type: 'client_credentials',
        client_id: 'admin-cli',
        client_secret: 's3cret',
      });
    });

    it('authenticates admin calls with the service token', async () => {
      happyPath();
      await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood');
      for (const [, init] of fetchMock.mock.calls.slice(1)) {
        expect(init.headers).toEqual({ Authorization: 'Bearer svc-token', 'Content-Type': 'application/json' });
      }
    });

    it('assigns the role it looked up', async () => {
      happyPath();
      await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood');
      expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual([{ id: 'role-guest', name: 'GUEST' }]);
    });

    it('reuses the cached token until it is within 15s of expiry', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
      const service = new KeycloakAdminService(config());

      happyPath({ token: { body: { access_token: 't1', expires_in: 60 } } });
      await service.grantGuestAccess('u1', 'havenwood');

      // 44s later the 60s token is still outside its 15s safety margin: no new token request.
      vi.setSystemTime(new Date('2026-06-01T00:00:44Z'));
      adminRepliesOnly();
      await service.grantGuestAccess('u2', 'havenwood');
      expect(fetchMock.mock.calls.filter(([url]) => url === TOKEN_URL)).toHaveLength(1);

      // At 45s it is within 15s of expiry, so a fresh token is fetched.
      vi.setSystemTime(new Date('2026-06-01T00:00:45Z'));
      happyPath({ token: { body: { access_token: 't2', expires_in: 60 } } });
      await service.grantGuestAccess('u3', 'havenwood');
      expect(fetchMock.mock.calls.filter(([url]) => url === TOKEN_URL)).toHaveLength(2);
      expect(fetchMock.mock.calls.at(-1)?.[1].headers.Authorization).toBe('Bearer t2');
    });

    it('fails when the service account cannot authenticate', async () => {
      fetchMock.mockResolvedValueOnce(reply({ status: 401 }));
      const err = await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood').catch((e) => e);
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.message).toBe('Keycloak service-account auth failed (401).');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('includes the WWW-Authenticate header and body when the role lookup fails', async () => {
      happyPath({
        role: { status: 403, text: 'insufficient scope', headers: { 'www-authenticate': 'Bearer error="insufficient_scope"' } },
      });
      const err = await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood').catch((e) => e);
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.message).toBe('Keycloak role lookup failed (403): Bearer error="insufficient_scope" insufficient scope');
    });

    it('omits a missing WWW-Authenticate header from the role lookup error', async () => {
      happyPath({ role: { status: 404, text: 'not found' } });
      const err = await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood').catch((e) => e);
      expect(err.message).toBe('Keycloak role lookup failed (404):  not found');
    });

    it.each([
      ['assign', 'Keycloak role assign failed (500).'],
      ['groups', 'Keycloak group lookup failed (500).'],
      ['join', 'Keycloak group join failed (500).'],
    ] as const)('fails with a clear message when the %s step fails', async (step, message) => {
      happyPath({ [step]: { status: 500 } });
      const err = await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood').catch((e) => e);
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.message).toBe(message);
    });

    it('fails when no group has exactly the org name', async () => {
      happyPath({ groups: { body: [{ id: 'g1', name: 'havenwood-old' }] } });
      const err = await new KeycloakAdminService(config()).grantGuestAccess('u1', 'havenwood').catch((e) => e);
      expect(err.message).toBe('Keycloak group "havenwood" not found.');
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });
  });
});
