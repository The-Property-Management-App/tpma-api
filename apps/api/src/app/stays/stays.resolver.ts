import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/entitlements.guard';
import { RequireEntitlement } from '../auth/require-entitlement.decorator';
import { KeycloakToken } from '../auth/entitlements';
import { CurrentUser } from '../auth/current-user.decorator';
import { Stay } from './stay.model';
import { StaysService } from './stays.service';

@Resolver(() => Stay)
export class StaysResolver {
  constructor(private readonly stays: StaysService) {}

  @Query(() => [Stay])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('reservation:read')
  myStays(@CurrentUser() token: KeycloakToken): Promise<Stay[]> {
    return this.stays.findForGuest(token.sub!);
  }
}
