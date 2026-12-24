import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Vela, type OHLCV, type VelaTheme } from '@luxalgo/vela';
import type { SpxStateFrame } from '../bridge/types';
import type { OhlcvBarV2 } from '../bridge/v2';
import {
  ASSEMBLED_CANDLES_NOTE,
  MIXED_CANDLES_NOTE,
  VERIFIED_OHLCV_NOTE,
  WITHHELD_CANDLES_NOTE,
  createBridgeFeed,
  nsToMs,
} from '../chart/bridgeBars';
import { onChartCommand } from '../chart/commands';
import { LEVEL_LAYER, registerBridgeLevels, setBridgeLevels } from '../chart/levelLayer';
import { displayPrice, selectedLevels, type OverlayToggles } from '../chart/levels';

const THEME: VelaTheme = {
  background: '#0b0f16',
  textColor: '#d5deea',
  gridColor: '#1a2333',
  borderColor: '#2a3548',
  upColor: '#3ddc97',
  downColor: '#ff5c74',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

export function hasAdmittedChartPrice(frame: SpxStateFrame | null): boolean {
  if (!frame) return false;
  const price = displayPrice(frame.spx_price);
  const when = nsToMs(frame.as_of_utc);
  return price != null && Number.isFinite(when);
}

let nextBridgeChartId = 0;

export function LiveChart({
  frame,
  overlays,
  epoch,
  verifiedBars = [],
}: {
  frame: SpxStateFrame | null;
  overlays: OverlayToggles;
  epoch?: string | null;
  verifiedBars?: readonly OhlcvBarV2[];
}) {
  const providerRef = useRef<string | null>(null);
  const [timeframe, setTimeframe] = useState('5');
  const [hoveredStart, setHoveredStart] = useState<number | null>(null);
  const [indicatorQuery, setIndicatorQuery] = useState('');
  const [indicatorOpen, setIndicatorOpen] = useState(false);
  const [indicatorIds, setIndicatorIds] = useState<{ id: string; name: string; length: number }[]>([]);
  const [indicatorSupport, setIndicatorSupport] = useState<string[] | null>(null);
  const [indicatorLength, setIndicatorLength] = useState('9');
  const [indicatorError, setIndicatorError] = useState<string | null>(null);
  const [readyBars, setReadyBars] = useState<readonly OhlcvBarV2[] | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Vela | null>(null);
  const loadVersionRef = useRef(0);
  const loadPendingRef = useRef(false);
  const loadFailedRef = useRef(false);
  const pausedVisibilityRef = useRef(new Map<string, boolean>());
  const processedBarsRef = useRef<readonly OhlcvBarV2[]>(verifiedBars);
  const feedRef = useRef(createBridgeFeed());
  const drawnRef = useRef<string[]>([]);
  const overlaysRef = useRef(overlays);
  const lastEpochRef = useRef<string | null>(epoch ?? null);
  const hasSeededHistoryRef = useRef(false);
  const savedRangeRef = useRef<ReturnType<Vela['getVisibleRange']>>(null);
  overlaysRef.current = overlays;

  useEffect(() => {
    const host = hostRef.current;
    const feed = feedRef.current;
    if (!host) return;
    registerBridgeLevels();
    const provider = `ceresbridge${++nextBridgeChartId}`;
    providerRef.current = provider;
    const chart = new Vela(host, {
      symbol: `${provider}:SPX`,
      timeframe: '5',
      session: 'extended',
      bars: 240,
      live: true,
      theme: THEME,
      upColor: THEME.upColor,
      downColor: THEME.downColor,
      nativeBackend: 'webgl2',
      priceStyle: 'candles',
      currentPriceLine: false,
      drawings: true,
      freePan: true,
      animations: { liveBar: false, pan: false },
      visibleRange: '1D',
    });
    chart.renderer.set({
      timezone: 'America/New_York',
      currentPriceLine: false,
      priceLabel: false,
      candleVisible: false,
    });
    chartRef.current = chart;
    chart.data.registerProvider(provider, feed);
    chart.drawings.setClearOnSymbolChange(true);
    chart.addNativeIndicator(LEVEL_LAYER);
    let alive = true;
    const stopIndicatorError = chart.on('indicator:error', () => {
      if (alive) setIndicatorError('Indicator could not be displayed.');
    });
    const markHistoryUnavailable = () => {
      if (!alive) return;
      loadFailedRef.current = true;
      setReadyBars(null);
      setIndicatorError('Chart history is unavailable.');
    };
    const stopUnavailable = chart.on('data:unavailable', markHistoryUnavailable);
    const stopUnresolved = chart.on('data:unresolved', markHistoryUnavailable);
    void chart.ready().then(() => alive ? chart.availableNativeIndicators() : []).then(rows => {
      if (alive) setIndicatorSupport(rows.filter(row => row.supported).map(row => row.type));
    }).catch(() => { if (alive) setIndicatorSupport([]); });
    let resizeRange: ReturnType<Vela['getVisibleRange']> = null;
    let resizeFrame: number | null = null;
    const rememberRange = () => { resizeRange ??= chart.getVisibleRange(); };
    window.addEventListener('ceres:layout-change', rememberRange);
    window.addEventListener('resize', rememberRange);
    const observer = new ResizeObserver(() => {
      rememberRange();
      chart.resize();
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = null;
        if (!alive) return;
        chart.resize();
        if (resizeRange) {
          // Vela returns fully visible bar centers. A small edge allowance
          // prevents ceil/floor rounding from dropping a bar on each resize.
          chart.setVisibleRange({ from: resizeRange.from - 1, to: resizeRange.to + 1 });
        }
        resizeRange = null;
      });
    });
    const stopCrosshair = chart.renderer.onCrosshairMove((event) => {
      const time = event.ohlc?.time;
      setHoveredStart(typeof time === 'number' && Number.isFinite(time) ? time : null);
    });
    observer.observe(host);
    return () => {
      alive = false;
      loadVersionRef.current += 1;
      loadPendingRef.current = false;
      stopIndicatorError();
      stopUnavailable();
      stopUnresolved();
      stopCrosshair();
      observer.disconnect();
      window.removeEventListener('ceres:layout-change', rememberRange);
      window.removeEventListener('resize', rememberRange);
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      setBridgeLevels([]);
      feed.reset();
      drawnRef.current = [];
      chart.destroy();
      chartRef.current = null;
      providerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const nextEpoch = epoch ?? null;
    if (lastEpochRef.current !== nextEpoch) {
      feedRef.current.reset();
      loadVersionRef.current += 1;
      loadPendingRef.current = false;
      loadFailedRef.current = false;
      setReadyBars(null);
      hasSeededHistoryRef.current = false;
      savedRangeRef.current = null;
      setBridgeLevels([]);
      drawnRef.current = [];
    }
    lastEpochRef.current = nextEpoch;
  }, [epoch]);

  const chartDataReady = frame != null && readyBars === verifiedBars && lastEpochRef.current === (epoch ?? null);
  const indicatorInputsReady = chartDataReady && verifiedBars.length > 0;
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const showCandles = chartDataReady && (hasAdmittedChartPrice(frame) || verifiedBars.length > 0);
    chart.renderer.set({ currentPriceLine: showCandles, priceLabel: showCandles, candleVisible: showCandles });
    const ownedIds = new Set(indicatorIds.map(item => item.id));
    for (const id of pausedVisibilityRef.current.keys()) {
      if (!ownedIds.has(id)) pausedVisibilityRef.current.delete(id);
    }
    for (const item of indicatorIds) {
      const handle = chart.indicators().find(candidate => candidate.id === item.id);
      if (!handle) continue;
      const canShow = indicatorInputsReady && verifiedBars.length >= item.length;
      if (!canShow && !pausedVisibilityRef.current.has(item.id)) {
        pausedVisibilityRef.current.set(item.id, handle.visible);
        handle.setVisible(false);
      } else if (canShow && pausedVisibilityRef.current.has(item.id)) {
        const previouslyVisible = pausedVisibilityRef.current.get(item.id);
        pausedVisibilityRef.current.delete(item.id);
        if (previouslyVisible) handle.setVisible(true);
      }
    }
  }, [chartDataReady, epoch, frame, indicatorIds, indicatorInputsReady, verifiedBars]);

  useEffect(() => {
    setBridgeLevels(selectedLevels(frame, overlays));
    const mapped: OHLCV[] = [];
    for (const bar of verifiedBars) {
      const time = nsToMs(bar.start_time_utc);
      const open = displayPrice(bar.open);
      const high = displayPrice(bar.high);
      const low = displayPrice(bar.low);
      const close = displayPrice(bar.close);
      const volume = displayPrice(bar.volume) ?? 0;
      if (
        Number.isFinite(time) &&
        open != null &&
        high != null &&
        low != null &&
        close != null
      ) {
        mapped.push({ time, open, high, low, close, volume });
      }
    }
    const firstBar = verifiedBars[0];
    const durationMs = firstBar ? nsToMs(firstBar.end_time_utc) - nsToMs(firstBar.start_time_utc) : 300_000;
    const receivedNewHistory = verifiedBars !== processedBarsRef.current;
    const seededChanged = feedRef.current.seedVerifiedBars(mapped, durationMs);
    processedBarsRef.current = mapped.length === verifiedBars.length ? verifiedBars : [];
    const admittedPrice = hasAdmittedChartPrice(frame);
    if (admittedPrice && frame) {
      const price = displayPrice(frame.spx_price);
      const when = nsToMs(frame.as_of_utc);
      if (price != null) feedRef.current.push(price, when);
    }
    if ((seededChanged || (loadFailedRef.current && receivedNewHistory && mapped.length > 0)) && chartRef.current) {
      if (mapped.length === 0 && hasSeededHistoryRef.current) {
        savedRangeRef.current = chartRef.current.getVisibleRange();
      }
      const previousRange = mapped.length > 0
        ? (hasSeededHistoryRef.current ? chartRef.current.getVisibleRange() : savedRangeRef.current)
        : null;
      const initialRange = mapped.length > 0
        ? { from: mapped[0]!.time, to: mapped[mapped.length - 1]!.time + durationMs * 2 }
        : undefined;
      hasSeededHistoryRef.current = mapped.length > 0;
      if (mapped.length > 0) savedRangeRef.current = null;
      const chart = chartRef.current;
      const loadVersion = ++loadVersionRef.current;
      loadPendingRef.current = true;
      loadFailedRef.current = false;
      setReadyBars(null);
      void chart.setMarket({
        symbol: `${providerRef.current}:SPX`, timeframe, force: true,
        visibleRange: previousRange ?? initialRange,
      }).then(() => {
        if (chartRef.current !== chart || loadVersionRef.current !== loadVersion) return;
        loadPendingRef.current = false;
        if (loadFailedRef.current) return;
        setReadyBars(processedBarsRef.current);
      }).catch(() => {
        if (chartRef.current !== chart || loadVersionRef.current !== loadVersion) return;
        loadPendingRef.current = false;
        loadFailedRef.current = true;
        setIndicatorError('Chart history could not be refreshed.');
      });
    } else if (!loadPendingRef.current && !loadFailedRef.current) {
      setReadyBars(processedBarsRef.current);
    }
  }, [frame, overlays, verifiedBars, timeframe]);

  useEffect(() => {
    if (overlays.drawings) return;
    const chart = chartRef.current;
    if (!chart) return;
    for (const id of drawnRef.current) chart.drawings.remove(id);
    drawnRef.current = [];
  }, [overlays.drawings]);

  useEffect(() => {
    return onChartCommand((command) => {
      const chart = chartRef.current;
      if (!chart) return;
      if (command.command === 'clear_drawings') {
        for (const id of drawnRef.current) chart.drawings.remove(id);
        drawnRef.current = [];
        return;
      }
      if (!overlaysRef.current.drawings) return;
      const price = displayPrice(command.price);
      if (price == null) return;
      const drawing = chart.drawings.add('hline', {
        anchors: [{ time: Date.now(), price }],
        text: { value: command.label ?? command.price, size: 'small', hAlign: 'right', vAlign: 'center' },
        style: { lineColor: '#79d2ff', lineWidth: 1, lineStyle: 'dashed' },
      });
      if (drawing) drawnRef.current.push(drawing.id);
    });
  }, []);

  const hasVerified = verifiedBars.length > 0;
  const admittedNow = hasAdmittedChartPrice(frame);
  const lastVerifiedMs = hasVerified ? nsToMs(verifiedBars[verifiedBars.length - 1]!.end_time_utc) : null;
  const hasLiveTail =
    hasVerified &&
    admittedNow &&
    frame != null &&
    lastVerifiedMs != null &&
    Math.floor(nsToMs(frame.as_of_utc) / 60_000) * 60_000 >= lastVerifiedMs;
  const provenanceNote = !admittedNow && !hasVerified
    ? WITHHELD_CANDLES_NOTE
    : hasVerified && hasLiveTail
      ? MIXED_CANDLES_NOTE
      : hasVerified
        ? VERIFIED_OHLCV_NOTE
        : ASSEMBLED_CANDLES_NOTE;
  const provenanceClass = hasVerified && !hasLiveTail ? 'candle-provenance verified' : 'candle-provenance';
  const hoveredBar = !chartDataReady || hoveredStart == null ? undefined : verifiedBars.find(bar => nsToMs(bar.start_time_utc) === hoveredStart);
  const hoverTime = hoveredBar ? new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(hoveredStart!)) : null;

  return (
    <div className="live-chart-wrap">
      <div className="chart-controls" aria-label="Chart timeframe"><strong>SPX</strong>{[['5', '5m'], ['15', '15m'], ['60', '1h'], ['1D', '1D']].map(([value, label]) => <button key={value} type="button" disabled={value !== '5'} title={value !== '5' ? 'Verified aggregation is not available' : undefined} aria-pressed={timeframe === value} onClick={() => { setTimeframe(value); void chartRef.current?.setMarket({ timeframe: value }); }}>{label}</button>)}<button type="button" disabled={!chartDataReady || verifiedBars.length === 0} onClick={() => {
        const first = verifiedBars[0];
        const last = verifiedBars[verifiedBars.length - 1];
        if (!first || !last) return;
        const duration = nsToMs(last.end_time_utc) - nsToMs(last.start_time_utc);
        chartRef.current?.setVisibleRange({ from: nsToMs(first.start_time_utc), to: nsToMs(last.end_time_utc) + duration });
      }}>Reset view</button><span className="hint">Other timeframes unavailable until aggregation is verified</span></div>
      <div className="indicator-toolbar">
        <button type="button" aria-expanded={indicatorOpen} onClick={() => setIndicatorOpen(v => !v)}>Indicators</button>
        {indicatorOpen && <div className="indicator-popover">
          <label htmlFor="indicator-search">Search indicators</label>
          <input id="indicator-search" value={indicatorQuery} onChange={e => setIndicatorQuery(e.target.value)} placeholder="Search" />
          <label htmlFor="indicator-length">Period (2–250 bars)</label>
          <input id="indicator-length" type="number" min="2" max="250" step="1" value={indicatorLength} onChange={e => setIndicatorLength(e.target.value)} />
          <p className="hint">Visual previews use chart candles, including any price-assembled tail. They are not verified signals.</p>
          {([['ema', 'Exponential moving average', 'EMA'], ['sma', 'Simple moving average', 'SMA']] as const)
            .filter(([type, title, short]) => `${type} ${title} ${short}`.toLowerCase().includes(indicatorQuery.toLowerCase().trim()))
            .map(([type, title, short]) => {
              const length = Number(indicatorLength);
              const validLength = /^\d+$/.test(indicatorLength) && Number.isInteger(length) && length >= 2 && length <= 250;
              const supported = indicatorSupport?.includes(type) ?? false;
              const enoughBars = validLength && verifiedBars.length >= length;
              return <div className="indicator-choice" key={type}>
                <span>{title}</span>
                <button type="button" disabled={!indicatorInputsReady || !supported || !enoughBars} onClick={() => {
                  try {
                    const handle = chartRef.current?.addNativeIndicator(type, { inputs: { length } });
                    if (handle) { setIndicatorError(null); setIndicatorIds(ids => [...ids, { id: handle.id, name: short, length }]); }
                  } catch { setIndicatorError('Indicator could not be displayed.'); }
                }}>Add {short}</button>
                {!supported && <small>{indicatorSupport === null ? 'Checking support…' : 'Unavailable for this chart'}</small>}
              </div>;
            })}
          <p className="hint">The period requires that many verified bars. Volume, VWAP and additional indicators are unavailable.</p>
          {indicatorError && <p role="alert">{indicatorError}</p>}
          {indicatorIds.length > 0 && !indicatorInputsReady && <p className="hint">Indicator previews are paused until current verified history is ready.</p>}
          {indicatorIds.map(item => <button key={item.id} type="button" onClick={() => {
            chartRef.current?.indicators().find(handle => handle.id === item.id)?.remove();
            setIndicatorIds(ids => ids.filter(row => row.id !== item.id));
          }}>Remove {item.name} ({item.length})</button>)}
        </div>}
      </div>
      <p className={provenanceClass}>{provenanceNote}</p>
      <div className="candle-readout" aria-label="Verified candle details">
        {hoveredBar ? <><span>{hoverTime} ET · bar start</span><span>O {hoveredBar.open}</span><span>H {hoveredBar.high}</span><span>L {hoveredBar.low}</span><span>C {hoveredBar.close}</span></> : <span>Move over a verified candle for OHLC details.</span>}
      </div>
      <div ref={hostRef} className="vela-host" />
    </div>
  );
}
