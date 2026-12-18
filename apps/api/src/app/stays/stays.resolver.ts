import { ForbiddenException, UseGuards } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';
import { KeycloakToken, rolesForToken } from '../auth/entitlements';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { BookedRange, BookStayInput, Stay } from './stay.model';
import { StaysService } from './stays.service';

const STAFF_ROLES = new Set(['EMPLOYEE', 'MANAGER', 'ADMIN']);

@Resolver(() => Stay)
export class StaysResolver {
  constructor(private readonly stays: StaysService) {}

  @Query(() => [Stay]) @UseGuards(JwtAuthGuard, EntitlementsGuard) @RequireEntitlement('reservation:read') myStays(@CurrentUser() token: KeycloakToken): Promise<Stay[]> {
    return this.stays.findForGuest(token.sub);
  }

  @Query(() => [BookedRange]) bookedDates(@Args('propertyId', {type: () => ID}) propertyId: string): Promise<BookedRange[]> {
    return this.stays.findBookedRanges(propertyId);
  }

  @Mutation(() => Stay)
  @UseGuards(JwtAuthGuard) bookStay(@CurrentUser() token: KeycloakToken, @Args('input') input: BookStayInput,): Promise<Stay> {
    const roles = rolesForToken(token);
    if (roles.some((r) => STAFF_ROLES.has(r))) {
      throw new ForbiddenException('Staff accounts cannot create guest bookings.');
    }
    return this.stays.bookStay(token.sub, input, roles, token.orgs ?? []);
  }
}
