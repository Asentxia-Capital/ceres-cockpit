import { DataUnavailableError, type BarRange, type DataProvider } from '@luxalgo/vela';
import {
  chartInterval, decodeOwnerSeries, decodeSeries, MARKET_URL, OWNER_URL, MarketAccessError, marketJson, SESSION_ZONE, VELA_INTERVAL,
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
  onOwnerUpdate?: (sample: Sample) => void,
  onOwnerRead?: () => void,
) {
  const instruments = new Map(catalog.instruments.map(item => [item.ticker, item]));
  const samples = new Map<string, Sample>();
  const owner = catalog.mode === 'owner';
  const ownerLifetime = new AbortController();
  const ownerPending = new Map<string, Promise<Sample>>();
  const ownerReadAt = new Map<string, number>();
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

  function read(request: RequestScope, ticker: string, interval: Interval) {
    const warm = samples.get(request.key);
    if (warm) return warm;
    return request.pending ??= marketJson(MARKET_URL + '/' + request.key, request.signal, fetcher)
      .then(payload => decodeSeries(payload, ticker, interval, catalog.asOfMs));
  }

  function readOwner(ticker: string, interval: Interval) {
    const key = scopeKey(ticker, interval);
    const recent = samples.get(key);
    const lastRead = ownerReadAt.get(key);
    if (recent && lastRead !== undefined && performance.now() - lastRead < 2000) return Promise.resolve(recent);
    const pending = ownerPending.get(key);
    if (pending) return pending;
    // A cell cancelling its load must not cancel a second cell or comparison
    // using the same series. Only closing the owner workspace aborts that transport.
    const next = marketJson(OWNER_URL + '/market/' + key, ownerLifetime.signal, fetcher, 18000)
      .then(payload => {
        const sample = decodeOwnerSeries(payload, ticker, interval);
        if (!closed) {
          samples.set(key, sample);
          ownerReadAt.set(key, performance.now());
          onOwnerRead?.();
        }
        return sample;
      })
      .catch(error => {
        if (!closed && error instanceof MarketAccessError) {
          close();
          onFailure(error);
        }
        throw error;
      })
      .finally(() => ownerPending.delete(key));
    ownerPending.set(key, next);
    return next;
  }

  function slice(sample: Sample, range: BarRange) {
    const bounded = sample.bars.filter(bar =>
      (range.from === undefined || bar.time >= range.from) &&
      (range.to === undefined || bar.time <= range.to),
    );
    return range.limit && range.limit > 0 ? bounded.slice(-range.limit) : bounded;
  }

  async function getBars(ticker: string, timeframe: string, range: BarRange, signal?: AbortSignal) {
    if (closed || signal?.aborted) return [];
    if (owner) ticker = tickerOf(ticker);
    const instrument = instruments.get(ticker);
    if (!instrument || (!owner && range.session && range.session !== 'regular')) return [];
    const interval: Interval | undefined = chartInterval(timeframe);
    if (!interval || !instrument.intervals.includes(interval)) {
      throw new DataUnavailableError({
        reason: 'timeframe', symbol: ticker, timeframe,
        finest: VELA_INTERVAL[instrument.intervals[0]!], default: VELA_INTERVAL[instrument.defaultInterval],
      });
    }
    if (owner) {
      try {
        const sample = await readOwner(ticker, interval);
        return closed || signal?.aborted ? [] : slice(sample, range);
      } catch {
        return [];
      }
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
      const sample = await read(request, ticker, interval);
      if (active !== request || key !== currentKey() || request.signal.aborted) return [];
      samples.set(key, sample);
      return slice(sample, range);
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
    ...(owner ? {
      subscribe(ticker, timeframe, onBar) {
        ticker = tickerOf(ticker);
        const interval = chartInterval(timeframe);
        if (closed || !interval || !instruments.get(ticker)?.intervals.includes(interval)) return () => {};
        const key = scopeKey(ticker, timeframe);
        let stopped = false;
        let timer: ReturnType<typeof setTimeout>;
        let lastBar = samples.get(key)?.bars.at(-1)?.time ?? 0;
        const poll = async () => {
          if (closed || stopped) return;
          try {
            const sample = await readOwner(ticker, interval);
            if (closed || stopped) return;
            for (const bar of sample.bars) {
              if (bar.time >= lastBar) {
                onBar(bar);
                lastBar = bar.time;
              }
            }
            if (key === currentKey()) onOwnerUpdate?.(sample);
          } catch {
            if (!closed && !stopped) {
              const previous = samples.get(key);
              if (previous?.owner) {
                const unavailable: Sample = { ...previous, owner: { ...previous.owner, state: 'unavailable' } };
                samples.set(key, unavailable);
                onOwnerRead?.();
                if (key === currentKey()) onOwnerUpdate?.(unavailable);
              }
            }
          } finally {
            if (!closed && !stopped) timer = setTimeout(() => void poll(), 4000);
          }
        };
        timer = setTimeout(() => void poll(), 4000);
        return () => { stopped = true; clearTimeout(timer); };
      },
    } satisfies Partial<DataProvider> : {}),
    listSymbols: async () => catalog.instruments.map(item => ({
      ticker: item.ticker,
      description: item.name,
      type: item.kind,
    })),
    getSymbolInfo: async ticker => {
      const item = instruments.get(owner ? tickerOf(ticker) : ticker);
      if (!item) return undefined;
      return {
        ticker,
        timezone: SESSION_ZONE,
        // The owner endpoint serves one fixed tape per ticker and timeframe.
        // A Vela session tag would advertise a regular/extended data switch.
        ...(owner ? {} : { session: '0930-1600' }),
        volume: false,
        timeframes: {
          finest: VELA_INTERVAL[item.intervals[0]!],
          default: VELA_INTERVAL[item.defaultInterval],
          list: item.intervals.map(interval => VELA_INTERVAL[interval]),
        },
      };
    },
  };

  function close() {
    closed = true;
    active?.controller.abort();
    active = undefined;
    ownerLifetime.abort();
    ownerPending.clear();
    ownerReadAt.clear();
    samples.clear();
  }

  return {
    provider,
    summary: ({ ticker, timeframe }: Selection) => samples.get(scopeKey(tickerOf(ticker), timeframe)),
    close,
  };
}
