import { MeResolver } from './me.resolver';

describe('MeResolver', () => {
  const resolver = new MeResolver();

  it('maps the token subject, name and orgs', () => {
    const me = resolver.me({ sub: 'user-1', name: 'Jane', orgs: ['org-a', 'org-b'] });
    expect(me.id).toBe('user-1');
    expect(me.name).toBe('Jane');
    expect(me.orgs).toEqual(['org-a', 'org-b']);
  });

  it('falls back to safe defaults for a bare token', () => {
    expect(resolver.me({})).toEqual({
      id: '',
      name: undefined,
      roles: [],
      orgs: [],
      entitlements: [],
    });
  });

  it('handles realm_access without roles', () => {
    const me = resolver.me({ sub: 'u', realm_access: {} });
    expect(me.roles).toEqual([]);
    expect(me.entitlements).toEqual([]);
  });

  it('returns entitlements for a single known role', () => {
    const me = resolver.me({ sub: 'u', realm_access: { roles: ['GUEST'] } });
    expect(me.roles).toEqual(['GUEST']);
    expect(me.entitlements).toEqual(['catalog:read']);
  });

  it('drops roles that have no entitlement mapping', () => {
    const me = resolver.me({
      sub: 'u',
      realm_access: { roles: ['offline_access', 'uma_authorization', 'OWNER', 'default-roles-tpma'] },
    });
    expect(me.roles).toEqual(['OWNER']);
    expect(me.entitlements).toEqual(['catalog:read', 'property:read', 'statement:read']);
  });

  it('merges and de-duplicates entitlements across roles, preserving order', () => {
    const me = resolver.me({ sub: 'u', realm_access: { roles: ['RESIDENT', 'OWNER'] } });
    expect(me.roles).toEqual(['RESIDENT', 'OWNER']);
    expect(me.entitlements).toEqual([
      'catalog:read',
      'lease:read',
      'maintenance:create',
      'payment:create',
      'property:read',
      'statement:read',
    ]);
  });

  it('gives ADMIN the wildcard entitlement', () => {
    const me = resolver.me({ sub: 'u', realm_access: { roles: ['ADMIN'] } });
    expect(me.entitlements).toEqual(['*']);
  });

  it('keeps MANAGER read-only', () => {
    const me = resolver.me({ sub: 'u', realm_access: { roles: ['MANAGER'] } });
    expect(me.entitlements.every((e) => e.endsWith(':read'))).toBe(true);
  });
});
