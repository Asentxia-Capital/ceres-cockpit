import { describe, expect, it, vi } from 'vitest';
import { createMarketProvider } from './provider';
import { decodeCatalog, decodeSeries, MarketAccessError } from './protocol';
import { ownerStudyUnavailable } from './nativeStudies';
import { ownerDrawingCatalog } from './nativeDrawings';

const BASE = 1795801200000;
const shared = { source: 'synthetic', session: 'RTH', adjustment: 'unadjusted', as_of_ms: BASE + 90000 };
const catalogWire = {
  ...shared, zone: 'America/New_York', default_ticker: 'SPY',
  instruments: [
    { ticker: 'SPY', name: 'SPDR S&P 500 ETF', kind: 'etf', venue: 'NYSE Arca', intervals: ['1m', '5m', '15m', '1h', '1D'], default_interval: '5m' },
    { ticker: 'SPX', name: 'S&P 500 Index', kind: 'index', venue: 'Cboe', intervals: ['5m'], default_interval: '5m' },
  ],
};
function data(ticker: string, price: number, interval = '5m') {
  return {
    ...shared, ticker, interval,
    bars: [
      { trading_date: '2026-11-27', start_ms: BASE, end_ms: BASE + 300000, open: price, high: price + 1, low: price - 1, close: price, forming: true },
    ],
  };
}
function reply(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status });
}

describe('market desk capability contract', () => {
  it('rejects live labels and duplicate or inconsistent symbol capabilities', () => {
    const spy = catalogWire.instruments[0]!;
    expect(() => decodeCatalog({ ...catalogWire, source: 'moomoo' })).toThrow();
    expect(() => decodeCatalog({ ...catalogWire, instruments: [spy, spy] })).toThrow();
    expect(() => decodeCatalog({ ...catalogWire, instruments: [{ ...spy, default_interval: '1W' }] })).toThrow();
    expect(decodeCatalog(catalogWire).defaultTicker).toBe('SPY');
  });

  it('rejects mismatched selection, seconds, string OHLC, invalid range and false completion', () => {
    const wire = data('SPY', 488);
    const row = wire.bars[0]!;
    for (const incorrect of [
      { ...wire, source: 'moomoo' },
      { ...wire, ticker: 'SPX' }, { ...wire, interval: '1D' },
      { ...wire, bars: [{ ...row, start_ms: BASE / 1000 }] },
      { ...wire, bars: [{ ...row, close: '488' }] },
      { ...wire, bars: [{ ...row, low: 500 }] },
      { ...wire, bars: [{ ...row, forming: false }] },
      { ...wire, bars: [row, row] },
    ]) expect(() => decodeSeries(incorrect, 'SPY', '5m', shared.as_of_ms)).toThrow();
    expect(decodeSeries(wire, 'SPY', '5m', shared.as_of_ms).price).toBe(488);
  });
});

