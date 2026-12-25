import { useCallback, useEffect, useRef, useState } from 'react';
import { VelaWorkspace, memoryStorageAdapter } from '@luxalgo/vela/workspace';
import { createMarketProvider, type Selection } from '../marketDesk/provider';
import {
  decodeCatalog, INTERVALS, MARKET_URL, MarketAccessError, marketJson, SESSION_ZONE, VELA_INTERVAL,
  type Catalog, type Sample,
} from '../marketDesk/protocol';
import './marketDesk.css';

type Connection = 'loading' | 'auth-required' | 'unavailable';
const DISPLAY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: SESSION_ZONE, month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const DISPLAY_PRICE = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [connection, setConnection] = useState<Connection>('loading');
  const failure = useCallback((error: unknown) => {
    setCatalog(null);
    setConnection(error instanceof MarketAccessError ? 'auth-required' : 'unavailable');
  }, []);

  useEffect(() => {
    let alive = true;
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      if (pending || !alive) return;
      const request = new AbortController();
      pending = request;
      try {
        const next = decodeCatalog(await marketJson(MARKET_URL + '/catalog', request.signal));
        if (alive && !request.signal.aborted) {
          setCatalog(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
        }
      } catch (error) {
        if (alive && !request.signal.aborted) failure(error);
      } finally {
        if (pending === request) {
          pending = undefined;
          if (alive) timer = setTimeout(() => void check(), 2000);
        }
      }
    };
    const disconnect = () => {
      pending?.abort();
      pending = undefined;
      clearTimeout(timer);
      failure(new Error('Offline'));
    };
    const reconnect = () => {
      clearTimeout(timer);
      void check();
    };
    void check();
    window.addEventListener('offline', disconnect);
    window.addEventListener('online', reconnect);
    return () => {
      alive = false;
      clearTimeout(timer);
      pending?.abort();
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('online', reconnect);
    };
  }, [failure, setCatalog]);
  return { catalog, connection, failure };
}

function MarketChart({ catalog, failure }: { catalog: Catalog; failure: (error: unknown) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [sample, setSample] = useState<Sample>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!container.current) return;
    const instrument = catalog.instruments.find(item => item.ticker === catalog.defaultTicker)!;
    const timeframe = VELA_INTERVAL[instrument.defaultInterval];
    let requestedMarket = (): Selection => ({ ticker: instrument.ticker, timeframe });
    const feed = createMarketProvider(catalog, () => requestedMarket(), failure);

    const workspace = new VelaWorkspace(container.current, {
      layout: false,
      symbol: instrument.ticker,
      timeframe,
      timeframes: INTERVALS.map(interval => VELA_INTERVAL[interval]),
      timezone: SESSION_ZONE,
      theme: 'dark',
      live: false,
      bars: 160,
      animations: { intro: false },
      persist: false,
      storage: memoryStorageAdapter(),
      drawings: { clearOnSymbolChange: true },
      providers: { ceres: () => feed.provider },
      topbar: { left: ['symbol', 'timeframes'], right: [] },
      statusline: false,
      bottombar: false,
      watermark: false,
    });
    const chart = workspace.chart;
    requestedMarket = () => ({ ticker: chart.market.symbol ?? instrument.ticker, timeframe: chart.market.timeframe ?? timeframe });
    const unsubStart = chart.on('load:start', () => {
      setSample(undefined);
      setLoading(true);
    });
    const finish = (selection: Selection, bars: number) => {
      setSample(bars > 0 ? feed.summary(selection) : undefined);
      setLoading(false);
    };
    const unsubEnd = chart.on('load:end', event => {
      finish({ ticker: event.symbol, timeframe: event.timeframe }, event.bars);
    });
    return () => {
      unsubStart();
      unsubEnd();
      feed.close();
      workspace.destroy();
    };
  }, [catalog, failure]);

  const instrument = catalog.instruments.find(item => item.ticker === sample?.ticker);
  return (
    <>
      <div className="market-desk__summary" role="status">
        {sample ? (
          <>
            <div className="market-desk__price">
              <strong>{sample.ticker}</strong>
              <span aria-label="Sample price">{DISPLAY_PRICE.format(sample.price)}</span>
              <small>{instrument?.name} · {instrument?.venue}</small>
            </div>
            <div className="market-desk__facts">
              <span>{sample.interval} · Regular session</span>
              <span>{sample.forming ? 'Forming sample' : 'Completed sample'} · {DISPLAY_TIME.format(catalog.asOfMs)}</span>
            </div>
          </>
        ) : <span>{loading ? 'Loading candles…' : 'No candles for this selection.'}</span>}
      </div>
      <div ref={container} className="market-desk__chart" aria-label="Market Desk candlestick chart" />
    </>
  );
}

export function MarketDesk() {
  const { catalog, connection, failure } = useCatalog();
  return (
    <main className="market-desk">
      <header className="market-desk__header">
        <div>
          <a href="/">CERES</a>
          <h1>Market Desk</h1>
        </div>
        <span>SYNTHETIC DATA · OFFLINE</span>
      </header>
      <section className="market-desk__stage" aria-label="Market chart">
        {catalog ? <MarketChart key={JSON.stringify(catalog)} catalog={catalog} failure={failure} /> : (
          <div className="market-desk__empty" role="status">
            {connection === 'auth-required' ? 'Open the private login link printed by the Market Desk demo.'
              : connection === 'unavailable' ? 'Market Desk demo disconnected. Waiting for the local server.'
                : 'Connecting to the Market Desk demo…'}
          </div>
        )}
      </section>
    </main>
  );
}
