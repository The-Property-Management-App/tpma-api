import { ForbiddenException, UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { hasOrgAccess, KeycloakToken } from '../auth/entitlements';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';
import { CustomerAccount } from './account.model';
import { AccountsService } from './accounts.service';

@Resolver(() => CustomerAccount)
export class AccountsResolver {
  constructor(private readonly accounts: AccountsService) {}

  @Query(() => [CustomerAccount])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('account:read')
  orgAccounts(
    @CurrentUser() user: KeycloakToken,
    @Args('org') org: string,
  ): Promise<CustomerAccount[]> {
    if (!hasOrgAccess(user, org)) {
      throw new ForbiddenException('Not authorized to view accounts for this organization.');
    }
    return this.accounts.listByOrg(org);
  }

  @Mutation(() => Boolean)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('user:delete')
  deleteCustomerAccount(
    @CurrentUser() user: KeycloakToken,
    @Args('org') org: string,
    @Args('userSub', { type: () => ID }) userSub: string,
  ): Promise<boolean> {
    return this.accounts.deleteCustomer(org, userSub, user);
  }
}
