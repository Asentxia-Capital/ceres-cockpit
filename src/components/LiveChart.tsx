import { drawingTypes } from '@luxalgo/vela/plugin';
import { ChartLibrary, type ManualDrawing } from './ChartLibrary';
import { indicatorUnavailable, parsePeriod, type IndicatorSelection } from '../chart/capabilities';
import { resolveAdmittedLevel } from '../chart/assistant';
import type { ChartCommand } from '../chart/commands';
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
  onEvidenceReady,
}: {
  frame: SpxStateFrame | null;
  overlays: OverlayToggles;
  epoch?: string | null;
  verifiedBars?: readonly OhlcvBarV2[];
  onEvidenceReady?: (value: { frame: SpxStateFrame | null; ready: boolean }) => void;
}) {
  const providerRef = useRef<string | null>(null);
  const [timeframe, setTimeframe] = useState('5');
  const [hoveredStart, setHoveredStart] = useState<number | null>(null);
  const [indicatorIds, setIndicatorIds] = useState<IndicatorSelection[]>([]);
  const [indicatorSupport, setIndicatorSupport] = useState<string[] | null>(null);
  const [drawingSupport, setDrawingSupport] = useState<string[]>([]);
  const [drawingTool, setDrawingTool] = useState<string | null>(null);
  const [manualDrawings, setManualDrawings] = useState<ManualDrawing[]>([]);
  const [assistantCommand, setAssistantCommand] = useState<ChartCommand | null>(null);
  const [indicatorError, setIndicatorError] = useState<string | null>(null);
  const [readyBars, setReadyBars] = useState<readonly OhlcvBarV2[] | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Vela | null>(null);
  const loadVersionRef = useRef(0);
  const loadPendingRef = useRef(false);
  const loadFailedRef = useRef(false);
  const processedBarsRef = useRef<readonly OhlcvBarV2[]>(verifiedBars);
  const feedRef = useRef(createBridgeFeed());
  const authorityRef = useRef({ frame, ready: false });
  const selectionsRef = useRef(indicatorIds);
  const reconcilingRef = useRef(false);
  selectionsRef.current = indicatorIds;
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
    setDrawingSupport(chart.drawings.supported ? drawingTypes().map(item => item.type) : []);
    const refreshDrawings = () => { if (alive) setManualDrawings(chart.drawings.all().map(item => ({ id: item.id, type: item.type, color: typeof item.style.lineColor === 'string' ? item.style.lineColor : '#79d2ff', width: item.style.lineWidth ?? 1, locked: item.locked ?? false, label: item.text?.value ?? '' }))); };
    const stopDrawings = [chart.on('drawing:created', refreshDrawings), chart.on('drawing:edited', refreshDrawings), chart.on('drawing:removed', refreshDrawings), chart.on('drawing:history', refreshDrawings), chart.on('drawing:replaced', refreshDrawings), chart.on('drawing:tool', event => { if (alive) setDrawingTool(event.type); })];

    const stopVisibility = chart.on('indicator:visibility', event => {
      if (reconcilingRef.current || !selectionsRef.current.some(item => item.id === event.id && item.visible !== event.visible)) return;
      const next = selectionsRef.current.map(item => item.id === event.id ? { ...item, visible: event.visible } : item); selectionsRef.current = next; setIndicatorIds(next);
    });
    const stopRemoved = chart.on('indicator:removed', event => {
      if (!selectionsRef.current.some(item => item.id === event.id)) return;
      const next = selectionsRef.current.filter(item => item.id !== event.id); selectionsRef.current = next; setIndicatorIds(next);
    });
    const stopInputs = chart.on('indicator:inputs', event => {
      if (reconcilingRef.current) return;
      const item = selectionsRef.current.find(item => item.id === event.id), handle = chart.indicators().find(item => item.id === event.id);
      if (!item || !handle) return;
      const length = parsePeriod(String(handle.inputValues().length));
      if (length === null) {
        reconcilingRef.current = true;
        try { handle.setInputs({ length: item.length }); } finally { reconcilingRef.current = false; }
        setIndicatorError('Use a whole indicator period from 2 to 250.'); return;
      }
      if (length !== item.length) { const next = selectionsRef.current.map(row => row.id === item.id ? { ...row, length } : row); selectionsRef.current = next; setIndicatorIds(next); }
    });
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
      stopVisibility(); stopRemoved(); stopInputs();
      for (const stop of stopDrawings) stop();
      stopUnavailable();
      stopUnresolved();
      stopCrosshair();
      observer.disconnect();
      window.removeEventListener('ceres:layout-change', rememberRange);
      window.removeEventListener('resize', rememberRange);
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      setBridgeLevels([]);
      feed.reset();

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

    }
    lastEpochRef.current = nextEpoch;
  }, [epoch]);

  const chartDataReady = frame != null && readyBars === verifiedBars && lastEpochRef.current === (epoch ?? null);
  const indicatorInputsReady = chartDataReady && verifiedBars.length > 0;
  useLayoutEffect(() => { onEvidenceReady?.({ frame, ready: indicatorInputsReady }); }, [frame, indicatorInputsReady, onEvidenceReady]);
  useEffect(() => () => { onEvidenceReady?.({ frame: null, ready: false }); }, [onEvidenceReady]);
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const showCandles = chartDataReady && (hasAdmittedChartPrice(frame) || verifiedBars.length > 0);
    chart.renderer.set({ currentPriceLine: showCandles, priceLabel: showCandles, candleVisible: showCandles });
    authorityRef.current = { frame, ready: indicatorInputsReady };
    if (!chartDataReady) chart.drawings.setTool(null);
    reconcilingRef.current = true;
    try { for (const item of indicatorIds) {
      const handle = chart.indicators().find(candidate => candidate.id === item.id);
      if (handle) handle.setVisible(indicatorInputsReady && verifiedBars.length >= item.length && item.visible);
    } } finally { reconcilingRef.current = false; }
  }, [chartDataReady, epoch, frame, indicatorIds, indicatorInputsReady, verifiedBars]);

  useEffect(() => {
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

  useLayoutEffect(() => {
    const line = assistantCommand ? resolveAdmittedLevel(assistantCommand, frame) : null;
    setBridgeLevels([...selectedLevels(frame, overlays), ...(line && indicatorInputsReady && overlays.drawings ? [line] : [])]);
  }, [frame, overlays, indicatorInputsReady, assistantCommand]);

  useEffect(() => onChartCommand(command => {
    if (command.command === 'clear_drawings') { setAssistantCommand(null); return; }
    const current = authorityRef.current;
    if (current.ready && overlaysRef.current.drawings && resolveAdmittedLevel(command, current.frame)) setAssistantCommand(command);
  }), []);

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
      <ChartLibrary support={indicatorSupport} ready={indicatorInputsReady} bars={verifiedBars.length} indicators={indicatorIds} error={indicatorError}
        add={(type, length) => {
          if (selectionsRef.current.length >= 8 || indicatorUnavailable(type, indicatorSupport, indicatorInputsReady, verifiedBars.length, length)) return;
          try {
            const handle = chartRef.current?.addNativeIndicator(type, { inputs: { length } });
            if (handle) { const next = [...selectionsRef.current, { id: handle.id, type, name: type.toUpperCase(), length, visible: true }]; selectionsRef.current = next; setIndicatorIds(next); setIndicatorError(null); }
          } catch { setIndicatorError('Indicator could not be displayed.'); }
        }}
        update={(id, changes) => {
          const item = selectionsRef.current.find(row => row.id === id);
          if (!item) return;
          if (changes.length !== undefined && indicatorUnavailable(item.type, indicatorSupport, indicatorInputsReady, verifiedBars.length, changes.length)) return;
          try { const handle = chartRef.current?.indicators().find(row => row.id === id); if (!handle) return;
            if (changes.length !== undefined) handle.setInputs({ length: changes.length });
            const next = selectionsRef.current.map(row => row.id === id ? { ...row, ...changes } : row); selectionsRef.current = next; setIndicatorIds(next); setIndicatorError(null);
          } catch { setIndicatorError('Indicator settings could not be applied.'); }
        }}
        remove={id => { chartRef.current?.indicators().find(handle => handle.id === id)?.remove(); const next = selectionsRef.current.filter(row => row.id !== id); selectionsRef.current = next; setIndicatorIds(next); }}
        drawingSupport={drawingSupport} tool={drawingTool} setTool={tool => { if (tool === null || indicatorInputsReady) chartRef.current?.drawings.setTool(tool); }} drawings={manualDrawings}
        drawingAction={(action, id) => { const chart = chartRef.current; if (!chart) return; if (action === 'remove' && id) chart.drawings.remove(id); else if (indicatorInputsReady) { if (action === 'undo') chart.drawings.undo(); else if (action === 'redo') chart.drawings.redo(); } }} configureDrawing={(id, values) => {
          if (!indicatorInputsReady || values.label.length > 80 || !/^#[0-9a-f]{6}$/i.test(values.color) || !Number.isInteger(values.width) || values.width < 1 || values.width > 4) return;
          const chart = chartRef.current, drawing = chart?.drawings.all().find(item => item.id === id);
          if (chart && drawing) chart.drawings.update(id, { style: { ...drawing.style, lineColor: values.color, lineWidth: values.width }, locked: values.locked, text: { size: 'small', hAlign: 'right', vAlign: 'center', ...drawing.text, value: values.label } });
        }} />
      <p className={provenanceClass}>{provenanceNote}</p>
      <div className="candle-readout" aria-label="Verified candle details">
        {hoveredBar ? <><span>{hoverTime} ET · bar start</span><span>O {hoveredBar.open}</span><span>H {hoveredBar.high}</span><span>L {hoveredBar.low}</span><span>C {hoveredBar.close}</span></> : <span>Move over a verified candle for OHLC details.</span>}
      </div>
      <div ref={hostRef} className="vela-host" style={{ visibility: chartDataReady ? 'visible' : 'hidden' }} />
    </div>
  );
}
