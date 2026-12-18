import { JWTPayload } from 'jose';

export const ENTITLEMENTS: Record<string, string[]> = {
  GUEST: ['reservation:read', 'payment:create', 'maintenance:create', 'review:create'],
  RESIDENT: ['lease:read', 'payment:create', 'maintenance:create'],
  OWNER: ['catalog:read', 'property:read', 'statement:read'],
  EMPLOYEE: ['property:read', 'maintenance:update', 'maintenance:read', 'account:read'],
  MANAGER: [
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
  ],
  ADMIN: ['*'],
};

export type KeycloakToken = JWTPayload & {
  sub: string;
  name?: string;
  orgs?: string[];
  realm_access?: { roles?: string[] };
};

export function rolesForToken(token: KeycloakToken): string[] {
  return (token.realm_access?.roles ?? []).filter((r) => r in ENTITLEMENTS);
}

export function entitlementsForToken(token: KeycloakToken): string[] {
  return [...new Set(rolesForToken(token).flatMap((r) => ENTITLEMENTS[r]))];
}

export function hasOrgAccess(token: KeycloakToken, org: string): boolean {
  if (rolesForToken(token).includes('ADMIN')) return true;
  return (token.orgs ?? []).includes(org);
}