describe('Vela provider selection fence', () => {
  it('advertises the exact intervals and never fetches unavailable data', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const feed = createMarketProvider(decodeCatalog(catalogWire), () => ({ ticker: 'SPY', timeframe: '5' }), vi.fn(), fetcher);
    expect((await feed.provider.getSymbolInfo!('SPX'))?.timeframes?.list).toEqual(['5']);
    expect((await feed.provider.getSymbolInfo!('SPY'))?.timeframes?.list).toEqual(['1', '5', '15', '60', '1D']);
    await expect(feed.provider.getBars('SPX', '1', {})).rejects.toMatchObject({ name: 'DataUnavailableError' });
    await expect(feed.provider.getBars('SPY', '5', { session: 'extended' })).resolves.toEqual([]);
    await expect(feed.provider.getBars('QQQ', '5', {})).resolves.toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('drops late responses across A → B → A even when a transport ignores abort', async () => {
    let resolveOld!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce(reply(data('SPX', 4920)))
      .mockResolvedValueOnce(reply(data('SPY', 499)));
    const failure = vi.fn();
    const a = { ticker: 'SPY', timeframe: '5' };
    let current = a;
    const feed = createMarketProvider(decodeCatalog(catalogWire), () => current, failure, fetcher);
    const load = new AbortController();
    const old = feed.provider.getBarsProgressive!('SPY', '5', {}, vi.fn(), { signal: load.signal });
    current = { ticker: 'SPX', timeframe: '5' };
    load.abort();
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(await feed.provider.getBars('SPX', '5', {})).toMatchObject([{ close: 4920 }]);
    current = a;
    expect(await feed.provider.getBars('SPY', '5', {})).toMatchObject([{ close: 499 }]);
    resolveOld(reply(data('SPY', 488)));
    expect(await old).toEqual([]);
    expect(feed.summary(a)?.price).toBe(499);
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(failure).not.toHaveBeenCalled();
    feed.close();
    expect(feed.summary(a)).toBeUndefined();
    await expect(feed.provider.getBars('SPY', '5', {})).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('reuses validated snapshots for warm ticker switches within one fixture session', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply(data('SPY', 488)))
      .mockResolvedValueOnce(reply(data('SPX', 4920)));
    let selection = { ticker: 'SPY', timeframe: '5' };
    const feed = createMarketProvider(decodeCatalog(catalogWire), () => selection, vi.fn(), fetcher);
    await expect(feed.provider.getBars('SPY', '5', {})).resolves.toMatchObject([{ close: 488 }]);
    selection = { ticker: 'SPX', timeframe: '5' };
    await expect(feed.provider.getBars('SPX', '5', {})).resolves.toMatchObject([{ close: 4920 }]);
    selection = { ticker: 'SPY', timeframe: '5' };
    await expect(feed.provider.getBars('SPY', '5', {})).resolves.toMatchObject([{ close: 488 }]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('coalesces reads for one selection and withholds prices on authorization failure', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({}, 403));
    const failure = vi.fn();
    const selection = { ticker: 'SPY', timeframe: '5' };
    const feed = createMarketProvider(decodeCatalog(catalogWire), () => selection, failure, fetcher);
    await expect(Promise.all([feed.provider.getBars('SPY', '5', {}), feed.provider.getBars('SPY', '5', {})]))
      .resolves.toEqual([[], []]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(failure.mock.calls[0]?.[0]).toBeInstanceOf(MarketAccessError);
    expect(feed.summary(selection)).toBeUndefined();
  });
});

const ownerCatalog = decodeCatalog({ ...catalogWire, source: 'moomoo-desktop' }, true);
function ownerData(ticker: string, price: number) {
  return {
    source: 'moomoo-desktop', session: 'regular', adjustment: 'unadjusted', state: 'closed',
    as_of_ms: BASE + 90000, price, price_basis: 'bar', previous_close: price - 2,
    quote_ms: null, ticker, interval: '5m',
    bars: [{ trading_date: '2026-11-27', time_ms: BASE, open: price, high: price + 1, low: price - 1, close: price }],
  };
}

describe('owner chart and comparison requests', () => {
  it('loads two symbols concurrently and keeps a second consumer alive when the first cancels', async () => {
    let resolveSpy!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise(resolve => { resolveSpy = resolve; }))
      .mockResolvedValueOnce(reply(ownerData('SPX', 4920)));
    const feed = createMarketProvider(ownerCatalog, () => ({ ticker: 'SPX', timeframe: '5' }), vi.fn(), fetcher);
    const firstCell = new AbortController();
    const cancelled = feed.provider.getBarsProgressive!('SPY', '5', {}, vi.fn(), { signal: firstCell.signal });
    const comparison = feed.provider.getBars('ceres:SPY', '5', {});
    await expect(feed.provider.getBars('SPX', '5', {})).resolves.toMatchObject([{ close: 4920 }]);
    firstCell.abort();
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    resolveSpy(reply(ownerData('SPY', 488)));
    await expect(cancelled).resolves.toEqual([]);
    await expect(comparison).resolves.toMatchObject([{ close: 488 }]);
    expect(feed.summary({ ticker: 'SPX', timeframe: '5' })?.price).toBe(4920);
    expect((await feed.provider.getSymbolInfo!('SPX'))?.session).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
    feed.close();
  });

  it('clears every owner series on a refused data session', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply(ownerData('SPY', 488)))
      .mockResolvedValueOnce(reply({}, 403));
    const failure = vi.fn();
    const selection = { ticker: 'SPY', timeframe: '5' };
    const feed = createMarketProvider(ownerCatalog, () => selection, failure, fetcher);
    await expect(feed.provider.getBars('SPY', '5', {})).resolves.toMatchObject([{ close: 488 }]);
    await expect(feed.provider.getBars('SPX', '5', {})).resolves.toEqual([]);
    expect(feed.summary(selection)).toBeUndefined();
    expect(failure.mock.calls[0]?.[0]).toBeInstanceOf(MarketAccessError);
    await expect(feed.provider.getBars('SPY', '5', {})).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('updates both split charts but sends the summary only for the selected chart', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(reply(ownerData('SPX', 4920)))
        .mockResolvedValueOnce(reply(ownerData('SPY', 488)));
      const summary = vi.fn(), observeReads = vi.fn();
      const feed = createMarketProvider(ownerCatalog, () => ({ ticker: 'SPY', timeframe: '5' }), vi.fn(), fetcher, summary, observeReads);
      const spx = vi.fn(), spy = vi.fn();
      const stopSpx = feed.provider.subscribe!('SPX', '5', spx);
      const stopSpy = feed.provider.subscribe!('SPY', '5', spy);
      await vi.advanceTimersByTimeAsync(4000);
      expect(spx).toHaveBeenCalledWith(expect.objectContaining({ close: 4920 }));
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ close: 488 }));
      expect(summary).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ticker: 'SPY' }));
      expect(observeReads).toHaveBeenCalledTimes(2);
      stopSpx();
      stopSpy();
      feed.close();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('owner indicator data requirements', () => {
  it('blocks missing inputs even if Vela offers the study', () => {
    expect(ownerStudyUnavailable('rsi', true)).toBeNull();
    expect(ownerStudyUnavailable('macd', false)).toContain('Unavailable');
    expect(ownerStudyUnavailable('volume', true)).toContain('volume');
    expect(ownerStudyUnavailable('moving-average', true)).toContain('volume');
    expect(ownerStudyUnavailable('new-study', true)).toContain('unverified');
  });

  it('keeps native manual drawings and withholds volume and structure overlays', () => {
    const drawings = ownerDrawingCatalog();
    expect(drawings.find(tool => tool.type === 'fibretracement')?.blockedReason).toBeUndefined();
    expect(drawings.find(tool => tool.type === 'anchoredvwap')?.blockedReason).toContain('volume');
    expect(drawings.find(tool => tool.type === 'orderblock')?.blockedReason).toContain('Structural');
  });
});
