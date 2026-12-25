import { useEffect, useRef, useState } from 'react';
import { Vela, type DataProvider, type OHLCV } from '@luxalgo/vela';
import { decodePreview, type PreviewStatus, type PreviewView } from '../preview/protocol';

const URL = '/v2/preview/spx';
const SECOND = 1_000;
const REQUEST_TIMEOUT = 2_500;

interface Lease {
  view: PreviewView;
  deadline: number;
}

function useSpxPreview() {
  const [status, setStatus] = useState<PreviewStatus>('warming');
  const [lease, setLease] = useState<Lease | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let sequence = 0;
    let sequenceDeadline = 0;
    let invalidated = false;
    const clear = (next: PreviewStatus) => {
      invalidated = sequence > 0;
      setLease(null);
      setStatus(next);
    };

    const check = async () => {
      if (stopped || controller || document.hidden) return;
      const request = new AbortController();
      controller = request;
      const started = performance.now();
      const abort = setTimeout(() => request.abort(), REQUEST_TIMEOUT);
      try {
        const response = await fetch(URL, {
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          signal: request.signal,
        });
        if (stopped || request.signal.aborted) return;
        if (!response.ok) {
          clear(response.status === 403 ? 'auth-required' : 'unavailable');
          return;
        }
        const body: unknown = await response.json();
        if (stopped || request.signal.aborted || document.hidden) return;
        if (typeof body === 'object' && body !== null && 'status' in body && body.status === 'warming') {
          clear('warming');
          return;
        }
        const observed = Date.now();
        const view = decodePreview(body, observed);
        if (view.sequence < sequence || (invalidated && view.sequence <= sequence)) {
          clear('unavailable');
          return;
        }
        const candidateDeadline = started + view.expiresMs - observed;
        const deadline = view.sequence === sequence ? Math.min(sequenceDeadline, candidateDeadline) : candidateDeadline;
        if (deadline <= performance.now()) {
          clear('unavailable');
          return;
        }
        sequence = view.sequence;
        sequenceDeadline = deadline;
        invalidated = false;
        setNow(observed);
        setLease({ view, deadline });
        setStatus('ready');
      } catch {
        if (!stopped) clear('unavailable');
      } finally {
        clearTimeout(abort);
        if (controller === request) controller = undefined;
        if (!stopped && !document.hidden) timer = setTimeout(() => void check(), SECOND);
      }
    };

    const forget = () => {
      controller?.abort();
      if (timer !== undefined) clearTimeout(timer);
      clear('unavailable');
    };
    const resume = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (!controller) void check();
    };
    const visibility = () => {
      if (document.hidden) forget();
      else resume();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('offline', forget);
    window.addEventListener('online', resume);
    const freshness = setInterval(() => setNow(Date.now()), 200);
    if (!document.hidden) void check();
    return () => {
      stopped = true;
      controller?.abort();
      if (timer !== undefined) clearTimeout(timer);
      clearInterval(freshness);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('offline', forget);
      window.removeEventListener('online', resume);
    };
  }, []);

  const view = lease && now < lease.view.expiresMs && performance.now() < lease.deadline ? lease.view : null;
  return { status: status === 'ready' && view === null ? 'unavailable' : status, view, now };
}

