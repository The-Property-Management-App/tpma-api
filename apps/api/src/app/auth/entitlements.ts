import { JWTPayload } from 'jose';

export const ENTITLEMENTS: Record<string, string[]> = {
  GUEST: ['reservation:read', 'payment:create', 'maintenance:create', 'review:create'],
  RESIDENT: ['lease:read', 'payment:create', 'maintenance:create'],
  OWNER: ['catalog:read', 'property:read', 'statement:read'],
  EMPLOYEE: ['property:read', 'maintenance:update'],
  MANAGER: ['property:read', 'lease:read', 'maintenance:read', 'reports:read', 'flags:manage'],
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
