import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Me } from './me.model';
import { KeycloakToken, ENTITLEMENTS } from '../auth/entitlements';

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
