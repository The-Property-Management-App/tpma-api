import { Query, Resolver } from '@nestjs/graphql';
import { Organization } from './organization.model';
import { OrganizationsService } from './organizations.service';

@Resolver(() => Organization)
export class OrganizationsResolver {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Query(() => [Organization])
  organizations(): Promise<Organization[]> {
    return this.organizationsService.findAll();
  }
}
