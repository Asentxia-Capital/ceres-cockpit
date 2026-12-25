import type { OHLCV } from '@luxalgo/vela';

const BAR_MS = 300_000;
export const MAX_PREVIEW_AGE_MS = 15_000;

export interface PreviewView {
  source: 'moomoo' | 'synthetic';
  sequence: number;
  price: number;
  quoteMs: number;
  receivedMs: number;
  expiresMs: number;
  bars: OHLCV[];
}

export type PreviewStatus = 'warming' | 'ready' | 'unavailable' | 'auth-required';

function fields(input: unknown): Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid SPX preview response');
  }
  return input as Record<string, unknown>;
}

function positive(input: unknown): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input <= 0) {
    throw new Error('Invalid SPX preview number');
  }
  return input;
}

function integer(input: unknown): number {
  const value = positive(input);
  if (!Number.isSafeInteger(value)) throw new Error('Invalid SPX preview timestamp');
  return value;
}

function bar(row: unknown): OHLCV {
  const value = fields(row);
  const time = integer(value.start_ms);
  const open = positive(value.open);
  const close = positive(value.close);
  const high = positive(value.high);
  const low = positive(value.low);
  if (time % BAR_MS !== 0 || low > Math.min(open, close) || high < Math.max(open, close)) {
    throw new Error('Invalid SPX preview candle');
  }
  return { time, open, high, low, close };
}

export function decodePreview(input: unknown, now: number): PreviewView {
  const data = fields(input);
  if (data.status !== 'ready' || data.session !== 'RTH' ||
      (data.source !== 'moomoo' && data.source !== 'synthetic') ||
      !Array.isArray(data.candles) || data.candles.length > 78) {
    throw new Error('Invalid SPX preview response');
  }

  const sequence = integer(data.sequence);
  const quoteMs = integer(data.quote_ms);
  const receivedMs = integer(data.received_ms);
  const expiresMs = integer(data.expires_ms);
  if (quoteMs > receivedMs || receivedMs > now || expiresMs <= now ||
      expiresMs - quoteMs > MAX_PREVIEW_AGE_MS) {
    throw new Error('SPX preview expired');
  }

  const bars = data.candles.map(bar);
  if (bars.some((item, index) =>
    item.time + BAR_MS > receivedMs ||
    (index > 0 && item.time <= bars[index - 1]!.time),
  )) {
    throw new Error('Invalid SPX preview history');
  }
  if (data.forming !== null) {
    const forming = bar(data.forming);
    const previous = bars.at(-1);
    if ((previous && forming.time <= previous.time) || forming.time > receivedMs) {
      throw new Error('Invalid SPX preview forming candle');
    }
    bars.push(forming);
  }
  return { source: data.source, sequence, price: positive(data.price), quoteMs, receivedMs, expiresMs, bars };
}
