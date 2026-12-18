import { Injectable } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import { FeatureFlag } from './flags.model';

export const FLAG_CHANGED_EVENT = 'flagChanged';

@Injectable()
export class FlagsService {
  private readonly pubSub = new PubSub();
  private readonly store = new Map<string, FeatureFlag>();

  constructor() {
    const now = new Date().toISOString();
    const seed: FeatureFlag[] = [
      { org: 'havenwood', key: 'payments.pay_rent', enabled: true, updatedAt: now },
      { org: 'havenwood', key: 'maintenance.requests', enabled: true, updatedAt: now },
      { org: 'palmetto-pearl', key: 'payments.pay_stay', enabled: true, updatedAt: now },
      { org: 'palmetto-pearl', key: 'maintenance.requests', enabled: true, updatedAt: now },
      { org: 'palmetto-pearl', key: 'bookings.short_term', enabled: true, updatedAt: now },
    ];
    for (const flag of seed) {
      this.store.set(`${flag.org}:${flag.key}`, flag);
    }
  }

  isEnabled(org: string, key: string): boolean {
    return this.store.get(`${org}:${key}`)?.enabled ?? false;
  }

  listByOrg(org: string): FeatureFlag[] {
    return [...this.store.values()].filter((f) => f.org === org);
  }

  async setFlag(org: string, key: string, enabled: boolean): Promise<FeatureFlag> {
    const updated: FeatureFlag = {
      org,
      key,
      enabled,
      updatedAt: new Date().toISOString(),
    };
    this.store.set(`${org}:${key}`, updated);
    await this.pubSub.publish(FLAG_CHANGED_EVENT, { flagChanged: updated });
    return updated;
  }

  asyncIterableIterator() {
    return this.pubSub.asyncIterableIterator(FLAG_CHANGED_EVENT);
  }
}
