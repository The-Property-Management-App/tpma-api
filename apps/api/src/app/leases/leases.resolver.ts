import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/entitlements.guard';
import { RequireEntitlement } from '../auth/require-entitlement.decorator';
import { KeycloakToken } from '../auth/entitlements';
import { CurrentUser } from '../auth/current-user.decorator';
import { Lease } from './lease.model';
import { LeasesService } from './leases.service';

@Resolver(() => Lease)
export class LeasesResolver {
  constructor(private readonly leases: LeasesService) {}

  @Query(() => [Lease])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('lease:read')
  myLeases(@CurrentUser() token: KeycloakToken): Promise<Lease[]> {
    return this.leases.findForResident(token.sub!);
  }
}
