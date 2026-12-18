import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { LeasesResolver } from './leases.resolver';
import { LeasesService } from './leases.service';

describe('LeasesResolver', () => {
  it("myLeases() returns the caller's leases by token sub", async () => {
    const service = { findForResident: vi.fn(async () => ['lease']) };
    const resolver = new LeasesResolver(service as unknown as LeasesService);
    await expect(resolver.myLeases({ sub: 'res-1' })).resolves.toEqual(['lease']);
    expect(service.findForResident).toHaveBeenCalledWith('res-1');
  });

  it('guards myLeases with JWT then lease:read', () => {
    const handler = LeasesResolver.prototype.myLeases;
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([JwtAuthGuard, EntitlementsGuard]);
    expect(Reflect.getMetadata(ENTITLEMENTS_KEY, handler)).toEqual(['lease:read']);
  });
});
