import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';

@Resolver()
export class ReportsResolver {
  @Query(() => String)
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('reports:read')
  reportsSummary(): string {
    return 'Reports summary (authorized)';
  }
}
