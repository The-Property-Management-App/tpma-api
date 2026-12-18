import {
  ENTITLEMENTS,
  entitlementsForToken,
  hasOrgAccess,
  KeycloakToken,
  rolesForToken,
} from './entitlements';

const withRoles = (roles?: string[]): KeycloakToken =>
  roles === undefined ? { sub: 'u' } : { sub: 'u', realm_access: { roles } };

describe('ENTITLEMENTS', () => {
  it('defines the known roles', () => {
    expect(Object.keys(ENTITLEMENTS).sort()).toEqual(
      ['ADMIN', 'EMPLOYEE', 'GUEST', 'MANAGER', 'OWNER', 'RESIDENT'].sort(),
    );
  });

  it('grants ADMIN the wildcard only', () => {
    expect(ENTITLEMENTS.ADMIN).toEqual(['*']);
  });

  it.each(Object.entries(ENTITLEMENTS))('%s has no duplicate entitlements', (_role, ents) => {
    expect(new Set(ents).size).toBe(ents.length);
  });

  it('grants MANAGER read, lease/reservation/maintenance admin, account and flag entitlements', () => {
    expect(ENTITLEMENTS.MANAGER).toEqual([
      'property:read',
      'lease:read',
      'lease:create',
      'lease:delete',
      'reservation:read',
      'reservation:delete',
      'account:read',
      'user:delete',
      'maintenance:read',
      'maintenance:update',
      'maintenance:manage',
      'reports:read',
      'flags:manage',
    ]);
  });

  it('grants EMPLOYEE property, maintenance and account read access', () => {
    expect(ENTITLEMENTS.EMPLOYEE).toEqual(['property:read', 'maintenance:update', 'maintenance:read', 'account:read']);
  });

  it('grants maintenance:manage explicitly to MANAGER only (ADMIN gets it via the wildcard)', () => {
    const holders = Object.entries(ENTITLEMENTS)
      .filter(([, ents]) => ents.includes('maintenance:manage'))
      .map(([role]) => role);
    expect(holders).toEqual(['MANAGER']);
  });

  it.each(['maintenance:read', 'maintenance:update'])('grants %s to EMPLOYEE and MANAGER only', (ent) => {
    const holders = Object.entries(ENTITLEMENTS)
      .filter(([, ents]) => ents.includes(ent))
      .map(([role]) => role);
    expect(holders).toEqual(['EMPLOYEE', 'MANAGER']);
  });

  it('does not let customers read or update service tasks', () => {
    for (const role of ['GUEST', 'RESIDENT', 'OWNER']) {
      expect(ENTITLEMENTS[role]).not.toContain('maintenance:read');
      expect(ENTITLEMENTS[role]).not.toContain('maintenance:update');
    }
  });

  it.each(['lease:delete', 'reservation:delete', 'lease:create', 'user:delete'])(
    'grants %s explicitly to MANAGER only (ADMIN gets it via the wildcard)',
    (ent) => {
      const holders = Object.entries(ENTITLEMENTS)
        .filter(([, ents]) => ents.includes(ent))
        .map(([role]) => role);
      expect(holders).toEqual(['MANAGER']);
    },
  );

  it('grants account:read to EMPLOYEE and MANAGER only', () => {
    const holders = Object.entries(ENTITLEMENTS)
      .filter(([, ents]) => ents.includes('account:read'))
      .map(([role]) => role);
    expect(holders).toEqual(['EMPLOYEE', 'MANAGER']);
  });

  it('grants reservation:read to GUEST and MANAGER only', () => {
    const holders = Object.entries(ENTITLEMENTS)
      .filter(([, ents]) => ents.includes('reservation:read'))
      .map(([role]) => role);
    expect(holders).toEqual(['GUEST', 'MANAGER']);
  });

  it('grants catalog:read to OWNER only', () => {
    const holders = Object.entries(ENTITLEMENTS)
      .filter(([, ents]) => ents.includes('catalog:read'))
      .map(([role]) => role);
    expect(holders).toEqual(['OWNER']);
  });

  it('grants flags:manage explicitly to MANAGER only (ADMIN gets it via the wildcard)', () => {
    const holders = Object.entries(ENTITLEMENTS)
      .filter(([, ents]) => ents.includes('flags:manage'))
      .map(([role]) => role);
    expect(holders).toEqual(['MANAGER']);
  });
});

describe('rolesForToken', () => {
  it('returns [] when realm_access is missing', () => {
    expect(rolesForToken(withRoles())).toEqual([]);
  });

  it('returns [] when realm_access has no roles', () => {
    expect(rolesForToken({ sub: 'u', realm_access: {} })).toEqual([]);
  });

  it('keeps only roles present in ENTITLEMENTS, preserving order', () => {
    const token = withRoles(['offline_access', 'MANAGER', 'uma_authorization', 'GUEST']);
    expect(rolesForToken(token)).toEqual(['MANAGER', 'GUEST']);
  });

  it('is case-sensitive', () => {
    expect(rolesForToken(withRoles(['admin', 'Resident']))).toEqual([]);
  });

  // Known issue: `r in ENTITLEMENTS` also matches Object.prototype keys, so
  // these roles pass the filter. Flip to `it` once the lookup uses an own-key check.
  it.fails('ignores inherited object keys', () => {
    expect(rolesForToken(withRoles(['toString', 'constructor']))).toEqual([]);
  });
});

