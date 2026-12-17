import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PrismaService } from '../prisma/prisma.service';
import { OrganizationsResolver } from './organizations.resolver';
import { OrganizationsService } from './organizations.service';

describe('OrganizationsService', () => {
  it('selects only id and name, ordered by name', async () => {
    const rows = [{ id: 'havenwood', name: 'Havenwood' }];
    const prisma = { organization: { findMany: vi.fn(async () => rows) } };
    const service = new OrganizationsService(prisma as unknown as PrismaService);

    await expect(service.findAll()).resolves.toBe(rows);
    expect(prisma.organization.findMany).toHaveBeenCalledWith({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  });
});

describe('OrganizationsResolver', () => {
  it('organizations() delegates to findAll', async () => {
    const service = { findAll: vi.fn(async () => ['org']) };
    const resolver = new OrganizationsResolver(service as unknown as OrganizationsService);
    await expect(resolver.organizations()).resolves.toEqual(['org']);
  });

  it('is public (no guards)', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, OrganizationsResolver.prototype.organizations)).toBeUndefined();
  });
});
