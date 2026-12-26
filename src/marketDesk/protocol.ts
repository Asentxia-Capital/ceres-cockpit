import type { OHLCV } from '@luxalgo/vela';

export const INTERVALS = ['1m', '5m', '15m', '1h', '1D'] as const;
export type Interval = typeof INTERVALS[number];
export const VELA_INTERVAL: Record<Interval, string> = {
  '1m': '1', '5m': '5', '15m': '15', '1h': '60', '1D': '1D',
};
export const MARKET_URL = '/v2/preview/market';
export const OWNER_URL = '/v2/owner';
export const OWNER_HISTORY_LIMIT = 300;
export const SESSION_ZONE = 'America/New_York';

export interface Instrument {
  ticker: string;
  name: string;
  kind: 'stock' | 'etf' | 'index';
  venue: string;
  intervals: Interval[];
  defaultInterval: Interval;
}

export interface Catalog {
  mode?: 'owner';
  asOfMs: number;
  defaultTicker: string;
  instruments: Instrument[];
}

export interface Sample {
  ticker: string;
  interval: Interval;
  date: string;
  price: number;
  forming: boolean;
  bars: OHLCV[];
  owner?: OwnerDetails;
}

export function chartInterval(value: string): Interval | undefined {
  if (value === 'D') return '1D';
  return INTERVALS.find(interval => interval === value || VELA_INTERVAL[interval] === value);
}

function invalid(): never {
  throw new Error('Invalid market-desk response');
}

function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) return invalid();
  return value;
}

function epoch(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1_000_000_000_000) return invalid();
  return value;
}

function intervalValue(value: unknown): Interval {
  const interval = INTERVALS.find(item => item === value);
  return interval ?? invalid();
}

function source(data: Record<string, unknown>): void {
  if (data.source !== 'synthetic' || data.session !== 'RTH' || data.adjustment !== 'unadjusted') invalid();
}

export function decodeCatalog(input: unknown, owner = false): Catalog {
  const data = fields(input);
  if (owner) {
    if (data.source !== 'moomoo-desktop' || data.adjustment !== 'unadjusted') return invalid();
  } else {
    source(data);
  }
  if (data.zone !== SESSION_ZONE || !Array.isArray(data.instruments)
      || data.instruments.length < 1 || data.instruments.length > 20) return invalid();
  const instruments = data.instruments.map((raw): Instrument => {
    const item = fields(raw);
    const ticker = text(item.ticker);
    const kind = item.kind;
    if (!/^[A-Z][A-Z0-9.]{0,11}$/.test(ticker)
        || (kind !== 'stock' && kind !== 'etf' && kind !== 'index')
        || !Array.isArray(item.intervals) || item.intervals.length > INTERVALS.length) return invalid();
    const intervals = item.intervals.map(intervalValue);
    const defaultInterval = intervalValue(item.default_interval);
    if (!intervals.includes(defaultInterval) || new Set(intervals).size !== intervals.length) return invalid();
    return { ticker, name: text(item.name), kind, venue: text(item.venue), intervals, defaultInterval };
  });
  const defaultTicker = text(data.default_ticker);
  if (!instruments.some(item => item.ticker === defaultTicker)
      || new Set(instruments.map(item => item.ticker)).size !== instruments.length) return invalid();
  return { asOfMs: epoch(data.as_of_ms), defaultTicker, instruments, ...(owner ? { mode: 'owner' } : {}) };
}

function price(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return invalid();
  return value;
}

export function decodeSeries(input: unknown, ticker: string, interval: Interval, asOfMs: number): Sample {
  const data = fields(input);
  source(data);
  if (data.ticker !== ticker || data.interval !== interval || data.as_of_ms !== asOfMs
      || !Array.isArray(data.bars) || data.bars.length === 0 || data.bars.length > 300) return invalid();

  let previousEnd = 0;
  let date = '';
  let forming = false;
  const rows = data.bars;
  const bars = rows.map((item, index): OHLCV => {
    const row = fields(item);
    const time = epoch(row.start_ms);
    const end = epoch(row.end_ms);
    const tradingDate = text(row.trading_date);
    const open = price(row.open);
    const high = price(row.high);
    const low = price(row.low);
    const close = price(row.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tradingDate) || tradingDate < date
        || time >= end || time < previousEnd || time > asOfMs
        || row.forming !== (end > asOfMs) || (row.forming && index !== rows.length - 1)
        || low > Math.min(open, close) || high < Math.max(open, close)) return invalid();
    previousEnd = end;
    date = tradingDate;
    forming = row.forming;
    return { time, open, high, low, close };
  });
  return { ticker, interval, date, forming, price: bars.at(-1)!.close, bars };
}

export async function marketJson(path: string, signal: AbortSignal, fetcher = fetch, timeout = 3000): Promise<unknown> {
  const result = await fetcher(path, {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
  });
  if (result.status === 403) throw new MarketAccessError();
  if (!result.ok) throw new Error('Market desk unavailable');
  return result.json();
}

export class MarketAccessError extends Error {}

export type OwnerState = 'closed' | 'live' | 'awaiting' | 'delayed' | 'unavailable';

export interface OwnerDetails {
  state: OwnerState;
  session: string;
  asOfMs: number;
  quoteMs: number | null;
  previousClose: number | null;
  priceBasis: 'quote' | 'bar';
}

export function decodeOwnerSeries(input: unknown, ticker: string, interval: Interval): Sample {
  const data = fields(input);
  const asOfMs = epoch(data.as_of_ms);
  const state = data.state;
  if (data.source !== 'moomoo-desktop' || data.adjustment !== 'unadjusted'
      || data.ticker !== ticker || data.interval !== interval
      || (state !== 'closed' && state !== 'live' && state !== 'awaiting' && state !== 'delayed' && state !== 'unavailable')
      || (data.session !== 'regular' && data.session !== 'pre-market' && data.session !== 'after-hours')
      || (data.price_basis !== 'quote' && data.price_basis !== 'bar')
      || !Array.isArray(data.bars) || data.bars.length < 1 || data.bars.length > OWNER_HISTORY_LIMIT) return invalid();

  let previous = 0;
  let date = '';
  const bars = data.bars.map((item): OHLCV => {
    const row = fields(item);
    const time = epoch(row.time_ms);
    const day = text(row.trading_date);
    const open = price(row.open);
    const high = price(row.high);
    const low = price(row.low);
    const close = price(row.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < date || time <= previous || time > asOfMs
        || low > Math.min(open, close) || high < Math.max(open, close)) return invalid();
    previous = time;
    date = day;
    return { time, open, high, low, close };
  });
  const quoteMs = data.quote_ms === null ? null : epoch(data.quote_ms);
  if (quoteMs !== null && quoteMs > asOfMs) return invalid();
  const previousClose = data.previous_close === null ? null : price(data.previous_close);
  return { ticker, interval, date, price: price(data.price), forming: false, bars,
    owner: { state, session: data.session, asOfMs, quoteMs, previousClose, priceBasis: data.price_basis },
  };
}

export async function signInOwner(signal: AbortSignal) {
  const response = await fetch(OWNER_URL + '/session', {
    method: 'POST', headers: { 'X-CERES-Owner': '1' },
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  });
  if (!response.ok) throw new MarketAccessError();
}
