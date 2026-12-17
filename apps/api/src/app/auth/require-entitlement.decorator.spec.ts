import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ENTITLEMENTS_KEY, RequireEntitlement } from './require-entitlement.decorator';

describe('RequireEntitlement', () => {
  const reflector = new Reflector();

  it('uses the "entitlements" metadata key the guard reads', () => {
    expect(ENTITLEMENTS_KEY).toBe('entitlements');
  });

  it('stores the listed entitlements on a method', () => {
    class Target {
      @RequireEntitlement('lease:read', 'statement:read')
      handler() {
        return undefined;
      }
    }
    expect(reflector.get(ENTITLEMENTS_KEY, Target.prototype.handler)).toEqual(['lease:read', 'statement:read']);
  });

  it('stores the listed entitlements on a class', () => {
    @RequireEntitlement('reports:read')
    class Target {}
    expect(reflector.get(ENTITLEMENTS_KEY, Target)).toEqual(['reports:read']);
  });

  it('stores an empty list when called with no entitlements', () => {
    class Target {
      @RequireEntitlement()
      handler() {
        return undefined;
      }
    }
    expect(reflector.get(ENTITLEMENTS_KEY, Target.prototype.handler)).toEqual([]);
  });
});
