import { Args, ID, Query, Resolver } from '@nestjs/graphql';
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
}
