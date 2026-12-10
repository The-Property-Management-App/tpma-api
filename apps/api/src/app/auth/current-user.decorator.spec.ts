import 'reflect-metadata';
import { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { GqlExecutionContext } from '@nestjs/graphql';
import { CurrentUser } from './current-user.decorator';

type Factory = (data: unknown, ctx: ExecutionContext) => unknown;

// Apply the param decorator to a throwaway class and pull the factory Nest registered.
function getFactory(): Factory {
  class Target {
    handler(_user: unknown) {
      return _user;
    }
  }
  CurrentUser()(Target.prototype, 'handler', 0);
  const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, Target, 'handler');
  return args[Object.keys(args)[0]].factory;
}

function gqlContext(req: unknown): ExecutionContext {
  // GraphQL resolvers receive (root, args, context, info); context is index 2.
  return {
    getType: () => 'graphql',
    getArgs: () => [{}, {}, { req }, {}],
    getArgByIndex: (i: number) => [{}, {}, { req }, {}][i],
    getClass: () => Object,
    getHandler: () => () => undefined,
    switchToHttp: () => ({}) as never,
    switchToRpc: () => ({}) as never,
    switchToWs: () => ({}) as never,
  } as unknown as ExecutionContext;
}

describe('CurrentUser', () => {
  const factory = getFactory();

  afterEach(() => vi.restoreAllMocks());

  it('returns req.user from the GraphQL context', () => {
    const user = { sub: 'abc' };
    expect(factory(undefined, gqlContext({ user }))).toBe(user);
  });

  it('returns undefined when no user was attached', () => {
    expect(factory(undefined, gqlContext({}))).toBeUndefined();
  });

  it('reads the context through GqlExecutionContext', () => {
    const user = { sub: 'xyz' };
    const spy = vi
      .spyOn(GqlExecutionContext, 'create')
      .mockReturnValue({ getContext: () => ({ req: { user } }) } as unknown as GqlExecutionContext);
    const ctx = gqlContext({});
    expect(factory(undefined, ctx)).toBe(user);
    expect(spy).toHaveBeenCalledWith(ctx);
  });
});
