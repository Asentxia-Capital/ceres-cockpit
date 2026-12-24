import { useEffect, useRef, useState } from 'react';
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
  const [indicatorQuery, setIndicatorQuery] = useState('');
  const [indicatorOpen, setIndicatorOpen] = useState(false);
  const [indicatorIds, setIndicatorIds] = useState<string[]>([]);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Vela | null>(null);
  const feedRef = useRef(createBridgeFeed());
  const drawnRef = useRef<string[]>([]);
  const overlaysRef = useRef(overlays);
  const lastEpochRef = useRef<string | null>(epoch ?? null);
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
      animations: { liveBar: false, pan: false },
      visibleRange: '1D',
    });
    chart.renderer.set({
      currentPriceLine: false,
      priceLabel: false,
      candleVisible: false,
    });
    chartRef.current = chart;
    chart.data.registerProvider(provider, feed);
    chart.drawings.setClearOnSymbolChange(true);
    chart.addNativeIndicator(LEVEL_LAYER);
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(host);
    return () => {
      observer.disconnect();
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
      setBridgeLevels([]);
      drawnRef.current = [];
    }
    lastEpochRef.current = nextEpoch;
  }, [epoch]);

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
    const seededChanged = feedRef.current.seedVerifiedBars(mapped, durationMs);
    const admittedPrice = hasAdmittedChartPrice(frame);
    if (admittedPrice && frame) {
      const price = displayPrice(frame.spx_price);
      const when = nsToMs(frame.as_of_utc);
      if (price != null) feedRef.current.push(price, when);
    }
    const hasChartData = admittedPrice || mapped.length > 0;
    if (seededChanged && chartRef.current) {
      void chartRef.current.setMarket({
        symbol: `${providerRef.current}:SPX`, timeframe, force: true,
        visibleRange: mapped.length > 0
          ? { from: mapped[0]!.time, to: mapped[mapped.length - 1]!.time + durationMs * 2 }
          : undefined,
      });
    }
    chartRef.current?.renderer.set({
      currentPriceLine: hasChartData,
      priceLabel: hasChartData,
      candleVisible: hasChartData,
    });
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

  return (
    <div className="live-chart-wrap">
      <div className="chart-controls" aria-label="Chart timeframe"><strong>SPX</strong>{[['5', '5m'], ['15', '15m'], ['60', '1h'], ['1D', '1D']].map(([value, label]) => <button key={value} type="button" disabled={value !== '5'} title={value !== '5' ? 'Verified aggregation is not available' : undefined} aria-pressed={timeframe === value} onClick={() => { setTimeframe(value); void chartRef.current?.setMarket({ timeframe: value }); }}>{label}</button>)}<span className="hint">Other timeframes unavailable until aggregation is verified</span></div>
      <div className="indicator-toolbar"><button type="button" aria-expanded={indicatorOpen} onClick={() => setIndicatorOpen(v => !v)}>Indicators</button>{indicatorOpen && <div className="indicator-popover"><label htmlFor="indicator-search">Search indicators</label><input id="indicator-search" value={indicatorQuery} onChange={e => setIndicatorQuery(e.target.value)} placeholder="Search" /><p className="hint">Visual previews use admitted bars. They are not verified signals.</p>{'exponential moving average ema'.includes(indicatorQuery.toLowerCase().trim()) && <button type="button" disabled={!frame || verifiedBars.length === 0} onClick={() => { const handle = chartRef.current?.addNativeIndicator('ema', { inputs: { length: 21 } }); if (handle) setIndicatorIds(ids => [...ids, handle.id]); }}>Add EMA (21)</button>}<p className="hint">Volume, VWAP and additional indicators require verified inputs and are unavailable.</p>{indicatorIds.map(id => <button key={id} type="button" onClick={() => { chartRef.current?.indicators().find(handle => handle.id === id)?.remove(); setIndicatorIds(ids => ids.filter(item => item !== id)); }}>Remove EMA</button>)}</div>}</div>
      <p className={provenanceClass}>{provenanceNote}</p>
      <div ref={hostRef} className="vela-host" />
    </div>
  );
}
