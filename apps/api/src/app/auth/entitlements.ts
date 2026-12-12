import { JWTPayload } from 'jose';

export const ENTITLEMENTS: Record<string, string[]> = {
  GUEST: ['catalog:read'],
  RESIDENT: ['catalog:read', 'lease:read', 'maintenance:create', 'payment:create'],
  OWNER: ['catalog:read', 'property:read', 'statement:read'],
  EMPLOYEE: ['property:read', 'maintenance:update'],
  MANAGER: ['property:read', 'lease:read', 'maintenance:read', 'reports:read', 'flags:manage'],
  ADMIN: ['*'],
};

export type KeycloakToken = JWTPayload & {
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
