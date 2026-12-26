import { useEffect, useRef, useState } from 'react';
import { VelaWorkspace, memoryStorageAdapter } from '@luxalgo/vela/workspace';
import type { Vela } from '@luxalgo/vela';
import { OwnerChartTools } from './OwnerChartTools';
import { OwnerStructureOverlay } from './OwnerStructureOverlay';
import type { SetupPresentation } from '../marketDesk/setupPresentation';
import type { SpxStateFrame } from '../bridge/types';
import { installOwnerStudies } from '../marketDesk/nativeStudies';
import { ownerDrawingCatalog } from '../marketDesk/nativeDrawings';
import { createMarketProvider, type Selection } from '../marketDesk/provider';
import {
  chartInterval, INTERVALS, SESSION_ZONE, VELA_INTERVAL,
  type Catalog, type Sample,
} from '../marketDesk/protocol';
import { OWNER_DESK_THEME } from '../marketDesk/ownerTheme';
import { useMarketCatalog, type MarketCatalogState } from '../marketDesk/useMarketCatalog';
import { applyDeskIntent, type DeskIntent } from '../marketDesk/comparison';
import { OWNER_STATE } from '../marketDesk/watchlist';
import './marketDesk.css';

type CellReadout = { id: string; selection: Selection; active: boolean; sample?: Sample };
const DISPLAY_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: SESSION_ZONE, month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const DISPLAY_PRICE = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function MarketChart({ catalog, failure, onSample, onFocus, focus, structureFrame, structureSetup, structureVisible = true, extraLevels = false, intent }: {
  catalog: Catalog; failure: (error: unknown) => void;
  onSample?: (sample: Sample | undefined) => void; onFocus?: () => void; focus?: boolean;
  structureFrame?: SpxStateFrame | null;
  structureSetup?: SetupPresentation;
  structureVisible?: boolean;
  extraLevels?: boolean;
  intent?: DeskIntent;
}) {
  const container = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<VelaWorkspace>(null);
  const [chart, setChart] = useState<{ instance: Vela; id: string }>();
  const [sample, setSample] = useState<Sample>();
  const [loading, setLoading] = useState(true);
  const [comparison, setComparison] = useState<CellReadout[]>([]);
  useEffect(() => {
    if (!container.current) return;
    const instrument = catalog.instruments.find(item => item.ticker === catalog.defaultTicker)!;
    const timeframe = VELA_INTERVAL[instrument.defaultInterval];
    const owner = catalog.mode === 'owner';
    let requestedMarket = (): Selection => ({ ticker: instrument.ticker, timeframe });
    let refreshComparison = () => {};
    const feed = createMarketProvider(catalog, () => requestedMarket(), failure, fetch, setSample, () => refreshComparison());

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
    workspaceRef.current = workspace;
    const marketChart = workspace.chart;
    const selectionFor = (chart: Vela): Selection => ({
      ticker: chart.market.symbol ?? instrument.ticker, timeframe: chart.market.timeframe ?? timeframe,
    });
    requestedMarket = () => selectionFor(owner ? workspace.chart : marketChart);
    refreshComparison = () => {
      if (!owner) return;
      const cells = workspace.cells();
      setComparison(cells.length > 1 ? cells.map(cell => {
        const selection = selectionFor(cell.chart);
        return { id: cell.id, selection, active: cell.id === workspace.active.id, sample: feed.summary(selection) };
      }) : []);
    };

    let observed: Vela | undefined;
    let offChart: (() => void)[] = [];
    let offCells: (() => void)[] = [];
    const observeActive = () => {
      const current = owner ? workspace.chart : marketChart;
      refreshComparison();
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
    const observeLayout = () => {
      offCells.forEach(dispose => dispose());
      offCells = owner ? workspace.cells().flatMap(({ chart }) => [
        chart.on('market:changed', refreshComparison),
        chart.on('load:end', refreshComparison),
      ]) : [];
      observeActive();
    };
    observeLayout();
    const offActive = workspace.on('cell:active', observeActive);
    const offLayout = workspace.on('layout:changed', observeLayout);
    return () => {
      workspaceRef.current = null;
      offActive();
      offLayout();
      offChart.forEach(dispose => dispose());
      offCells.forEach(dispose => dispose());
      feed.close();
      workspace.destroy();
      uninstallStudies?.();
    };
  }, [catalog, failure]);
  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!intent || !workspace || catalog.mode !== 'owner') return;
    const instrument = catalog.instruments.find(item => item.ticker === intent.ticker);
    if (instrument) {
      void applyDeskIntent(workspace, instrument, intent.kind, (container.current?.clientWidth ?? 0) < 660)
        .catch(() => workspaceRef.current === workspace && workspace.context().toast('Could not open that chart.', 'error'));
    }
  }, [catalog, intent]);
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
                  <strong className="market-desk__state" data-state={sample.owner.state}>{OWNER_STATE[sample.owner.state]}</strong>
                  <span>{sample.interval} · {sample.owner.session} · {sample.owner.priceBasis === 'quote' ? 'Snapshot' : `Last candle · ${sample.date}`}</span>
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
      {comparison.length > 1 && <div className="market-desk__comparison" role="group" aria-label="Comparison chart status">
        {comparison.map(({ id, selection, active, sample }) => <button type="button" key={id} aria-pressed={active}
          onClick={() => workspaceRef.current?.setActiveCell(id)}>
          <strong>{selection.ticker.split(':').at(-1)} · {chartInterval(selection.timeframe) ?? selection.timeframe}</strong>
          {sample?.owner ? <>
            <span data-state={sample.owner.state}>{OWNER_STATE[sample.owner.state]}</span>
            {sample.owner.state !== 'unavailable' && <time dateTime={new Date(sample.owner.quoteMs ?? sample.owner.asOfMs).toISOString()}>
              {sample.owner.quoteMs !== null ? 'Quote ' : 'Read '}{DISPLAY_TIME.format(sample.owner.quoteMs ?? sample.owner.asOfMs)}
            </time>}
          </> : <span>Waiting for candles</span>}
        </button>)}
      </div>}
      {catalog.mode === 'owner' && chart && sample?.ticker === 'SPX' && sample.interval === '5m' &&
        <OwnerStructureOverlay key={chart.id} chart={chart.instance} frame={structureFrame ?? null} setup={structureSetup} enabled={structureVisible} extraLevels={extraLevels} />}
      <div ref={container} className="market-desk__chart" aria-label="Market Desk candlestick chart" />
    </>
  );
}

export function MarketDesk({ owner = false, embedded = false, onSample, onFocus, focus, structureFrame, structureSetup, structureVisible = true, extraLevels, market, intent }: {
  owner?: boolean; embedded?: boolean;
  onSample?: (sample: Sample | undefined) => void; onFocus?: () => void; focus?: boolean;
  structureFrame?: SpxStateFrame | null;
  structureSetup?: SetupPresentation;
  structureVisible?: boolean;
  extraLevels?: boolean;
  market?: MarketCatalogState;
  intent?: DeskIntent;
}) {
  const local = useMarketCatalog(owner, !market);
  const { catalog, connection, failure } = market ?? local;
  const stage = <section className={`market-desk__stage${embedded ? ' market-desk__stage--embedded' : ''}${owner ? ' market-desk__stage--owner' : ''}`} aria-label="Market chart">
    {catalog ? <MarketChart key={JSON.stringify(catalog)} {...{ catalog, failure, onSample, onFocus, focus, structureFrame, structureSetup, structureVisible, extraLevels, intent }} /> : (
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
