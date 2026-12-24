import { useEffect, useRef, useState } from 'react';
import { Vela, type VelaTheme } from '@luxalgo/vela';
import { AGENT_LAYER, DEFAULT_FLAGS, overlayFps, registerAgentOverlay, setOverlayFlags, type OverlayFlags } from '../chart/agentLayer';
import { ceresProvider } from '../data/provider';
import { TIMEFRAMES, barsForTf } from '../data/symbols';
import { px } from '../format';
import { cockpit, type Snapshot } from '../state/cockpit';

const THEME: VelaTheme = {
  background: '#0b0f16',
  textColor: '#d5deea',
  gridColor: '#1a2333',
  borderColor: '#2a3548',
  upColor: '#3ddc97',
  downColor: '#ff5c74',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

export function ChartPane({ snap }: { snap: Snapshot }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Vela | null>(null);
  const cleanRef = useRef(snap.clean);
  const marketRef = useRef({ symbol: snap.symbol, timeframe: snap.timeframe, session: snap.session });
  cleanRef.current = snap.clean;
  marketRef.current = { symbol: snap.symbol, timeframe: snap.timeframe, session: snap.session };

  const [flags, setFlags] = useState<OverlayFlags>(DEFAULT_FLAGS);
  const [catalog, setCatalog] = useState<{ type: string; title: string }[]>([]);
  const [studies, setStudies] = useState<{ id: string; title: string }[]>([]);
  const [pick, setPick] = useState('ema');
  const [levels, setLevels] = useState<{ id: string; price: number }[]>([]);
  const [levelPx, setLevelPx] = useState('');
  const [fault, setFault] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [whyOpen, setWhyOpen] = useState(false);
  const skipMarket = useRef(true);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    registerAgentOverlay();
    let alive = true;
    const initial = marketRef.current;
    const chart = new Vela(host, {
      symbol: initial.symbol,
      timeframe: initial.timeframe,
      session: initial.session,
      bars: barsForTf(initial.timeframe),
      live: true,
      theme: THEME,
      upColor: THEME.upColor,
      downColor: THEME.downColor,
      nativeBackend: 'webgl2',
      priceStyle: 'candles',
      currentPriceLine: true,
      glow: 0.22,
      // The forming bar still updates from the tape. The glow animation repaints
      // the WebGL scene every frame, which crowds out the overlay stress test.
      animations: { liveBar: false, pan: false },
      drawings: true,
      visibleRange: initial.timeframe === '1D' ? '6M' : '1D',
    });
    chartRef.current = chart;
    chart.data.registerProvider('ceres', ceresProvider);
    chart.drawings.setClearOnSymbolChange(true);
    chart.addNativeIndicator(AGENT_LAYER);

    const refresh = () => {
      if (!alive) return;
      setStudies(
        chart
          .indicators()
          .filter((handle) => handle.nativeType !== AGENT_LAYER)
          .map((handle) => ({ id: handle.id, title: handle.title || handle.nativeType || 'Study' })),
      );
    };
    const offs = [
      chart.on('data:unresolved', (event) => {
        if (alive) setFault(`No mock provider resolved ${event.symbol}`);
      }),
      chart.on('data:unavailable', (event) => {
        if (alive) setFault(`${event.symbol} is not served at ${event.timeframe}`);
      }),
      chart.on('indicator:added', () => {
        if (!alive) return;
        if (cleanRef.current) {
          for (const handle of chart.indicators()) handle.setVisible(false);
        }
        refresh();
      }),
      chart.on('indicator:removed', refresh),
      chart.on('indicator:error', () => {
        if (alive) setFault('An indicator failed to mount');
      }),
    ];
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(host);

    void chart.ready().then(() => {
      if (!alive) return;
      setFault(null);
      chart.addNativeIndicator('ema', { inputs: { length: 21 } });
      chart.addNativeIndicator('vwap');
      void chart.availableNativeIndicators().then((rows) => {
        if (!alive) return;
        const next = rows.filter((row) => row.supported).map((row) => ({ type: row.type, title: row.title }));
        setCatalog(next);
        if (next[0]) setPick((current) => (next.some((row) => row.type === current) ? current : next[0]!.type));
        refresh();
      });
    });

    return () => {
      alive = false;
      observer.disconnect();
      for (const off of offs) off();
      chart.destroy();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (skipMarket.current) {
      skipMarket.current = false;
      return;
    }
    const chart = chartRef.current;
    if (!chart) return;
    setLevels([]);
    void chart.setMarket({
      symbol: snap.symbol,
      timeframe: snap.timeframe,
      session: snap.session,
      bars: barsForTf(snap.timeframe),
      visibleRange: snap.timeframe === '1D' ? '6M' : '1D',
    });
  }, [snap.symbol, snap.timeframe, snap.session]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const handle of chart.indicators()) handle.setVisible(!snap.clean);
  }, [snap.clean]);

  useEffect(() => {
    setOverlayFlags(flags);
  }, [flags]);

  useEffect(() => {
    let frames = 0;
    let stamp = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      frames += 1;
      if (now - stamp >= 500) {
        const page = Math.round((frames * 1000) / (now - stamp));
        const layer = overlayFps();
        setFps(flags.stress && layer > 0 ? layer : page);
        frames = 0;
        stamp = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [flags.stress]);

  function toggle<K extends keyof OverlayFlags>(key: K): void {
    setFlags((current) => ({ ...current, [key]: !current[key] }));
  }

  function addStudy(): void {
    const chart = chartRef.current;
    if (!chart || !pick) return;
    const handle = chart.addNativeIndicator(pick);
    if (cleanRef.current) handle.setVisible(false);
  }

  function removeStudy(id: string): void {
    chartRef.current?.indicators().find((handle) => handle.id === id)?.remove();
  }

  function addLevel(): void {
    const chart = chartRef.current;
    const price = Number(levelPx || snap.analysis.last);
    if (!chart || !Number.isFinite(price)) return;
    const drawing = chart.drawings.add('hline', {
      anchors: [{ time: Date.now(), price }],
      text: { value: px(price), size: 'small', hAlign: 'right', vAlign: 'center' },
      style: { lineColor: '#e4b15a', lineWidth: 1, lineStyle: 'dashed' },
    });
    if (drawing) setLevels((current) => [...current, { id: drawing.id, price }]);
    setLevelPx('');
  }

  return (
    <section className="stage">
      <div className="stage-bar">
        <strong className="sym">{snap.symbol}</strong>
        <div className="tfs">
          {TIMEFRAMES.map((tf) => (
            <button key={tf.id} type="button" className={snap.timeframe === tf.id ? 'pill on' : 'pill'} onClick={() => cockpit.setTimeframe(tf.id)}>
              {tf.label}
            </button>
          ))}
        </div>
        <div className="tfs">
          <button type="button" className={snap.session === 'regular' ? 'pill on' : 'pill'} onClick={() => cockpit.setSession('regular')}>RTH</button>
          <button type="button" className={snap.session === 'extended' ? 'pill on' : 'pill'} onClick={() => cockpit.setSession('extended')}>EXT</button>
        </div>
        <div className="transport">
          <button type="button" onClick={() => cockpit.setPlaying(!snap.playing)}>{snap.playing ? 'Pause' : 'Play'}</button>
          {[1, 2, 4, 8].map((speed) => (
            <button key={speed} type="button" className={snap.speed === speed ? 'pill on' : 'pill'} onClick={() => cockpit.setSpeed(speed)}>
              {speed}×
            </button>
          ))}
        </div>
        <span className={`fps ${flags.stress ? 'hot' : ''}`} title="RequestAnimationFrame rate. Stress test keeps the agent layer painting.">
          <span className="num">{fps}</span> fps
        </span>
      </div>

      <div className="align">
        {snap.alignment.map((cell) => (
          <div key={cell.label} className="cell">
            <span>{cell.label}</span>
            <b className={cell.trend}>{arrow(cell.trend)}</b>
            <b className={cell.structure}>{arrow(cell.structure)}</b>
            <b className={cell.vwap === 'above' ? 'up' : cell.vwap === 'below' ? 'down' : 'flat'}>{cell.vwap === 'above' ? 'V' : cell.vwap === 'below' ? 'v' : '·'}</b>
          </div>
        ))}
        <span className="legend-note">trend · structure · VWAP</span>
        <button type="button" className="why" onClick={() => setWhyOpen((open) => !open)}>
          Why is it moving?
        </button>
      </div>
      {whyOpen && (
        <div className="why-body">
          <strong>{snap.why.line}</strong>
          <p>{snap.why.body}</p>
        </div>
      )}
      {!whyOpen && <p className="why-line">{snap.why.line}</p>}

      {snap.clean && <p className="clean-banner">Clean chart — studies and the agent layer are hidden. Your drawings stay. Press H.</p>}
      {fault && <p className="fault">{fault}</p>}

      <div className={`chart-frame ${flags.stress ? 'stress' : ''}`}>
        <div ref={hostRef} className="vela-host" />
      </div>

      <div className="studio">
        <span className="k">Agent layer</span>
        <Flag on={flags.zones} label="Zones" click={() => toggle('zones')} />
        <Flag on={flags.fvg} label="FVG" click={() => toggle('fvg')} />
        <Flag on={flags.structure} label="CHoCH/BOS" click={() => toggle('structure')} />
        <Flag on={flags.walls} label="Walls" click={() => toggle('walls')} />
        <Flag on={flags.expectedMove} label="Expected move" click={() => toggle('expectedMove')} />
        <Flag on={flags.stress} label="Overlay stress test" click={() => toggle('stress')} />
        <button type="button" className={snap.clean ? 'pill on' : 'pill'} onClick={() => cockpit.toggleClean()}>
          Clean <kbd>H</kbd>
        </button>
        <span className="k">Studies</span>
        <select value={pick} onChange={(e) => setPick(e.target.value)}>
          {catalog.map((row) => (
            <option key={row.type} value={row.type}>{row.title}</option>
          ))}
        </select>
        <button type="button" onClick={addStudy}>Add</button>
        {studies.map((study) => (
          <button key={study.id} type="button" className="study" onClick={() => removeStudy(study.id)}>
            {study.title} ×
          </button>
        ))}
        <span className="k">Level</span>
        <input
          value={levelPx}
          inputMode="decimal"
          placeholder={px(snap.analysis.last)}
          onChange={(e) => setLevelPx(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addLevel();
          }}
        />
        <button type="button" onClick={addLevel}>Draw</button>
        {levels.map((level) => (
          <button
            key={level.id}
            type="button"
            className="study"
            onClick={() => {
              chartRef.current?.drawings.remove(level.id);
              setLevels((current) => current.filter((row) => row.id !== level.id));
            }}
          >
            {px(level.price)} ×
          </button>
        ))}
      </div>
    </section>
  );
}

function Flag({ on, label, click }: { on: boolean; label: string; click: () => void }) {
  return (
    <button type="button" className={on ? 'pill on' : 'pill'} aria-pressed={on} onClick={click}>
      {label}
    </button>
  );
}

function arrow(bias: 'up' | 'down' | 'flat'): string {
  if (bias === 'up') return '↑';
  if (bias === 'down') return '↓';
  return '·';
}
