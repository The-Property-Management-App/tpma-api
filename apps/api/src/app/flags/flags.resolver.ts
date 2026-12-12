import { UseGuards } from '@nestjs/common';
import { Args, Mutation, Query, Resolver, Subscription } from '@nestjs/graphql';
import { EntitlementsGuard } from '../auth/entitlements.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequireEntitlement } from '../auth/require-entitlement.decorator';
import { FeatureFlag } from './flags.model';
import { FlagsService } from './flags.service';

@Resolver(() => FeatureFlag)
export class FlagsResolver {
  constructor(private readonly flagsService: FlagsService) {}

  @Query(() => [FeatureFlag])
  flags(@Args('org') org: string): FeatureFlag[] {
    return this.flagsService.listByOrg(org);
  }

  @Mutation(() => FeatureFlag)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('flags:manage')
  setFlag(
    @Args('org') org: string,
    @Args('key') key: string,
    @Args('enabled') enabled: boolean
  ): Promise<FeatureFlag> {
    return this.flagsService.setFlag(org, key, enabled);
  }

  @Subscription(() => FeatureFlag, {
    filter: (payload: { flagChanged: FeatureFlag }, variables: { org: string }) =>
      payload.flagChanged.org === variables.org,
  })
  flagChanged(@Args('org') _org: string) {
    return this.flagsService.asyncIterableIterator();
  }
}
