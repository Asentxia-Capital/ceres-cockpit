import { useCallback, useEffect, useRef, useState } from 'react';
import { VelaWorkspace, memoryStorageAdapter } from '@luxalgo/vela/workspace';
import type { Vela } from '@luxalgo/vela';
import { OwnerChartTools } from './OwnerChartTools';
import { OwnerStructureOverlay } from './OwnerStructureOverlay';
import type { SpxStateFrame } from '../bridge/types';
import { installOwnerStudies } from '../marketDesk/nativeStudies';
import { ownerDrawingCatalog } from '../marketDesk/nativeDrawings';
import { createMarketProvider, type Selection } from '../marketDesk/provider';
import {
  decodeCatalog, INTERVALS, MARKET_URL, OWNER_URL, MarketAccessError, marketJson, SESSION_ZONE, signInOwner, VELA_INTERVAL,
  type Catalog, type Sample,
} from '../marketDesk/protocol';
import { OWNER_DESK_THEME } from '../marketDesk/ownerTheme';
import './marketDesk.css';

type Connection = 'loading' | 'auth-required' | 'unavailable';
const DISPLAY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: SESSION_ZONE, month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const DISPLAY_PRICE = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function useMarketCatalog(owner: boolean) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [connection, setConnection] = useState<Connection>('loading');
  const failure = useCallback((error: unknown) => {
    setCatalog(null);
    setConnection(error instanceof MarketAccessError ? 'auth-required' : 'unavailable');
  }, []);

  useEffect(() => {
    let alive = true;
    let signedIn = false;
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      if (pending || !alive) return;
      const request = new AbortController();
      pending = request;
      try {
        if (owner && !signedIn) {
          await signInOwner(request.signal);
          signedIn = true;
        }
        const path = owner ? OWNER_URL + '/market' : MARKET_URL;
        const next = decodeCatalog(await marketJson(path + '/catalog', request.signal), owner);
        if (alive && !request.signal.aborted) {
          setCatalog(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
        }
      } catch (error) {
        if (error instanceof MarketAccessError) signedIn = false;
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
  }, [failure, owner]);
  return { catalog, connection, failure };
}

function MarketChart({ catalog, failure, onSample, onFocus, focus, structureFrame, structureVisible = true }: {
  catalog: Catalog; failure: (error: unknown) => void;
  onSample?: (sample: Sample | undefined) => void; onFocus?: () => void; focus?: boolean;
  structureFrame?: SpxStateFrame | null;
  structureVisible?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<{ instance: Vela; id: string }>();
  const [sample, setSample] = useState<Sample>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!container.current) return;
    const instrument = catalog.instruments.find(item => item.ticker === catalog.defaultTicker)!;
    const timeframe = VELA_INTERVAL[instrument.defaultInterval];
    const owner = catalog.mode === 'owner';
    let requestedMarket = (): Selection => ({ ticker: instrument.ticker, timeframe });
    const feed = createMarketProvider(catalog, () => requestedMarket(), failure, fetch, setSample);

    const uninstallStudies = owner ? installOwnerStudies() : undefined;
    const workspace = new VelaWorkspace(container.current, {
      layout: owner ? '1' : false,
      ...(owner ? { sync: { crosshair: true } } : {}),
      symbol: instrument.ticker,
      timeframe,
      timeframes: INTERVALS.map(interval => VELA_INTERVAL[interval]),
      timezone: SESSION_ZONE,
      theme: owner ? OWNER_DESK_THEME : 'dark',
      live: owner,
      bars: owner ? 300 : 160,
      animations: { intro: false },
      persist: false,
      storage: memoryStorageAdapter(),
      drawings: { clearOnSymbolChange: true, ...(owner ? { tools: ownerDrawingCatalog().filter(tool => !tool.blockedReason).map(tool => tool.type) } : {}) },
      providers: { ceres: () => feed.provider },
      topbar: owner
        ? { left: ['symbol', 'compare', 'timeframes', 'style', 'layout', 'indicators', 'undo-redo'], right: ['panels', 'fullscreen'] }
        : { left: ['symbol', 'timeframes'], right: [] },
      statusline: owner,
      bottombar: owner,
      watermark: false,
    });
    const marketChart = workspace.chart;
    requestedMarket = () => {
      const current = owner ? workspace.chart : marketChart;
      return { ticker: current.market.symbol ?? instrument.ticker, timeframe: current.market.timeframe ?? timeframe };
    };
    let observed: Vela | undefined;
    let offChart: (() => void)[] = [];
    const observeActive = () => {
      const current = owner ? workspace.chart : marketChart;
      if (current === observed) return;
      offChart.forEach(dispose => dispose());
      observed = current;
      const cached = feed.summary(requestedMarket());
      setSample(cached);
      setLoading(!cached);
      if (owner) setChart({ instance: current, id: workspace.active.id });
      offChart = [
        current.on('load:start', () => { setSample(undefined); setLoading(true); }),
        current.on('load:end', event => {
          setSample(event.bars > 0 ? feed.summary({ ticker: event.symbol, timeframe: event.timeframe }) : undefined);
          setLoading(false);
        }),
      ];
    };
    observeActive();
    const offActive = workspace.on('cell:active', observeActive);
    const offLayout = workspace.on('layout:changed', observeActive);
    return () => {
      offActive();
      offLayout();
      offChart.forEach(dispose => dispose());
      feed.close();
      workspace.destroy();
      uninstallStudies?.();
    };
  }, [catalog, failure]);
  useEffect(() => { onSample?.(sample); }, [onSample, sample]);
  useEffect(() => () => onSample?.(undefined), [onSample]);

  const instrument = catalog.instruments.find(item => item.ticker === sample?.ticker);
  return (
    <>
      <div className="market-desk__summary" role="status">
        {sample ? (
          <>
            <div className="market-desk__price">
              <strong>{sample.ticker}</strong>
              <span aria-label={sample.owner ? 'Market price' : 'Sample price'}>{DISPLAY_PRICE.format(sample.price)}</span>
              <small>{instrument?.name} · {instrument?.venue}</small>
            </div>
            <div className="market-desk__facts">
              {sample.owner ? (
                <>
                  <strong className="market-desk__state" data-state={sample.owner.state}>{
                    sample.owner.state === 'closed' ? 'Market Closed'
                      : sample.owner.state === 'live' ? 'Live'
                      : sample.owner.state === 'delayed' ? 'Delayed'
                      : sample.owner.state === 'awaiting' ? 'Waiting for fresh quotes'
                      : 'Feed unavailable'
                  }</strong>
                  <span>{sample.interval} · {sample.owner.session} · {sample.owner.priceBasis === 'quote' ? 'Snapshot' : 'Last candle'}</span>
                  {sample.owner.previousClose !== null && <span>Prior close {DISPLAY_PRICE.format(sample.owner.previousClose)}</span>}
                  <span>{sample.owner.quoteMs !== null ? 'Quote ' + DISPLAY_TIME.format(sample.owner.quoteMs) : 'Read ' + DISPLAY_TIME.format(sample.owner.asOfMs)}</span>
                </>
              ) : (
                <>
                  <span>{sample.interval} · Regular session</span>
                  <span>{sample.forming ? 'Forming sample' : 'Completed sample'} · {DISPLAY_TIME.format(catalog.asOfMs)}</span>
                </>
              )}
            </div>
          </>
        ) : <span>{loading ? 'Loading candles…' : catalog.mode === 'owner' ? 'Waiting for Moomoo candles…' : 'No candles for this selection.'}</span>}
        {catalog.mode === 'owner' && <div className="market-desk__view-actions">
          <OwnerChartTools chart={chart?.instance} ready={Boolean(sample?.bars.length)} />
          {onFocus && <button type="button" onClick={onFocus} aria-pressed={focus}>{focus ? 'Exit focus' : 'Focus chart'}</button>}
        </div>}
      </div>
      {catalog.mode === 'owner' && chart && sample?.ticker === 'SPX' && sample.interval === '5m' &&
        <OwnerStructureOverlay key={chart.id} chart={chart.instance} frame={structureFrame ?? null} enabled={structureVisible} />}
      <div ref={container} className="market-desk__chart" aria-label="Market Desk candlestick chart" />
    </>
  );
}

