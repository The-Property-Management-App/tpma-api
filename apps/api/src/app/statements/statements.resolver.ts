import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { RequireEntitlement } from '../auth/decorators/require-entitlement.decorator';
import { KeycloakToken } from '../auth/entitlements';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Statement } from './statement.model';
import { StatementsService } from './statements.service';

@Resolver(() => Statement)
export class StatementsResolver {
  constructor(private readonly statements: StatementsService) {}

  @Query(() => [Statement])
  @UseGuards(JwtAuthGuard, EntitlementsGuard)
  @RequireEntitlement('statement:read')
  myStatements(@CurrentUser() token: KeycloakToken): Promise<Statement[]> {
    return this.statements.findForOwner(token.sub);
  }
}
