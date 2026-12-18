import { UseGuards } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';
import { KeycloakToken } from '../auth/entitlements';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PropertiesService } from './properties.service';
import { Property } from './property.model';

@Resolver(() => Property)
export class PropertiesResolver {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Query(() => [Property])
  properties(@Args('org') org: string): Promise<Property[]> {
    return this.propertiesService.findByOrg(org);
  }

  @Query(() => Property, { nullable: true })
  property(@Args('id', { type: () => ID }) id: string): Promise<Property | null> {
    return this.propertiesService.findById(id);
  }

  @Query(() => [Property])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('property:read')
  myOwnedProperties(@CurrentUser() token: KeycloakToken): Promise<Property[]> {
    return this.propertiesService.findForOwner(token.sub);
  }
}