export function MarketDesk({ owner = false, embedded = false, onSample, onFocus, focus, structureFrame, structureVisible = true }: {
  owner?: boolean; embedded?: boolean;
  onSample?: (sample: Sample | undefined) => void; onFocus?: () => void; focus?: boolean;
  structureFrame?: SpxStateFrame | null;
  structureVisible?: boolean;
}) {
  const { catalog, connection, failure } = useMarketCatalog(owner);
  const stage = <section className={`market-desk__stage${embedded ? ' market-desk__stage--embedded' : ''}${owner ? ' market-desk__stage--owner' : ''}`} aria-label="Market chart">
    {catalog ? <MarketChart key={JSON.stringify(catalog)} {...{ catalog, failure, onSample, onFocus, focus, structureFrame, structureVisible }} /> : (
      <div className="market-desk__empty" role="status">
        {owner ? (connection === 'loading' ? 'Connecting to the local owner app…' : 'Local owner app disconnected. Retrying…')
          : connection === 'auth-required' ? 'Open the private login link printed by the Market Desk demo.'
          : connection === 'unavailable' ? 'Market Desk demo disconnected. Waiting for the local server.'
            : 'Connecting to the Market Desk demo…'}
      </div>
    )}
  </section>;
  if (embedded) return stage;
  return (
    <main className="market-desk">
      <header className="market-desk__header">
        <div>
          <a href="/">CERES</a>
          <h1>Market Desk</h1>
        </div>
        <span>{owner ? 'MOOMOO DESKTOP · OWNER MODE' : 'SYNTHETIC DATA · OFFLINE'}</span>
      </header>
      {stage}
    </main>
  );
}
