import {
  DataUnavailableError,
  type BarRange,
  type DataProvider,
  type OHLCV,
  type SymbolDescriptor,
  type SymbolInfo,
} from '@luxalgo/vela';
import { FEED_STACK } from './feedStack';
import { tape, type SessionName } from './market';
import { SYMBOLS, normalizeTf } from './symbols';
import { ET, etDateKey, zonedParts, zonedToUtc } from './time';

export { FEED_STACK };

function sessionOf(raw: string | undefined): SessionName {
  return raw === 'extended' || raw === 'all' ? 'extended' : 'regular';
}

/**
 * Mock US equities + SPX provider.
 * Registered with `chart.data.registerProvider`, which attaches it to the
 * chart's default MultiProviderFeed / CachingDataFeed stack.
 *
 * Demo preview only. Live Bridge mode never imports this file. Live candles come
 * from ceres_bridge SPX prints in chart/bridgeBars.ts. Keep the DataProvider
 * shape. Do not add credentials or order routes here.
 */
export const ceresProvider: DataProvider = {
  info() {
    return {
      name: 'ceres',
      displayName: 'CERES Mock Tape',
      requiresApiKey: false,
      supportedTimeframes: ['1', '5', '15', '60', '1D'],
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
    };
  },

  async listSymbols(): Promise<SymbolDescriptor[]> {
    return SYMBOLS.map((s) => ({
      ticker: s.ticker,
      description: s.name,
      type: s.type,
      prefix: s.prefix,
    }));
  },

  async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    const spec = tape.spec(ticker);
    if (!spec) return undefined;
    return {
      ticker: spec.ticker,
      description: spec.name,
      type: spec.type,
      currency: 'USD',
      timezone: 'America/New_York',
      session: '0930-1600',
      session_extended: '0400-2000',
      mintick: spec.mintick,
      volume: true,
      ohlc: true,
      timeframes: { finest: '1', default: '5', list: ['1', '5', '15', '60', '1D'] },
    };
  },

  async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    if (!tape.spec(ticker)) return [];
    if (!normalizeTf(timeframe)) {
      throw new DataUnavailableError({
        reason: 'timeframe',
        symbol: ticker,
        timeframe,
        finest: '1',
        default: '5',
      });
    }
    return tape.query(ticker, timeframe, sessionOf(range.session), range);
  },

  subscribe(ticker, timeframe, onBar, opts) {
    if (!normalizeTf(timeframe) || !tape.spec(ticker)) return () => {};
    return tape.watch(ticker, timeframe, sessionOf(opts?.session), onBar);
  },

  async getCalendar(_ticker, range) {
    const session = sessionOf(range.session);
    const windows: Array<readonly [number, number]> = [];
    let cursor = range.from;
    const end = range.to;
    let guard = 0;
    while (cursor < end && guard < 400) {
      guard += 1;
      const p = zonedParts(cursor, ET);
      const day = zonedToUtc(p.year, p.month, p.day, 12, 0, ET);
      if (p.weekday !== 'Sat' && p.weekday !== 'Sun') {
        const start = zonedToUtc(p.year, p.month, p.day, session === 'regular' ? 9 : 4, session === 'regular' ? 30 : 0, ET);
        const stop = zonedToUtc(p.year, p.month, p.day, session === 'regular' ? 16 : 20, 0, ET);
        const lo = Math.max(start, range.from);
        const hi = Math.min(stop, range.to);
        if (hi > lo) windows.push([lo, hi]);
      }
      cursor = day + 20 * 3_600_000;
      if (etDateKey(cursor) === etDateKey(day) ) cursor += 86_400_000;
    }
    return windows;
  },

  configure() {
    // Stage 2 ignores runtime config. API keys are never read or stored.
  },
};
