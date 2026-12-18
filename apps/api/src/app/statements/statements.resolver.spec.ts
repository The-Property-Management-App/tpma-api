import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { StatementsResolver } from './statements.resolver';
import { StatementsService } from './statements.service';

describe('StatementsResolver', () => {
  it("myStatements() returns the caller's statements by token sub", async () => {
    const service = { findForOwner: vi.fn(async () => ['s']) };
    const resolver = new StatementsResolver(service as unknown as StatementsService);
    await expect(resolver.myStatements({ sub: 'owner-1' })).resolves.toEqual(['s']);
    expect(service.findForOwner).toHaveBeenCalledWith('owner-1');
  });

  it('guards myStatements with JWT then statement:read', () => {
    const handler = StatementsResolver.prototype.myStatements;
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([JwtAuthGuard, EntitlementsGuard]);
    expect(Reflect.getMetadata(ENTITLEMENTS_KEY, handler)).toEqual(['statement:read']);
  });
});
