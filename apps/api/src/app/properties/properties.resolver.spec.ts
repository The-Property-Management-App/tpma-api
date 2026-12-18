import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { EntitlementsGuard } from '../auth/guards/entitlements.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ENTITLEMENTS_KEY } from '../auth/decorators/require-entitlement.decorator';
import { PropertiesResolver } from './properties.resolver';
import { PropertiesService } from './properties.service';

describe('PropertiesResolver', () => {
  const service = { findByOrg: vi.fn(), findById: vi.fn(), findForOwner: vi.fn() };
  const resolver = new PropertiesResolver(service as unknown as PropertiesService);
  const meta = (key: string, method: keyof PropertiesResolver) =>
    Reflect.getMetadata(key, PropertiesResolver.prototype[method]);

  beforeEach(() => vi.clearAllMocks());

  it('properties() delegates to findByOrg', async () => {
    service.findByOrg.mockResolvedValue(['p']);
    await expect(resolver.properties('havenwood')).resolves.toEqual(['p']);
    expect(service.findByOrg).toHaveBeenCalledWith('havenwood');
  });

  it('property() delegates to findById', async () => {
    service.findById.mockResolvedValue(null);
    await expect(resolver.property('hw-1')).resolves.toBeNull();
    expect(service.findById).toHaveBeenCalledWith('hw-1');
  });

  it("myOwnedProperties() looks up the caller's own properties", async () => {
    service.findForOwner.mockResolvedValue([]);
    await resolver.myOwnedProperties({ sub: 'owner-1' });
    expect(service.findForOwner).toHaveBeenCalledWith('owner-1');
  });

  it('leaves the public catalog queries unguarded', () => {
    expect(meta(GUARDS_METADATA, 'properties')).toBeUndefined();
    expect(meta(GUARDS_METADATA, 'property')).toBeUndefined();
  });

  it('guards myOwnedProperties with JWT then property:read', () => {
    expect(meta(GUARDS_METADATA, 'myOwnedProperties')).toEqual([JwtAuthGuard, EntitlementsGuard]);
    expect(meta(ENTITLEMENTS_KEY, 'myOwnedProperties')).toEqual(['property:read']);
  });
});
