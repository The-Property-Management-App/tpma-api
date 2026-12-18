import {ForbiddenException, UseGuards} from '@nestjs/common';
import {Args, ID, Mutation, Query, Resolver} from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';
import {hasOrgAccess, KeycloakToken} from '../auth/entitlements';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Lease } from './lease.model';
import { LeasesService } from './leases.service';

@Resolver(() => Lease)
export class LeasesResolver {
  constructor(private readonly leases: LeasesService) {}

  @Query(() => [Lease])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('lease:read')
  myLeases(@CurrentUser() token: KeycloakToken): Promise<Lease[]> {
    return this.leases.findForResident(token.sub);
  }

  @Query(() => [Lease])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('lease:read')
  leasesByOrg(@CurrentUser() user: KeycloakToken, @Args('org') org: string): Promise<Lease[]> {
    if (!hasOrgAccess(user, org)) {
      throw new ForbiddenException('Not authorized to view leases for this organization.');
    }
    return this.leases.findByOrg(org);
  }

  @Mutation(() => Boolean)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('lease:delete')
  deleteLease(
    @CurrentUser() user: KeycloakToken,
    @Args('id', { type: () => ID }) id: string
  ): Promise<boolean> {
    return this.leases.deleteLease(id, user);
  }
}