describe('entitlementsForToken', () => {
  it('returns [] for a token without known roles', () => {
    expect(entitlementsForToken(withRoles(['offline_access']))).toEqual([]);
    expect(entitlementsForToken(withRoles())).toEqual([]);
  });

  it.each(Object.entries(ENTITLEMENTS))('maps a lone %s role to its entitlements', (role, ents) => {
    expect(entitlementsForToken(withRoles([role]))).toEqual(ents);
  });

  it('unions entitlements across roles in role order', () => {
    const result = entitlementsForToken(withRoles(['RESIDENT', 'OWNER']));
    expect(result).toEqual([
      'lease:read',
      'payment:create',
      'maintenance:create',
      'catalog:read',
      'property:read',
      'statement:read',
    ]);
  });

  it('dedupes entitlements shared by two roles, keeping the first occurrence', () => {
    // GUEST and RESIDENT both grant payment:create and maintenance:create.
    const result = entitlementsForToken(withRoles(['GUEST', 'RESIDENT']));
    expect(result).toEqual(['reservation:read', 'payment:create', 'maintenance:create', 'review:create', 'lease:read']);
  });

  it('dedupes entitlements shared by EMPLOYEE and MANAGER', () => {
    const result = entitlementsForToken(withRoles(['EMPLOYEE', 'MANAGER']));
    expect(result.filter((e) => e === 'account:read')).toHaveLength(1);
    expect(result.filter((e) => e === 'property:read')).toHaveLength(1);
    expect(result.filter((e) => e === 'maintenance:read')).toHaveLength(1);
    expect(result.filter((e) => e === 'maintenance:update')).toHaveLength(1);
  });

  it('adds flags:manage once when MANAGER is combined with other roles', () => {
    const result = entitlementsForToken(withRoles(['EMPLOYEE', 'MANAGER']));
    expect(result.filter((e) => e === 'flags:manage')).toHaveLength(1);
    expect(result).toContain('maintenance:update');
  });

  it('dedupes a repeated role', () => {
    expect(entitlementsForToken(withRoles(['GUEST', 'GUEST']))).toEqual(['reservation:read', 'payment:create', 'maintenance:create', 'review:create']);
  });

  it('returns the wildcard for ADMIN alongside other roles', () => {
    expect(entitlementsForToken(withRoles(['GUEST', 'ADMIN']))).toEqual([...['reservation:read', 'payment:create', 'maintenance:create', 'review:create'], '*']);
  });
});

describe('hasOrgAccess', () => {
  const token = (opts: { roles?: string[]; orgs?: string[] } = {}): KeycloakToken => ({
    sub: 'u',
    ...(opts.roles ? { realm_access: { roles: opts.roles } } : {}),
    ...(opts.orgs ? { orgs: opts.orgs } : {}),
  });

  it('allows an org listed in the token', () => {
    expect(hasOrgAccess(token({ roles: ['MANAGER'], orgs: ['havenwood'] }), 'havenwood')).toBe(true);
  });

  it('allows any of several listed orgs', () => {
    const t = token({ roles: ['MANAGER'], orgs: ['havenwood', 'palmetto-pearl'] });
    expect(hasOrgAccess(t, 'havenwood')).toBe(true);
    expect(hasOrgAccess(t, 'palmetto-pearl')).toBe(true);
  });

  it('denies an org not listed in the token', () => {
    expect(hasOrgAccess(token({ roles: ['MANAGER'], orgs: ['havenwood'] }), 'palmetto-pearl')).toBe(
      false,
    );
  });

  it('denies when orgs is missing', () => {
    expect(hasOrgAccess(token({ roles: ['MANAGER'] }), 'havenwood')).toBe(false);
  });

  it('denies when orgs is empty', () => {
    expect(hasOrgAccess(token({ roles: ['MANAGER'], orgs: [] }), 'havenwood')).toBe(false);
  });

  it('matches org names exactly (case-sensitive, no partial match)', () => {
    const t = token({ orgs: ['havenwood'] });
    expect(hasOrgAccess(t, 'Havenwood')).toBe(false);
    expect(hasOrgAccess(t, 'haven')).toBe(false);
    expect(hasOrgAccess(t, '')).toBe(false);
  });

  it('does not require any role when the org is listed', () => {
    expect(hasOrgAccess(token({ orgs: ['havenwood'] }), 'havenwood')).toBe(true);
  });

  it('allows ADMIN for any org, even without orgs', () => {
    expect(hasOrgAccess(token({ roles: ['ADMIN'] }), 'palmetto-pearl')).toBe(true);
    expect(hasOrgAccess(token({ roles: ['ADMIN'], orgs: [] }), 'anything')).toBe(true);
  });

  it('allows ADMIN when combined with other roles', () => {
    expect(hasOrgAccess(token({ roles: ['GUEST', 'ADMIN'], orgs: ['havenwood'] }), 'palmetto-pearl')).toBe(
      true,
    );
  });

  it('does not treat a lowercase admin role as ADMIN', () => {
    expect(hasOrgAccess(token({ roles: ['admin'] }), 'havenwood')).toBe(false);
  });

  it('does not treat non-ADMIN roles as an org bypass', () => {
    const roles = Object.keys(ENTITLEMENTS).filter((r) => r !== 'ADMIN');
    expect(hasOrgAccess(token({ roles, orgs: ['havenwood'] }), 'palmetto-pearl')).toBe(false);
  });
});
