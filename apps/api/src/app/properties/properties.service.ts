import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Property as PropertyRow, RatePeriod } from '@tpma-api/prisma';
import { PrismaService } from '../prisma/prisma.service';
import { Property } from './property.model';

const PERIOD_LABEL: Record<RatePeriod, string> = {
  MONTH: 'mo',
  NIGHT: 'night',
};

@Injectable()
export class PropertiesService {
  private readonly imageBase: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    const rawUrl = config.getOrThrow<string>('IMAGE_BASE_URL');
    let end = rawUrl.length;
    while (end > 0 && rawUrl[end - 1] === '/') end--;
    this.imageBase = rawUrl.slice(0, end);
  }

  async findByOrg(org: string): Promise<Property[]> {
    const rows = await this.prisma.property.findMany({
      where: { org },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => this.toProperty(row));
  }

  async findById(id: string): Promise<Property | null> {
    const row = await this.prisma.property.findUnique({ where: { id } });
    return row ? this.toProperty(row) : null;
  }

  async findForOwner(ownerSub: string): Promise<Property[]> {
    const rows = await this.prisma.property.findMany({
      where: { ownerSub },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => this.toProperty(row));
  }

  public toProperty(row: PropertyRow): Property {
    const dollars = (row.rateCents / 100).toLocaleString('en-US');
    return {
      id: row.id,
      org: row.org,
      name: row.name,
      location: row.location,
      type: row.type,
      rateLabel: `$${dollars} / ${PERIOD_LABEL[row.ratePeriod]}`,
      beds: row.beds,
      baths: row.baths,
      sqft: row.sqft,
      available: row.available,
      imageUrl: `${this.imageBase}/${row.imagePath}`,
      summary: row.summary,
      ratePeriod: row.ratePeriod,
      rateCents: row.rateCents,
      cleaningFeeCents: row.cleaningFeeCents,
    };
  }
}
