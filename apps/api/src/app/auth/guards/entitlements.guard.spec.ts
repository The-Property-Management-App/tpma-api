import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GqlExecutionContext } from '@nestjs/graphql';
import { KeycloakToken } from '../entitlements';
import { EntitlementsGuard } from './entitlements.guard';
import { RequireEntitlement } from '../decorators/require-entitlement.decorator';

type Target = (...args: unknown[]) => unknown;

function makeContext(opts: { handler?: string[]; cls?: string[] } = {}): ExecutionContext {
  const handler: Target = () => undefined;
  class Resolver {}
  if (opts.handler) RequireEntitlement(...opts.handler)(handler);
  if (opts.cls) RequireEntitlement(...opts.cls)(Resolver);
  return {
    getHandler: () => handler,
    getClass: () => Resolver,
  } as unknown as ExecutionContext;
}

function withUser(user?: KeycloakToken) {
  return vi.spyOn(GqlExecutionContext, 'create').mockReturnValue({
    getContext: () => ({ req: { user } }),
  } as unknown as GqlExecutionContext);
}

const token = (...roles: string[]): KeycloakToken => ({ sub: 'u1', realm_access: { roles } });

describe('EntitlementsGuard', () => {
  const guard = new EntitlementsGuard(new Reflector());

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when no entitlement is required', () => {
    it('allows without reading the request', () => {
      const create = withUser(undefined);
      expect(guard.canActivate(makeContext())).toBe(true);
      expect(create).not.toHaveBeenCalled();
    });

    it('allows when the metadata is an empty list', () => {
      const create = withUser(undefined);
      expect(guard.canActivate(makeContext({ handler: [] }))).toBe(true);
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('when entitlements are required', () => {
    it('forbids an unauthenticated request', () => {
      withUser(undefined);
      expect(() => guard.canActivate(makeContext({ handler: ['catalog:read'] }))).toThrow(
        ForbiddenException,
      );
    });

    it('allows a user holding the required entitlement', () => {
      withUser(token('GUEST'));
      expect(guard.canActivate(makeContext({ handler: ['reservation:read'] }))).toBe(true);
    });

    it('forbids a user missing the required entitlement', () => {
      withUser(token('GUEST'));
      expect(() => guard.canActivate(makeContext({ handler: ['lease:read'] }))).toThrow(
        ForbiddenException,
      );
    });

    it('forbids a user with no known roles', () => {
      withUser(token('offline_access'));
      expect(() => guard.canActivate(makeContext({ handler: ['catalog:read'] }))).toThrow(
        ForbiddenException,
      );
    });

    it('requires every listed entitlement', () => {
      withUser(token('RESIDENT'));
      const ctx = makeContext({ handler: ['lease:read', 'statement:read'] });
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('allows when entitlements are spread across multiple roles', () => {
      withUser(token('RESIDENT', 'OWNER'));
      const ctx = makeContext({ handler: ['lease:read', 'statement:read'] });
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows ADMIN for any entitlement via the wildcard', () => {
      withUser(token('ADMIN'));
      const ctx = makeContext({ handler: ['reports:read', 'anything:else'] });
      expect(guard.canActivate(ctx)).toBe(true);
    });
  });

  describe('metadata resolution', () => {
    it('uses class-level metadata when the handler has none', () => {
      withUser(token('GUEST'));
      expect(() => guard.canActivate(makeContext({ cls: ['property:read'] }))).toThrow(
        ForbiddenException,
      );
    });

    it('lets handler metadata override class metadata', () => {
      withUser(token('GUEST'));
      const ctx = makeContext({ handler: ['reservation:read'], cls: ['property:read'] });
      expect(guard.canActivate(ctx)).toBe(true);
    });
  });
});
