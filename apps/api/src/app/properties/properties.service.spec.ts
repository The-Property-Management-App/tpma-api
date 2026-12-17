import { ConfigService } from '@nestjs/config';
import { Property as PropertyRow } from '@tpma-api/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { PropertiesService } from './properties.service';

function propertyRow(overrides: Partial<PropertyRow> = {}): PropertyRow {
  return {
    id: 'hw-1',
    org: 'havenwood',
    name: '412 Oakridge Trail',
    location: 'Woodstock, GA',
    type: 'Single-Family',
    rateCents: 245000,
    ratePeriod: 'MONTH',
    beds: 4,
    baths: 2.5,
    sqft: 2200,
    available: true,
    imagePath: 'havenwood/hw-1.webp',
    summary: 'Fenced yard.',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ownerSub: 'owner-1',
    managementFeeBps: 1000,
    cleaningFeeCents: null,
    ...overrides,
  } as PropertyRow;
}

describe('PropertiesService', () => {
  let prisma: { property: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> } };

  const config = (imageBase = 'http://images.test/') =>
    ({ getOrThrow: vi.fn(() => imageBase) }) as unknown as ConfigService;

  const service = (imageBase?: string) =>
    new PropertiesService(prisma as unknown as PrismaService, config(imageBase));

  beforeEach(() => {
    prisma = { property: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) } };
  });

  it('requires IMAGE_BASE_URL', () => {
    const cfg = config();
    new PropertiesService(prisma as unknown as PrismaService, cfg);
    expect(cfg.getOrThrow).toHaveBeenCalledWith('IMAGE_BASE_URL');
  });

  describe('toProperty', () => {
    it('maps every column and builds the image URL without a double slash', () => {
      expect(service('http://images.test///').toProperty(propertyRow())).toEqual({
        id: 'hw-1',
        org: 'havenwood',
        name: '412 Oakridge Trail',
        location: 'Woodstock, GA',
        type: 'Single-Family',
        rateLabel: '$2,450 / mo',
        beds: 4,
        baths: 2.5,
        sqft: 2200,
        available: true,
        imageUrl: 'http://images.test/havenwood/hw-1.webp',
        summary: 'Fenced yard.',
        ratePeriod: 'MONTH',
        rateCents: 245000,
        cleaningFeeCents: null,
      });
    });

    it('labels nightly rates per night and keeps the cleaning fee', () => {
      const p = service().toProperty(propertyRow({ ratePeriod: 'NIGHT', rateCents: 32500, cleaningFeeCents: 15000 }));
      expect(p.rateLabel).toBe('$325 / night');
      expect(p.cleaningFeeCents).toBe(15000);
    });

    it('does not expose owner or fee internals', () => {
      const p = service().toProperty(propertyRow()) as unknown as Record<string, unknown>;
      expect(p).not.toHaveProperty('ownerSub');
      expect(p).not.toHaveProperty('managementFeeBps');
      expect(p).not.toHaveProperty('imagePath');
    });

    // GAP: rates with cents render with one decimal ("$325.5 / night") because the
    // label uses toLocaleString without fraction digits. Flip to `it` once fixed.
    it.fails('formats rates with cents to two decimals', () => {
      const p = service().toProperty(propertyRow({ ratePeriod: 'NIGHT', rateCents: 32550 }));
      expect(p.rateLabel).toBe('$325.50 / night');
    });
  });

  describe('queries', () => {
    it('findByOrg filters by org, orders by id and maps rows', async () => {
      prisma.property.findMany.mockResolvedValue([propertyRow()]);
      const result = await service().findByOrg('havenwood');
      expect(prisma.property.findMany).toHaveBeenCalledWith({ where: { org: 'havenwood' }, orderBy: { id: 'asc' } });
      expect(result.map((p) => p.id)).toEqual(['hw-1']);
    });

    it('findById returns the mapped property', async () => {
      prisma.property.findUnique.mockResolvedValue(propertyRow());
      const result = await service().findById('hw-1');
      expect(prisma.property.findUnique).toHaveBeenCalledWith({ where: { id: 'hw-1' } });
      expect(result?.imageUrl).toBe('http://images.test/havenwood/hw-1.webp');
    });

    it('findById returns null when the property does not exist', async () => {
      await expect(service().findById('nope')).resolves.toBeNull();
    });

    it('findForOwner filters by owner sub', async () => {
      prisma.property.findMany.mockResolvedValue([propertyRow(), propertyRow({ id: 'hw-2' })]);
      const result = await service().findForOwner('owner-1');
      expect(prisma.property.findMany).toHaveBeenCalledWith({ where: { ownerSub: 'owner-1' }, orderBy: { id: 'asc' } });
      expect(result.map((p) => p.id)).toEqual(['hw-1', 'hw-2']);
    });
  });
});
