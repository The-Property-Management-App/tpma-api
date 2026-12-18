import { FLAG_CHANGED_EVENT, FlagsService } from './flags.service';

const SEED_KEYS = {
  havenwood: ['payments.pay_rent', 'maintenance.requests'],
  'palmetto-pearl': ['payments.pay_stay', 'maintenance.requests', 'bookings.short_term'],
};

describe('FlagsService', () => {
  let service: FlagsService;

  beforeEach(() => {
    service = new FlagsService();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses "flagChanged" as the pub/sub event name', () => {
    expect(FLAG_CHANGED_EVENT).toBe('flagChanged');
  });

  describe('seed data', () => {
    it.each(Object.entries(SEED_KEYS))('seeds %s with its enabled flags', (org, keys) => {
      const flags = service.listByOrg(org);
      expect(flags.map((f) => f.key)).toEqual(keys);
      expect(flags.every((f) => f.org === org && f.enabled)).toBe(true);
    });

    it('stamps every seeded flag with the construction time', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-04T05:06:07.000Z'));
      const flags = [
        ...new FlagsService().listByOrg('havenwood'),
        ...new FlagsService().listByOrg('palmetto-pearl'),
      ];
      expect(flags.map((f) => f.updatedAt)).toEqual(
        Array(5).fill('2026-03-04T05:06:07.000Z'),
      );
    });

    it('does not share state between instances', async () => {
      await service.setFlag('havenwood', 'payments.pay_rent', false);
      const other = new FlagsService();
      expect(other.listByOrg('havenwood').find((f) => f.key === 'payments.pay_rent')?.enabled).toBe(
        true,
      );
    });
  });

  describe('listByOrg', () => {
    it('returns [] for an unknown org', () => {
      expect(service.listByOrg('nope')).toEqual([]);
    });

    it('matches the org exactly (case-sensitive, no prefix match)', () => {
      expect(service.listByOrg('Havenwood')).toEqual([]);
      expect(service.listByOrg('haven')).toEqual([]);
      expect(service.listByOrg('')).toEqual([]);
    });

    it('returns a new array on every call', () => {
      expect(service.listByOrg('havenwood')).not.toBe(service.listByOrg('havenwood'));
    });
  });

  describe('isEnabled', () => {
    it.each(Object.entries(SEED_KEYS).flatMap(([org, keys]) => keys.map((k) => [org, k])))(
      'is true for seeded %s:%s',
      (org, key) => {
        expect(service.isEnabled(org, key)).toBe(true);
      },
    );

    it('only seeds bookings.short_term for palmetto-pearl', () => {
      expect(service.isEnabled('palmetto-pearl', 'bookings.short_term')).toBe(true);
      expect(service.isEnabled('havenwood', 'bookings.short_term')).toBe(false);
    });

    it('defaults to false for an unknown key or org', () => {
      expect(service.isEnabled('havenwood', 'nope')).toBe(false);
      expect(service.isEnabled('nope', 'payments.pay_rent')).toBe(false);
    });

    it('matches org and key exactly', () => {
      expect(service.isEnabled('Havenwood', 'payments.pay_rent')).toBe(false);
      expect(service.isEnabled('havenwood', 'payments')).toBe(false);
    });

    it('reflects setFlag changes', async () => {
      await service.setFlag('palmetto-pearl', 'bookings.short_term', false);
      expect(service.isEnabled('palmetto-pearl', 'bookings.short_term')).toBe(false);

      await service.setFlag('havenwood', 'bookings.short_term', true);
      expect(service.isEnabled('havenwood', 'bookings.short_term')).toBe(true);
    });
  });

  describe('setFlag', () => {
    it('returns the updated flag stamped with the current time', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));

      await expect(service.setFlag('havenwood', 'payments.pay_rent', false)).resolves.toEqual({
        org: 'havenwood',
        key: 'payments.pay_rent',
        enabled: false,
        updatedAt: '2026-12-12T12:00:00.000Z',
      });
    });

    it('overwrites an existing flag in place, keeping list order and size', async () => {
      await service.setFlag('havenwood', 'payments.pay_rent', false);

      const flags = service.listByOrg('havenwood');
      expect(flags.map((f) => f.key)).toEqual(SEED_KEYS.havenwood);
      expect(flags[0].enabled).toBe(false);
    });

    it('adds a new flag after the existing ones', async () => {
      const added = await service.setFlag('havenwood', 'beta.dashboard', true);
      expect(service.listByOrg('havenwood')).toEqual([
        ...service.listByOrg('havenwood').slice(0, 2),
        added,
      ]);
      expect(service.listByOrg('havenwood')).toHaveLength(3);
    });

    it('creates flags for an org that had none', async () => {
      const added = await service.setFlag('newco', 'x', true);
      expect(service.listByOrg('newco')).toEqual([added]);
    });

    it('scopes the same key per org', async () => {
      await service.setFlag('havenwood', 'maintenance.requests', false);

      const haven = service.listByOrg('havenwood').find((f) => f.key === 'maintenance.requests');
      const palm = service.listByOrg('palmetto-pearl').find((f) => f.key === 'maintenance.requests');
      expect(haven?.enabled).toBe(false);
      expect(palm?.enabled).toBe(true);
    });

    it('can re-enable a flag after disabling it', async () => {
      await service.setFlag('havenwood', 'payments.pay_rent', false);
      await service.setFlag('havenwood', 'payments.pay_rent', true);
      expect(service.listByOrg('havenwood')[0].enabled).toBe(true);
    });

    it('stores a fresh object rather than mutating the previous one', async () => {
      const before = service.listByOrg('havenwood')[0];
      await service.setFlag('havenwood', before.key, false);
      expect(before.enabled).toBe(true);
      expect(service.listByOrg('havenwood')[0]).not.toBe(before);
    });

    // Keys are stored as `${org}:${key}`, so a colon in the org or key can make
    // two different (org, key) pairs share a slot. Kept as a record of current behavior.
    it('collides when org/key contain the ":" separator', async () => {
      await service.setFlag('a:b', 'c', true);
      await service.setFlag('a', 'b:c', false);

      expect(service.listByOrg('a:b')).toEqual([]);
      expect(service.listByOrg('a')).toMatchObject([{ org: 'a', key: 'b:c', enabled: false }]);
    });
  });

  describe('asyncIterableIterator / publishing', () => {
    it('publishes { flagChanged } to subscribers when a flag is set', async () => {
      const it = service.asyncIterableIterator();
      const nextEvent = it.next();

      const updated = await service.setFlag('havenwood', 'payments.pay_rent', false);

      await expect(nextEvent).resolves.toEqual({
        done: false,
        value: { flagChanged: updated },
      });
      await it.return?.();
    });

    it('delivers events in order', async () => {
      const it = service.asyncIterableIterator();

      const first = it.next();
      const a = await service.setFlag('havenwood', 'a', true);
      expect((await first).value).toEqual({ flagChanged: a });

      const second = it.next();
      const b = await service.setFlag('palmetto-pearl', 'b', false);
      expect((await second).value).toEqual({ flagChanged: b });

      await it.return?.();
    });

    it('fans out to every active subscriber', async () => {
      const it1 = service.asyncIterableIterator();
      const it2 = service.asyncIterableIterator();
      const p1 = it1.next();
      const p2 = it2.next();

      const updated = await service.setFlag('havenwood', 'x', true);

      expect((await p1).value).toEqual({ flagChanged: updated });
      expect((await p2).value).toEqual({ flagChanged: updated });
      await it1.return?.();
      await it2.return?.();
    });

    it('does not publish across service instances', async () => {
      const other = new FlagsService();
      const it = other.asyncIterableIterator();
      const next = it.next();
      let settled = false;
      void next.then(() => (settled = true));

      await service.setFlag('havenwood', 'x', true);
      await new Promise((r) => setTimeout(r, 10));

      expect(settled).toBe(false);
      await it.return?.();
    });

    it('setFlag resolves even with no subscribers', async () => {
      await expect(service.setFlag('havenwood', 'x', true)).resolves.toMatchObject({ key: 'x' });
    });
  });
});
