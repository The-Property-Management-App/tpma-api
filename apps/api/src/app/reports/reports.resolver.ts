import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { EntitlementsGuard } from '../auth/entitlements.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequireEntitlement } from '../auth/require-entitlement.decorator';

@Resolver()
export class ReportsResolver {
  @Query(() => String)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('reports:read')
  reportsSummary(): string {
    return 'Reports summary (authorized)';
  }
}
