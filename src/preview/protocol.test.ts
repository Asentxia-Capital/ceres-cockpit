import { describe, expect, it } from 'vitest';
import { decodePreview } from './protocol';

const start = 1_797_861_600_000;
const quote = start + 900_100;
const candle = (start_ms: number) => ({ start_ms, open: 5000, high: 5002, low: 4999, close: 5001 });
const data = {
  status: 'ready', source: 'synthetic', session: 'RTH', sequence: 1, price: 5001,
  quote_ms: quote, received_ms: quote + 100, expires_ms: quote + 15_000,
  candles: [candle(start), candle(start + 300_000), candle(start + 600_000)],
  forming: candle(start + 900_000),
};

describe('standalone SPX preview payload', () => {
  it('loads provider candles and preserves their separate source', () => {
    const view = decodePreview(data, quote + 250);
    expect(view.source).toBe('synthetic');
    expect(view.bars.map((item) => item.time)).toEqual([
      start, start + 300_000, start + 600_000, start + 900_000,
    ]);
    expect(view.bars[0]).not.toHaveProperty('volume');
  });

  it.each([
    { expires_ms: quote + 200 }, { expires_ms: quote + 60_000 },
    { received_ms: quote - 1 }, { price: '5001' }, { price: Infinity },
    { candles: [candle(start), candle(start)] },
    { candles: [candle(start + 300_000), candle(start)] },
    { forming: candle(start + 600_000) },
    { candles: [{ ...candle(start), high: 4999 }] },
  ])('refuses stale or malformed payload %j', (patch) => {
    expect(() => decodePreview({ ...data, ...patch }, quote + 250)).toThrow();
  });
});
