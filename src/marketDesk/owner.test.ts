import { describe, expect, it } from 'vitest';
import { decodeOwnerSeries } from './protocol';

const time = 1798129200000;
const wire = {
  ticker: 'SPX', interval: '5m', source: 'moomoo-desktop', adjustment: 'unadjusted',
  state: 'closed', session: 'regular', price: 5500, previous_close: 5490,
  as_of_ms: time, quote_ms: time - 300000, price_basis: 'quote',
  bars: [{ time_ms: time - 300000, trading_date: '2026-12-24', open: 5491, high: 5501, low: 5490, close: 5500 }],
};

describe('owner market projection', () => {
  it('renders closed-session history and previous close', () => {
    const sample = decodeOwnerSeries(wire, 'SPX', '5m');
    expect(sample.owner).toMatchObject({ state: 'closed', previousClose: 5490 });
    expect(sample.bars).toHaveLength(1);
  });

  it('rejects foreign sources, mismatched scopes and off-clock values', () => {
    expect(() => decodeOwnerSeries({ ...wire, source: 'synthetic' }, 'SPX', '5m')).toThrow();
    expect(() => decodeOwnerSeries(wire, 'SPY', '5m')).toThrow();
    expect(() => decodeOwnerSeries({ ...wire, quote_ms: time + 1 }, 'SPX', '5m')).toThrow();
  });
});
