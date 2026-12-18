import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext } from '@nestjs/graphql';
import { entitlementsForToken, KeycloakToken } from '../entitlements';
import { ENTITLEMENTS_KEY } from '../decorators/require-entitlement.decorator';

@Injectable()
export class EntitlementsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(ENTITLEMENTS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;

    const req = GqlExecutionContext.create(context).getContext().req;
    const token: KeycloakToken | undefined = req.user;
    if (!token) throw new ForbiddenException();

    const granted = new Set(entitlementsForToken(token));
    const allowed = granted.has('*') || required.every((e) => granted.has(e));
    if (!allowed) throw new ForbiddenException();
    return true;
  }
}
