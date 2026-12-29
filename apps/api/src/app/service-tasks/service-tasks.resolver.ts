import { ForbiddenException, UseGuards } from '@nestjs/common';
import { Args, Mutation, Query, Resolver, ID } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  KeycloakToken,
  entitlementsForToken,
  hasOrgAccess,
} from '../auth/entitlements';
import {
  CreateServiceTaskInput,
  OrgEmployeeModel,
  ServiceTask,
  UpdateServiceTaskInput,
} from './service-task.model';
import { ServiceTasksService } from './service-tasks.service';

@Resolver(() => ServiceTask)
export class ServiceTasksResolver {
  constructor(private readonly serviceTasks: ServiceTasksService) {}

  @Query(() => [ServiceTask])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('maintenance:manage')
  orgServiceTasks(
    @CurrentUser() token: KeycloakToken,
    @Args('org') org: string,
  ): Promise<ServiceTask[]> {
    if (!hasOrgAccess(token, org)) {
      throw new ForbiddenException('You do not have access to this organization.');
    }
    return this.serviceTasks.findByOrg(org);
  }

  @Query(() => [OrgEmployeeModel])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('maintenance:manage')
  orgEmployees(
    @CurrentUser() token: KeycloakToken,
    @Args('org') org: string,
  ): Promise<OrgEmployeeModel[]> {
    if (!hasOrgAccess(token, org)) {
      throw new ForbiddenException('You do not have access to this organization.');
    }
    return this.serviceTasks.listOrgEmployees(org);
  }

  @Query(() => [ServiceTask])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('maintenance:read')
  myServiceTasks(
    @CurrentUser() token: KeycloakToken,
    @Args('org', { nullable: true }) org?: string,
  ): Promise<ServiceTask[]> {
    if (org && !hasOrgAccess(token, org)) {
      throw new ForbiddenException('You do not have access to this organization.');
    }
    return this.serviceTasks.findForEmployee(token.sub, org);
  }

  @Mutation(() => ServiceTask)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('maintenance:manage')
  createServiceTask(
    @CurrentUser() token: KeycloakToken,
    @Args('input') input: CreateServiceTaskInput,
  ): Promise<ServiceTask> {
    return this.serviceTasks.create(token, input);
  }

  @Mutation(() => ServiceTask)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('maintenance:update')
  updateServiceTask(
    @CurrentUser() token: KeycloakToken,
    @Args('input') input: UpdateServiceTaskInput,
  ): Promise<ServiceTask> {
    const entitlements = entitlementsForToken(token);
    const canManage =
      entitlements.includes('*') || entitlements.includes('maintenance:manage');
    return this.serviceTasks.update(token, input, canManage);
  }

  @Mutation(() => Boolean)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('maintenance:manage')
  deleteServiceTask(
    @CurrentUser() token: KeycloakToken,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<boolean> {
    return this.serviceTasks.delete(token, id);
  }
}
