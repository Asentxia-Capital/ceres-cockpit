import { DataUnavailableError, type BarRange, type DataProvider, type OHLCV } from '@luxalgo/vela';

const TFS = ['1', '5', '15', '60', '1D'] as const;

interface Watcher {
  tf: string;
  onBar: (bar: OHLCV) => void;
}

export type CandleMode = 'none' | 'price-assembled' | 'verified-ohlcv' | 'mixed';

export const ASSEMBLED_CANDLES_NOTE =
  'Candles assembled from incoming bridge SPX prices — not verified historical OHLCV';
export const VERIFIED_OHLCV_NOTE =
  'Verified historical OHLCV (committed storage)';
export const MIXED_CANDLES_NOTE =
  'Verified historical OHLCV (committed storage) · forming candle assembled from bridge SPX prints';
export const WITHHELD_CANDLES_NOTE =
  'No admitted SPX candles';

function barsEqual(a: readonly OHLCV[], b: readonly OHLCV[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (
      !left ||
      !right ||
      left.time !== right.time ||
      left.open !== right.open ||
      left.high !== right.high ||
      left.low !== right.low ||
      left.close !== right.close ||
      (left.volume ?? 0) !== (right.volume ?? 0)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Candles from verified historical OHLCV (committed storage) kept strictly separate
 * from live bridge SPX prints. Live prints never overwrite closed verified bars.
 */
export function createBridgeFeed(): DataProvider & {
  push(price: number, timeMs: number): void;
  seedVerifiedBars(bars: readonly OHLCV[], durationMs?: number): boolean;
  candleMode(): CandleMode;
  reset(): void;
} {
  let verifiedBars: OHLCV[] = [];
  let verifiedDurationMs = 300_000;
  const assembledBars: OHLCV[] = [];
  const watchers = new Set<Watcher>();

  function bucket(timeMs: number, minutesEach: number): number {
    const span = minutesEach * 60_000;
    return Math.floor(timeMs / span) * span;
  }

  function combinedBase(): OHLCV[] {
    if (verifiedBars.length === 0) return assembledBars;
    if (assembledBars.length === 0) return verifiedBars;
    return [...verifiedBars, ...assembledBars];
  }

  function series(tf: string): OHLCV[] {
    const base = combinedBase();
    const span = tf === '1' ? 1 : tf === '5' ? 5 : tf === '15' ? 15 : tf === '60' ? 60 : 1440;
    if (verifiedBars.length > 0 && span * 60_000 < verifiedDurationMs) {
      throw new DataUnavailableError({ reason: 'timeframe', symbol: 'SPX', timeframe: tf, finest: '5', default: '5' });
    }
    const out: OHLCV[] = [];
    for (const bar of base) {
      const time = bucket(bar.time, span);
      const last = out[out.length - 1];
      if (!last || last.time !== time) {
        out.push({ time, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume });
      } else {
        last.high = Math.max(last.high, bar.high);
        last.low = Math.min(last.low, bar.low);
        last.close = bar.close;
        last.volume = (last.volume ?? 0) + (bar.volume ?? 0);
      }
    }
    return out;
  }

  function forming(tf: string): OHLCV | null {
    const rows = series(tf);
    return rows[rows.length - 1] ?? null;
  }

  function candleMode(): CandleMode {
    if (verifiedBars.length > 0 && assembledBars.length > 0) return 'mixed';
    if (verifiedBars.length > 0) return 'verified-ohlcv';
    if (assembledBars.length > 0) return 'price-assembled';
    return 'none';
  }

  return {
    info() {
      const mode = candleMode();
      const displayName =
        mode === 'verified-ohlcv'
          ? 'CERES Bridge (Verified Historical OHLCV)'
          : mode === 'mixed'
            ? 'CERES Bridge (Verified OHLCV + Price-Assembled Tail)'
            : 'CERES Bridge (Price-Assembled Candles)';
      return {
        name: 'ceres',
        displayName,
        requiresApiKey: false,
        supportedTimeframes: TFS,
        capabilities: { enumerate: true, stream: true, symbolInfo: true },
      };
    },
    async listSymbols() {
      return [{ ticker: 'SPX', description: 'S&P 500', type: 'index', prefix: 'CBOE' }];
    },
    async getSymbolInfo(ticker: string) {
      if (ticker.replace(/^.*:/, '').toUpperCase() !== 'SPX') return undefined;
      return {
        ticker: 'SPX',
        description: 'S&P 500',
        type: 'index',
        currency: 'USD',
        timezone: 'America/New_York',
        session: '0930-1600',
        session_extended: '0400-2000',
        mintick: 0.01,
        volume: false,
        ohlc: true,
        timeframes: verifiedBars.length > 0
          ? { finest: '5', default: '5', list: TFS.filter((tf) => tf !== '1') }
          : { finest: '1', default: '1', list: TFS },
      };
    },
    async getBars(ticker: string, timeframe: string, range: BarRange) {
      if (ticker.replace(/^.*:/, '').toUpperCase() !== 'SPX') return [];
      if (!TFS.includes(timeframe as (typeof TFS)[number]) && timeframe !== '1m') {
        throw new DataUnavailableError({ reason: 'timeframe', symbol: ticker, timeframe, finest: '1', default: '1' });
      }
      const tf = timeframe === '1m' ? '1' : timeframe;
      let rows = series(tf);
      if (range.from != null) rows = rows.filter((bar) => bar.time >= range.from!);
      if (range.to != null) rows = rows.filter((bar) => bar.time <= range.to!);
      if (range.limit != null && rows.length > range.limit) rows = rows.slice(-range.limit);
      return rows;
    },
    subscribe(ticker, timeframe, onBar) {
      if (ticker.replace(/^.*:/, '').toUpperCase() !== 'SPX') return () => {};
      const watcher: Watcher = { tf: timeframe === '1m' ? '1' : timeframe, onBar };
      watchers.add(watcher);
      const bar = forming(watcher.tf);
      if (bar) onBar(bar);
      return () => watchers.delete(watcher);
    },
    configure() {
      /* The bridge has no credentials. */
    },
    seedVerifiedBars(bars: readonly OHLCV[], durationMs = 300_000) {
      if (!Number.isFinite(durationMs) || durationMs <= 0) return false;
      verifiedDurationMs = durationMs;
      const normalized = bars
        .map((bar) => ({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume ?? 0,
        }))
        .sort((a, b) => a.time - b.time);
      if (barsEqual(verifiedBars, normalized)) return false;
      verifiedBars = normalized;
      const lastVerified = verifiedBars[verifiedBars.length - 1]?.time;
      if (lastVerified != null) {
        while (assembledBars.length > 0 && assembledBars[0]!.time < lastVerified + verifiedDurationMs) {
          assembledBars.shift();
        }
      }
      for (const watcher of watchers) {
        const bar = forming(watcher.tf);
        if (bar) watcher.onBar({ ...bar });
      }
      return true;
    },
    push(price: number, timeMs: number) {
      const open = Math.floor(timeMs / 60_000) * 60_000;
      const lastVerified = verifiedBars[verifiedBars.length - 1]?.time;
      if (lastVerified != null && open < lastVerified + verifiedDurationMs) {
        return;
      }
      const last = assembledBars[assembledBars.length - 1];
      if (!last || open > last.time) {
        assembledBars.push({ time: open, open: price, high: price, low: price, close: price, volume: 0 });
      } else if (open === last.time) {
        last.close = price;
        last.high = Math.max(last.high, price);
        last.low = Math.min(last.low, price);
      }
      for (const watcher of watchers) {
        const bar = forming(watcher.tf);
        if (bar) watcher.onBar({ ...bar });
      }
    },
    candleMode,
    reset() {
      verifiedBars = [];
      assembledBars.length = 0;
    },
  };
}

export function nsToMs(value: string | number): number {
  const text = String(value);
  if (text.length > 15) return Number(BigInt(text) / 1_000_000n);
  return Math.floor(Number(text) / 1_000_000);
}