function previewProvider(initial: OHLCV[]) {
  let rows = initial;
  const watchers = new Set<(row: OHLCV) => void>();
  const provider: DataProvider = {
    info: () => ({
      name: 'spx-preview',
      displayName: 'CERES SPX preview',
      requiresApiKey: false,
      supportedTimeframes: ['5'],
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
    }),
    async listSymbols() {
      return [{ ticker: 'SPX', description: 'S&P 500 cash index', type: 'index' }];
    },
    async getSymbolInfo() {
      return {
        ticker: 'SPX',
        description: 'S&P 500 cash index',
        type: 'index',
        timezone: 'America/New_York',
        volume: false,
        ohlc: true,
        timeframes: { finest: '5', default: '5', list: ['5'] },
      };
    },
    async getBars(_symbol, _timeframe, range) {
      const end = range.to ?? Infinity;
      const start = range.from ?? -Infinity;
      const selection = rows.filter((item) => start <= item.time && item.time <= end);
      return range.limit === undefined ? selection : selection.slice(-range.limit);
    },
    subscribe(_symbol, _timeframe, watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    configure() {},
  };
  return {
    provider,
    update(next: OHLCV[]) {
      const old = rows.at(-1);
      rows = next;
      if (old && (next.at(-1)?.time ?? -1) < old.time) return false;
      for (const row of next) {
        if (!old || row.time >= old.time) {
          for (const watcher of watchers) watcher(row);
        }
      }
      return true;
    },
  };
}

let previewId = 0;
function PreviewChart({ bars }: { bars: OHLCV[] }) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef(bars);
  const live = useRef<{
    chart: Vela;
    symbol: string;
    feed: ReturnType<typeof previewProvider>;
  } | null>(null);
  const [hover, setHover] = useState<OHLCV | null>(null);
  const [chartError, setChartError] = useState(false);
  current.current = bars;

  useEffect(() => {
    if (!host.current) return;
    const element = host.current;
    const provider = 'cerespreview' + ++previewId;
    const symbol = provider + ':SPX';
    const feed = previewProvider(current.current);
    let chart: Vela;
    try {
      chart = new Vela(element, {
        symbol,
        timeframe: '5',
        session: 'extended',
        bars: 120,
        live: true,
        nativeBackend: 'webgl2',
        priceStyle: 'candles',
        currentPriceLine: false,
        drawings: false,
        freePan: true,
        visibleRange: '1D',
        animations: { liveBar: false, pan: false },
        theme: {
          background: '#0b0f16',
          textColor: '#d5deea',
          gridColor: '#1a2333',
          borderColor: '#2a3548',
          upColor: '#3ddc97',
          downColor: '#ff5c74',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        },
      });
    } catch {
      setChartError(true);
      return;
    }
    chart.renderer.set({ timezone: 'America/New_York', priceLabel: false });
    chart.data.registerProvider(provider, feed.provider);
    live.current = { chart, symbol, feed };
    let active = true;
    const stopCrosshair = chart.renderer.onCrosshairMove((event) => {
      setHover(event.ohlc ? current.current.find((row) => row.time === event.ohlc?.time) ?? null : null);
    });
    const unavailable = () => { if (active) setChartError(true); };
    const stopUnavailable = chart.on('data:unavailable', unavailable);
    const stopUnresolved = chart.on('data:unresolved', unavailable);
    const first = current.current[0];
    const last = current.current.at(-1);
    const range = first && last ? { from: first.time, to: last.time + 600_000 } : undefined;
    void chart.setMarket({ symbol, timeframe: '5', force: true, visibleRange: range }).catch(unavailable);
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(element);
    return () => {
      active = false;
      live.current = null;
      resize.disconnect();
      stopCrosshair();
      stopUnresolved();
      stopUnavailable();
      chart.destroy();
    };
  }, []);

  useEffect(() => {
    const active = live.current;
    if (active && !active.feed.update(bars)) {
      void active.chart.setMarket({
        symbol: active.symbol, timeframe: '5', force: true,
        visibleRange: active.chart.getVisibleRange() ?? undefined,
      }).catch(() => { if (live.current === active) setChartError(true); });
    }
  }, [bars]);

  return (
    <div className="live-chart-wrap">
      <div className="chart-controls">
        <strong>SPX · 5m</strong>
        <button type="button" onClick={() => {
          const first = bars[0];
          const last = bars.at(-1);
          if (first && last) live.current?.chart.setVisibleRange({ from: first.time, to: last.time + 600_000 });
        }}>Fit session</button>
        <output aria-label="SPX preview candle details">
          {hover ? 'O ' + hover.open + ' H ' + hover.high + ' L ' + hover.low + ' C ' + hover.close : 'Move the crosshair to inspect a candle'}
        </output>
      </div>
      {chartError && <p className="fail-banner" role="alert">SPX chart could not render.</p>}
      <div className="vela-host" ref={host} aria-label="SPX preview chart" hidden={chartError} />
    </div>
  );
}

export function SpxPreviewDesk() {
  const { status, view, now } = useSpxPreview();
  const age = view ? Math.max(0, (now - view.quoteMs) / SECOND) : null;
  const info = status === 'auth-required'
    ? 'Open the private login link printed in your terminal.'
    : status === 'warming'
    ? 'Waiting for fresh quotes and candle checks.'
    : 'SPX preview unavailable. Candles have been cleared.';
  return (
    <div className="live-desk focus-mode left-shut right-shut">
      <header className="live-top">
        <div className="brand"><i className="mark" /><strong>CERES</strong><span>× Vela</span></div>
        <span>SPX Preview</span>
        <a className="secondary-link" href="/">Back to Desk</a>
      </header>
      <main id="desk-chart" className="live-stage">
        <p className="synthetic-badge">{view?.source === 'synthetic'
          ? 'SYNTHETIC SPX PREVIEW — NOT LIVE'
          : 'PRIVATE SPX PREVIEW · MEMORY ONLY'}</p>
        <div className="desk-summary">
          <div><span className="k">SPX · Cash session</span>
            <strong className="desk-price">{view?.price.toLocaleString('en-US', { minimumFractionDigits: 2 }) ?? '—'}</strong>
          </div>
          <div className="desk-summary-meta">
            {view && <span>{view.source === 'moomoo' ? 'Moomoo desktop' : 'Synthetic fixture'} · Quote age {age?.toFixed(1)}s</span>}
            <span>Preview data · Saved replay unavailable</span>
          </div>
        </div>
        <div className="chart-frame">
          {view && view.bars.length > 0
            ? <PreviewChart bars={view.bars} />
            : <p className="hint" role="status">{view ? 'Waiting for the first candle.' : info}</p>}
        </div>
      </main>
      <footer className="desk-footer"><span>Private chart · Execution disabled</span><span>Chart timezone America/New_York</span></footer>
    </div>
  );
}
