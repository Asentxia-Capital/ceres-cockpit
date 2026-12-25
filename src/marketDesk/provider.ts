import { DataUnavailableError, type BarRange, type DataProvider } from '@luxalgo/vela';
import {
  chartInterval, decodeSeries, MARKET_URL, marketJson, SESSION_ZONE, VELA_INTERVAL,
  type Catalog, type Interval, type Sample,
} from './protocol';

export interface Selection {
  ticker: string;
  timeframe: string;
}

interface RequestScope {
  controller: AbortController;
  signal: AbortSignal;
  key: string;
  pending?: Promise<Sample>;
}

function tickerOf(symbol: string): string {
  return symbol.split(':').at(-1) ?? '';
}

function scopeKey(ticker: string, timeframe: string): string {
  return ticker + '/' + (chartInterval(timeframe) ?? timeframe);
}

export function createMarketProvider(
  catalog: Catalog,
  requestedMarket: () => Selection,
  onFailure: (error: unknown) => void,
  fetcher = fetch,
) {
  const instruments = new Map(catalog.instruments.map(item => [item.ticker, item]));
  const samples = new Map<string, Sample>();
  let active: RequestScope | undefined;
  let closed = false;

  const currentKey = () => {
    const { ticker, timeframe } = requestedMarket();
    return scopeKey(tickerOf(ticker), timeframe);
  };

  function select(key: string, parent?: AbortSignal): RequestScope {
    if (active?.key === key && !active.signal.aborted) return active;
    active?.controller.abort();
    const controller = new AbortController();
    const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
    active = { key, controller, signal };
    return active;
  }

  async function getBars(ticker: string, timeframe: string, range: BarRange, signal?: AbortSignal) {
    if (closed || signal?.aborted) return [];
    const instrument = instruments.get(ticker);
    if (!instrument || (range.session && range.session !== 'regular')) return [];
    const interval: Interval | undefined = chartInterval(timeframe);
    if (!interval || !instrument.intervals.includes(interval)) {
      throw new DataUnavailableError({
        reason: 'timeframe', symbol: ticker, timeframe,
        finest: VELA_INTERVAL[instrument.intervals[0]!], default: VELA_INTERVAL[instrument.defaultInterval],
      });
    }
    // Vela only emits load:start when it first enters loading, even if the
    // user changes markets again before that load finishes.
    const key = scopeKey(ticker, timeframe);
    if (key !== currentKey()) return [];
    const request = select(key, signal);

    try {
      // This catalog describes a fixed fixture. Revisit a validated series
      // in memory instead of starting a warm load that Vela might coalesce.
      // Closing or losing the catalog discards the entire workspace cache.
      const sample = samples.get(key) ?? await (request.pending ??=
        marketJson(MARKET_URL + '/' + key, request.signal, fetcher)
          .then(payload => decodeSeries(payload, ticker, interval, catalog.asOfMs)));
      if (active !== request || key !== currentKey() || request.signal.aborted) return [];
      samples.set(key, sample);
      const bounded = sample.bars.filter(bar =>
        (range.from === undefined || bar.time >= range.from) &&
        (range.to === undefined || bar.time <= range.to),
      );
      return range.limit && range.limit > 0 ? bounded.slice(-range.limit) : bounded;
    } catch (error) {
      if (active === request && key === currentKey() && !request.signal.aborted) onFailure(error);
      return [];
    }
  }

  const provider: DataProvider = {
    getBars,
    // Vela aborts the foreground load on every native market switch. Its
    // progressive path carries that signal and avoids reusing a superseded
    // in-flight request for a ticker the user has already switched back to.
    getBarsProgressive: (ticker, timeframe, range, _onBatch, options) =>
      getBars(ticker, timeframe, range, options?.signal),
    listSymbols: async () => catalog.instruments.map(item => ({
      ticker: item.ticker,
      description: item.name,
      type: item.kind,
    })),
    getSymbolInfo: async ticker => {
      const item = instruments.get(ticker);
      if (!item) return undefined;
      return {
        ticker,
        timezone: SESSION_ZONE,
        session: '0930-1600',
        volume: false,
        timeframes: {
          finest: VELA_INTERVAL[item.intervals[0]!],
          default: VELA_INTERVAL[item.defaultInterval],
          list: item.intervals.map(interval => VELA_INTERVAL[interval]),
        },
      };
    },
  };

  return {
    provider,
    summary: ({ ticker, timeframe }: Selection) => samples.get(scopeKey(tickerOf(ticker), timeframe)),
    close: () => {
      closed = true;
      active?.controller.abort();
      active = undefined;
      samples.clear();
    },
  };
}
