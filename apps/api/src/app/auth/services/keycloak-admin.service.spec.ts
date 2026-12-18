import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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

  /** Routes fetch by URL so tests don't depend on call order beyond the token request. */
  function routes(table: Record<string, Reply>, token: Reply = { body: { access_token: 'svc-token', expires_in: 300 } }) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === TOKEN_URL) return reply(token);
      const r = table[url];
      if (!r) throw new Error(`unexpected fetch ${url}`);
      return reply(r);
    });
  }
  const urls = () => fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET']);
  const roles = (...names: string[]) => ({ body: names.map((name) => ({ name })) });

  describe('listOrgCustomers', () => {
    const GROUPS = `${BASE}/groups?search=palmetto%20pearl&exact=true`;
    const MEMBERS = `${BASE}/groups/g%2F1/members?max=200`;
    const ROLES = (id: string) => `${BASE}/users/${id}/role-mappings/realm`;

    const members = [
      { id: 'c1', username: 'jdoe', firstName: 'Jane', lastName: 'Doe', email: 'jane@x.test' },
      { id: 'c2', username: 'solo', firstName: 'Solo' },
      { id: 'c3', username: 'nameless' },
      { id: 's1', username: 'staff', firstName: 'Sam' },
    ];
    const happy = (overrides: Record<string, Reply> = {}) =>
      routes({
        [GROUPS]: { body: [{ id: 'g-x', name: 'palmetto pearl-old' }, { id: 'g/1', name: 'palmetto pearl' }] },
        [MEMBERS]: { body: members },
        [ROLES('c1')]: roles('GUEST', 'offline_access', 'default-roles-tpma'),
        [ROLES('c2')]: roles('RESIDENT', 'OWNER'),
        [ROLES('c3')]: roles(),
        [ROLES('s1')]: roles('GUEST', 'EMPLOYEE'),
        ...overrides,
      });

    it('finds the exact org group, lists its members and maps non-staff customers', async () => {
      happy();
      await expect(new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl')).resolves.toEqual([
        { sub: 'c1', username: 'jdoe', name: 'Jane Doe', email: 'jane@x.test', roles: ['GUEST'] },
        { sub: 'c2', username: 'solo', name: 'Solo', email: null, roles: ['RESIDENT', 'OWNER'] },
        { sub: 'c3', username: 'nameless', name: 'nameless', email: null, roles: [] },
      ]);
    });

    it("calls group lookup, members (max 200), then every member's realm roles", async () => {
      happy();
      await new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl');
      const called = urls();
      expect(called.slice(0, 3)).toEqual([
        [TOKEN_URL, 'POST'],
        [GROUPS, 'GET'],
        [MEMBERS, 'GET'],
      ]);
      expect(called.slice(3).map(([u]) => u).sort()).toEqual(members.map((m) => ROLES(m.id)).sort());
    });

    it('fetches member roles concurrently', async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      happy();
      const base = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/role-mappings/')) await gate;
        return base(url, init);
      });

      const pending = new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl');
      await vi.waitFor(() =>
        expect(urls().filter(([u]) => String(u).includes('/role-mappings/'))).toHaveLength(members.length),
      );
      release();
      await expect(pending).resolves.toHaveLength(3);
    });

    it('keeps the member order from Keycloak (no sorting)', async () => {
      happy({ [MEMBERS]: { body: [...members].reverse() } });
      const result = await new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl');
      expect(result.map((c) => c.sub)).toEqual(['c3', 'c2', 'c1']);
    });

    it('authenticates admin calls with the service token only', async () => {
      happy();
      await new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl');
      for (const [, init] of fetchMock.mock.calls.slice(1)) {
        expect(init.headers).toEqual({ Authorization: 'Bearer svc-token' });
      }
    });

    it.each(['EMPLOYEE', 'MANAGER', 'ADMIN'])('skips members holding the %s role', async (role) => {
      happy({ [ROLES('c1')]: roles('GUEST', role) });
      const result = await new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl');
      expect(result.map((c) => c.sub)).toEqual(['c2', 'c3']);
    });

    it('returns [] without listing members when no group has exactly the org name', async () => {
      happy({ [GROUPS]: { body: [{ id: 'g-x', name: 'palmetto pearl-old' }] } });
      await expect(new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl')).resolves.toEqual([]);
      expect(urls().map(([u]) => u)).not.toContain(MEMBERS);
    });

    it('returns [] for a group with no members', async () => {
      happy({ [MEMBERS]: { body: [] } });
      await expect(new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl')).resolves.toEqual([]);
    });

    it.each([
      ['group lookup', GROUPS, 'Keycloak group lookup failed (500).'],
      ['members', MEMBERS, 'Keycloak group members failed (500).'],
      ['role lookup', ROLES('c2'), 'Keycloak role lookup failed (500).'],
    ])('throws ServiceUnavailable when the %s fails', async (_label, url, message) => {
      happy({ [url]: { status: 500 } });
      const err = await new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl').catch((e) => e);
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.message).toBe(message);
    });

    it('throws NotFound when a member disappears before its roles are read', async () => {
      happy({ [ROLES('c2')]: { status: 404 } });
      await expect(new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl')).rejects.toThrow(
        new NotFoundException('User not found.'),
      );
    });

    // Current behavior: members are requested with max=200 and no paging, so an
    // org with more than 200 members only has its first 200 considered.
    it('requests at most 200 members in a single page', async () => {
      happy();
      await new KeycloakAdminService(config()).listOrgCustomers('palmetto pearl');
      expect(urls().filter(([u]) => String(u).includes('/members'))).toEqual([[MEMBERS, 'GET']]);
    });
  });

  describe('getUserGroups', () => {
    const URL = `${BASE}/users/user%2F1/groups`;

    it("returns the names of the user's groups", async () => {
      routes({ [URL]: { body: [{ id: 'g1', name: 'havenwood' }, { id: 'g2', name: 'palmetto-pearl' }] } });
      await expect(new KeycloakAdminService(config()).getUserGroups('user/1')).resolves.toEqual([
        'havenwood',
        'palmetto-pearl',
      ]);
      expect(urls()).toEqual([
        [TOKEN_URL, 'POST'],
        [URL, 'GET'],
      ]);
      expect(fetchMock.mock.calls[1][1].headers).toEqual({ Authorization: 'Bearer svc-token' });
    });

    it('returns [] for a user in no groups', async () => {
      routes({ [URL]: { body: [] } });
      await expect(new KeycloakAdminService(config()).getUserGroups('user/1')).resolves.toEqual([]);
    });

    it('throws NotFound for an unknown user', async () => {
      routes({ [URL]: { status: 404 } });
      await expect(new KeycloakAdminService(config()).getUserGroups('user/1')).rejects.toThrow(
        new NotFoundException('User not found.'),
      );
    });

    it('throws ServiceUnavailable for other failures', async () => {
      routes({ [URL]: { status: 503 } });
      await expect(new KeycloakAdminService(config()).getUserGroups('user/1')).rejects.toThrow(
        new ServiceUnavailableException('Keycloak user groups failed (503).'),
      );
    });

    it('fails before calling the admin API when the token request fails', async () => {
      routes({}, { status: 401 });
      await expect(new KeycloakAdminService(config()).getUserGroups('user/1')).rejects.toThrow(
        'Keycloak service-account auth failed (401).',
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteCustomerUser', () => {
    const ROLES = `${BASE}/users/user%2F1/role-mappings/realm`;
    const USER = `${BASE}/users/user%2F1`;

    it("checks the user's realm roles, then deletes the user", async () => {
      routes({ [ROLES]: roles('GUEST'), [USER]: { status: 204 } });
      await expect(new KeycloakAdminService(config()).deleteCustomerUser('user/1')).resolves.toBeUndefined();
      expect(urls()).toEqual([
        [TOKEN_URL, 'POST'],
        [ROLES, 'GET'],
        [USER, 'DELETE'],
      ]);
      expect(fetchMock.mock.calls[2][1].headers).toEqual({ Authorization: 'Bearer svc-token' });
    });

    it('deletes a user with no realm roles', async () => {
      routes({ [ROLES]: roles(), [USER]: { status: 204 } });
      await new KeycloakAdminService(config()).deleteCustomerUser('user/1');
      expect(urls().at(-1)).toEqual([USER, 'DELETE']);
    });

    it.each(['EMPLOYEE', 'MANAGER', 'ADMIN'])('refuses to delete a %s and never sends DELETE', async (role) => {
      routes({ [ROLES]: roles('GUEST', role), [USER]: { status: 204 } });
      await expect(new KeycloakAdminService(config()).deleteCustomerUser('user/1')).rejects.toThrow(
        new ForbiddenException('Staff accounts cannot be deleted from customer management.'),
      );
      expect(urls().map(([, m]) => m)).not.toContain('DELETE');
    });

    it.each([
      ['role lookup', ROLES],
      ['delete', USER],
    ])('throws NotFound when the %s returns 404', async (_label, url) => {
      routes({ [ROLES]: roles('GUEST'), [USER]: { status: 204 }, [url]: { status: 404 } });
      await expect(new KeycloakAdminService(config()).deleteCustomerUser('user/1')).rejects.toThrow(
        new NotFoundException('User not found.'),
      );
    });

    it.each([
      ['role lookup', ROLES, 'Keycloak role lookup failed (500).'],
      ['delete', USER, 'Keycloak user delete failed (500).'],
    ])('throws ServiceUnavailable when the %s fails', async (_label, url, message) => {
      routes({ [ROLES]: roles('GUEST'), [USER]: { status: 204 }, [url]: { status: 500 } });
      await expect(new KeycloakAdminService(config()).deleteCustomerUser('user/1')).rejects.toThrow(
        new ServiceUnavailableException(message),
      );
    });
  });

  describe('listOrgEmployees', () => {
    const GROUPS = `${BASE}/groups?search=havenwood&exact=true`;
    const MEMBERS = `${BASE}/groups/g%2F1/members?max=200`;
    const ROLES = (id: string) => `${BASE}/users/${id}/role-mappings/realm`;

    const members = [
      { id: 'e2', username: 'zed', firstName: 'Zoe', lastName: 'Zane', email: 'zoe@x.test' },
      { id: 'e1', username: 'al', firstName: 'Al' },
      { id: 'e3', username: 'bob.user' },
      { id: 'e4', email: 'only@x.test' },
      { id: 'e5' },
      { id: 'm1', username: 'mgr', firstName: 'Mia' },
      { id: 'c1', username: 'guest', firstName: 'Gus' },
    ];
    const happy = (overrides: Record<string, Reply> = {}) =>
      routes({
        [GROUPS]: { body: [{ id: 'g-x', name: 'havenwood-old' }, { id: 'g/1', name: 'havenwood' }] },
        [MEMBERS]: { body: members },
        [ROLES('e1')]: roles('EMPLOYEE'),
        [ROLES('e2')]: roles('EMPLOYEE', 'offline_access'),
        [ROLES('e3')]: roles('EMPLOYEE'),
        [ROLES('e4')]: roles('EMPLOYEE'),
        [ROLES('e5')]: roles('EMPLOYEE'),
        [ROLES('m1')]: roles('MANAGER'),
        [ROLES('c1')]: roles('GUEST'),
        ...overrides,
      });

    it('returns EMPLOYEE members of the exact org group, sorted by name', async () => {
      happy();
      await expect(new KeycloakAdminService(config()).listOrgEmployees('havenwood')).resolves.toEqual([
        { sub: 'e1', name: 'Al', email: '' },
        { sub: 'e3', name: 'bob.user', email: '' },
        { sub: 'e5', name: 'e5', email: '' },
        { sub: 'e4', name: 'only@x.test', email: 'only@x.test' },
        { sub: 'e2', name: 'Zoe Zane', email: 'zoe@x.test' },
      ]);
    });

    it('falls back from full name to username, email, then id', async () => {
      happy();
      const result = await new KeycloakAdminService(config()).listOrgEmployees('havenwood');
      expect(Object.fromEntries(result.map((e) => [e.sub, e.name]))).toEqual({
        e1: 'Al',
        e2: 'Zoe Zane',
        e3: 'bob.user',
        e4: 'only@x.test',
        e5: 'e5',
      });
    });

    it('excludes members without the EMPLOYEE role, including managers', async () => {
      happy();
      const subs = (await new KeycloakAdminService(config()).listOrgEmployees('havenwood')).map((e) => e.sub);
      expect(subs).not.toContain('m1');
      expect(subs).not.toContain('c1');
    });

    it('includes a member who is both EMPLOYEE and MANAGER', async () => {
      happy({ [ROLES('m1')]: roles('MANAGER', 'EMPLOYEE') });
      const subs = (await new KeycloakAdminService(config()).listOrgEmployees('havenwood')).map((e) => e.sub);
      expect(subs).toContain('m1');
    });

    it('looks up the group, then members (max 200), then every member\'s roles', async () => {
      happy();
      await new KeycloakAdminService(config()).listOrgEmployees('havenwood');
      const called = urls();
      expect(called.slice(0, 3)).toEqual([
        [TOKEN_URL, 'POST'],
        [GROUPS, 'GET'],
        [MEMBERS, 'GET'],
      ]);
      expect(called.slice(3).map(([u]) => u).sort()).toEqual(members.map((m) => ROLES(m.id)).sort());
    });

    it('fetches member roles concurrently', async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      happy();
      const base = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (String(url).includes('/role-mappings/')) await gate;
        return base(url, init);
      });

      const pending = new KeycloakAdminService(config()).listOrgEmployees('havenwood');
      await vi.waitFor(() => expect(urls().filter(([u]) => String(u).includes('/role-mappings/'))).toHaveLength(members.length));
      release();
      await expect(pending).resolves.toHaveLength(5);
    });

    it('authenticates admin calls with the service token only', async () => {
      happy();
      await new KeycloakAdminService(config()).listOrgEmployees('havenwood');
      for (const [, init] of fetchMock.mock.calls.slice(1)) {
        expect(init.headers).toEqual({ Authorization: 'Bearer svc-token' });
      }
    });

    it('returns [] without listing members when no group has exactly the org name', async () => {
      happy({ [GROUPS]: { body: [{ id: 'g-x', name: 'havenwood-old' }] } });
      await expect(new KeycloakAdminService(config()).listOrgEmployees('havenwood')).resolves.toEqual([]);
      expect(urls().map(([u]) => u)).not.toContain(MEMBERS);
    });

    it.each([
      ['group lookup', GROUPS, 'Keycloak group lookup failed (500).'],
      ['members', MEMBERS, 'Keycloak group members failed (500).'],
    ])('throws ServiceUnavailable when the %s fails', async (_label, url, message) => {
      happy({ [url]: { status: 500 } });
      await expect(new KeycloakAdminService(config()).listOrgEmployees('havenwood')).rejects.toThrow(
        new ServiceUnavailableException(message),
      );
    });

    // Like listOrgCustomers, one failed role lookup fails the whole call.
    it.each([
      [404, new NotFoundException('User not found.')],
      [500, new ServiceUnavailableException('Keycloak role lookup failed (500).')],
    ])('fails the whole call when a role lookup returns %i', async (status, expected) => {
      happy({ [ROLES('e1')]: { status } });
      await expect(new KeycloakAdminService(config()).listOrgEmployees('havenwood')).rejects.toThrow(expected);
    });

    it('requests at most 200 members in a single page', async () => {
      happy();
      await new KeycloakAdminService(config()).listOrgEmployees('havenwood');
      expect(urls().filter(([u]) => String(u).includes('/members'))).toEqual([[MEMBERS, 'GET']]);
    });

    it('fails before calling the admin API when the token request fails', async () => {
      routes({}, { status: 401 });
      await expect(new KeycloakAdminService(config()).listOrgEmployees('havenwood')).rejects.toThrow(
        'Keycloak service-account auth failed (401).',
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
