import { HealthResolver } from './health.resolver';

describe('HealthResolver', () => {
  it('returns "ok"', () => {
    expect(new HealthResolver().health()).toBe('ok');
  });
});
