// me.resolver.ts
import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { JWTPayload } from 'jose';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Me } from './me.model';

// Example values, not final. Adjust once the MANAGER read-only questions are settled.
const ENTITLEMENTS: Record<string, string[]> = {
  GUEST: ['catalog:read'],
  RESIDENT: ['catalog:read', 'lease:read', 'maintenance:create', 'payment:create'],
  OWNER: ['catalog:read', 'property:read', 'statement:read'],
  EMPLOYEE: ['property:read', 'maintenance:update'],
  MANAGER: ['property:read', 'lease:read', 'maintenance:read', 'reports:read'],
  ADMIN: ['*'],
};

type KeycloakToken = JWTPayload & {
  name?: string;
  orgs?: string[];
  realm_access?: { roles?: string[] };
};

@Resolver(() => Me)
export class MeResolver {
  @Query(() => Me)
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() token: KeycloakToken): Me {
    const roles = (token.realm_access?.roles ?? []).filter((r) => r in ENTITLEMENTS);
    return {
      id: token.sub ?? '',
      name: token.name,
      roles,
      orgs: token.orgs ?? [],
      entitlements: [...new Set(roles.flatMap((r) => ENTITLEMENTS[r]))],
    };
  }
}
