import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { RailDivider, clampRail } from './components/RailDivider';
import { bridgeSession, useBridge } from './bridge/useBridge';
import { DemoStage, DemoStrips } from './components/DemoStage';
import { LeftRail } from './components/LeftRail';
import { OwnerDeskContext } from './components/OwnerDeskContext';
import { OwnerDecisionStrip } from './components/OwnerDecisionStrip';
import { LiveChart } from './components/LiveChart';
import { RightRail } from './components/RightRail';
import { ScannerWorkspace } from './components/ScannerWorkspace';
import { OwnerResearchPanel, ResearchWorkspace } from './components/ResearchWorkspace';
import { WorkspaceDataStatus } from './components/WorkspaceEvidence';
import { useWorkspaceSnapshot } from './workspaces/useWorkspaceSnapshot';
import { workspaceRoute, workspaceUrl, type Workspace } from './workspaces/model';
import { OVERLAYS_ON, type OverlayToggles } from './chart/levels';
import type { SpxStateFrame } from './bridge/types';
import type { Sample } from './marketDesk/protocol';
import { ownerStructureFrame } from './marketDesk/structureEvidence';
import { verifiedMarketContext } from './marketDesk/marketContext';
import { OwnerScanner, type OwnerScannerProps } from './components/OwnerScanner';
import { useMarketCatalog } from './marketDesk/useMarketCatalog';
import { useTradeSetup } from './marketDesk/useTradeSetup';
import { presentSetup } from './marketDesk/setupPresentation';
import type { DeskIntent } from './marketDesk/comparison';

const OwnerDesk = lazy(() => import('./components/MarketDesk').then(module => ({ default: module.MarketDesk })));

const TOGGLE_KEYS: { key: keyof OverlayToggles; label: string }[] = [
  { key: 'swings', label: 'S/R & Swings' },
  { key: 'orb', label: 'ORB' },
  { key: 'noise', label: 'Noise Band' },
  { key: 'prior', label: 'Prior Day OHLC' },
  { key: 'drawings', label: 'AI Drawings' },
];

export function App({ owner = false, ownerStructure = false }: { owner?: boolean; ownerStructure?: boolean }) {
  const snap = useBridge();
  const workspaceSnap = useWorkspaceSnapshot(snap);
  const [chartEvidence, setChartEvidence] = useState<{ frame: SpxStateFrame | null; ready: boolean }>({ frame: null, ready: false });
  const [widths, setWidths] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem('ceres.desk.widths') ?? '{}'); return { left: clampRail('left', saved.left ?? 256), right: clampRail('right', saved.right ?? 312) }; }
    catch { return { left: 256, right: 312 }; }
  });
  useEffect(() => { try { localStorage.setItem('ceres.desk.widths', JSON.stringify(widths)); } catch { /* Layout remains usable when storage is unavailable. */ } }, [widths]);
  const [forceDemo, setForceDemo] = useState(false);
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  const [strips, setStrips] = useState(false);
  const [focus, setFocus] = useState(false);
  useLayoutEffect(() => { window.dispatchEvent(new Event('ceres:layout-change')); }, [widths, left, right, focus]);
  const [route] = useState(() => workspaceRoute(window.location.search));
  const [workspace, setWorkspace] = useState<Workspace>(route.workspace);
  const [ownerSample, setOwnerSample] = useState<Sample>();
  const [intent, setIntent] = useState<DeskIntent>();
  const [watch, setWatch] = useState<string[]>([]);
  const ownerMarket = useMarketCatalog(true, owner);
  const toggleWatch = (ticker: string) => setWatch(current => current.includes(ticker)
    ? current.filter(value => value !== ticker) : [...current, ticker]);
  const [ownerLevelsVisible, setOwnerLevelsVisible] = useState(true);
  const [ownerExtraLevels, setOwnerExtraLevels] = useState(false);
  const panelTriggers = useRef<Partial<Record<Workspace, HTMLButtonElement | null>>>({});
  const ownerPanel = owner && workspace !== 'Desk' ? workspace : null;
  const ownerDockOpen = owner && right && !focus;
  const navigate = (next: Workspace) => {
    setWorkspace(next);
    if (owner && next !== 'Desk') {
      setRight(true);
      setFocus(false);
    }
    history.replaceState(null, '', workspaceUrl(next, !owner && route.secondary));
  };
  const closeOwnerPanel = () => {
    navigate('Desk');
    if (ownerPanel) panelTriggers.current[ownerPanel]?.focus();
  };
  useLayoutEffect(() => {
    if (owner) return;
    const stage = document.getElementById('desk-chart');
    if (stage) stage.scrollTop = 0;
  }, [owner, workspace]);
  const deskRails = owner || workspace === 'Desk';
  const ownerWatchlist: OwnerScannerProps = {
    market: ownerMarket, watch, onToggleWatch: toggleWatch, activeTicker: ownerSample?.ticker,
    onOpenDesk: ticker => setIntent({ kind: 'open', ticker }),
    onCompare: ticker => setIntent({ kind: 'compare', ticker }),
  };
  const connectionLabel = ownerMarket.catalog ? 'Owner app connected'
    : ownerMarket.connection === 'loading' ? 'Connecting to owner app'
      : ownerMarket.connection === 'auth-required' ? 'Owner session unavailable' : 'Owner app disconnected';
  const [overlays, setOverlays] = useState<OverlayToggles>(OVERLAYS_ON);
  const demo = !owner && (forceDemo || snap.pill === 'Bridge Offline');
  const admitted = owner || demo || snap.gate.closed ? null : snap.state;
  const ownerFrame = ownerStructure ? ownerStructureFrame(workspaceSnap, ownerSample) : null;
  const regimeFrame = owner && ownerStructure ? verifiedMarketContext(workspaceSnap) : null;
  const needsOwnerEvidenceSignIn = ownerStructure && snap.authRequired;
  const ownerSetup = useTradeSetup(ownerFrame, workspaceSnap.verifiedBars.at(-1), ownerSample, needsOwnerEvidenceSignIn);
  const ownerPresentation = presentSetup(ownerSetup, ownerSample, workspaceSnap.verifiedBars.at(-2));
  const chartInstanceKey = `${snap.chartPurgeSeq}:${snap.epoch ?? 'none'}:${snap.isSynthetic ? 'syn' : 'live'}`;

  useEffect(() => {
    if (owner && !ownerStructure) return;
    const session = bridgeSession();
    session.start();
    return () => session.stop();
  }, [owner, ownerStructure]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setFocus(false); return; }
      if (owner) return;
      if (event.key !== 'h' && event.key !== 'H') return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      }
      event.preventDefault();
      setOverlays((current) => {
        const anyOn = Object.values(current).some(Boolean);
        const next = anyOn ? { swings: false, orb: false, noise: false, prior: false, drawings: false } : { ...OVERLAYS_ON };
        return next;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [owner]);

  return (
    <div style={{ '--left-width': `${widths.left}px`, '--right-width': `${widths.right}px` } as CSSProperties} className={`live-desk ${owner ? 'owner-shell' : ''} ${focus ? 'focus-mode' : ''} ${deskRails && left && !focus ? '' : 'left-shut'} ${deskRails && right && !focus ? '' : 'right-shut'} ${deskRails ? '' : 'secondary-active'} ${ownerPanel && ownerDockOpen ? 'owner-utility-open' : ''} ${strips ? 'show-strips' : ''}`}>
      <header className="live-top">
        <div className="brand"><i className="mark" /><strong>CERES</strong><span>× Vela</span></div>
        <nav className="workspace-nav" aria-label="Workspace">
          {(['Desk', 'Scanner', 'Research'] as const).map(item => <button
            key={item}
            ref={el => { panelTriggers.current[item] = el; }}
            type="button"
            aria-current={!owner && workspace === item ? 'page' : undefined}
            aria-pressed={owner ? (item === 'Desk' ? ownerPanel === null : ownerPanel === item && ownerDockOpen) : undefined}
            aria-controls={owner && item !== 'Desk' ? 'owner-context' : undefined}
            onClick={() => navigate(item === ownerPanel && ownerDockOpen ? 'Desk' : item)}
          >{item}</button>)}
        </nav>
        {owner ? <>
          <span className="chip owner-source">MOOMOO DESKTOP · OWNER MODE</span>
        </> : <>
        <span className={`pill conn ${snap.pill === 'Live Bridge' ? 'on' : ''}`}>{snap.pill === 'Live Bridge' ? 'Bridge connected' : snap.pill}</span>
        <span className="chip">Sentinel {snap.health?.sentinel ?? '—'}</span>
        {snap.revision != null && <span className="chip num">rev {snap.revision}</span>}
        {snap.marketGeneration != null && <span className="chip num">gen {snap.marketGeneration}</span>}
        <button type="button" className={demo ? 'pill on' : 'pill'} onClick={() => setForceDemo((value) => !value)}>
          Offline / Demo Preview
        </button>
        <a className="secondary-link" href="/market-desk">Market Desk demo</a>
        </>}
        {!owner && <a className="secondary-link" href={workspaceUrl(workspace === 'Research' ? 'Research' : 'Scanner', true)} target="_blank" rel="noopener noreferrer">Open secondary window</a>}
        {!owner && route.secondary && <span className="chip">Independent window</span>}
        {!owner && <button type="button" className={strips ? 'pill on' : 'pill'} onClick={() => setStrips((value) => !value)}>Strips</button>}
        {owner && <button type="button" className="owner-context-toggle" aria-expanded={ownerDockOpen && !ownerPanel} aria-controls="owner-context" onClick={() => {
          if (focus || ownerPanel) { navigate('Desk'); setFocus(false); setRight(true); }
          else setRight(value => !value);
        }}>Context</button>}
        <button type="button" className="pill" onClick={() => { setWidths({ left: 256, right: 312 }); setLeft(true); setRight(true); setFocus(false); }}>Reset layout</button>
        <a className="vela-link" href="https://github.com/LuxAlgo/Vela" target="_blank" rel="noreferrer">Vela</a>
        {owner && <OwnerDecisionStrip sample={ownerSample} setup={ownerPresentation} connection={connectionLabel}
          references={ownerExtraLevels} referencesAvailable={Boolean(ownerFrame) && ownerLevelsVisible}
          regimeFrame={regimeFrame} gapFrame={regimeFrame && ownerFrame}
          onToggleReferences={() => setOwnerExtraLevels(value => !value)} />}
      </header>
      {deskRails && !owner && <LeftRail open={left && !focus} onToggle={() => setLeft((value) => !value)} frame={admitted} drawingsOn={overlays.drawings} annotationReady={chartEvidence.ready && chartEvidence.frame === admitted} />}
      {deskRails && !owner && left && !focus && <RailDivider side="left" value={widths.left} onChange={value => setWidths(v => ({ ...v, left: value }))} />}
      <main id="desk-chart" className="live-stage">
        {owner ? (
          <Suspense fallback={<p role="status">Loading Desk…</p>}>
            <div className="chart-frame">
              <OwnerDesk owner embedded market={ownerMarket} intent={intent} onSample={setOwnerSample} onFocus={() => setFocus(value => !value)} focus={focus}
                structureFrame={ownerFrame} structureSetup={ownerPresentation} structureVisible={ownerLevelsVisible} extraLevels={ownerExtraLevels} />
            </div>
          </Suspense>
        ) : <>
        {demo && <p className="demo-badge">DEMO DATA — NOT LIVE</p>}
        {!demo && snap.authRequired && (
          <p className="auth-banner" role="alert">
            Auth Required — open the one-time /v2/session/launch?code=… URL printed by the backend.
          </p>
        )}
        {!demo && !snap.authRequired && snap.isSynthetic && (
          <p className="synthetic-badge">SYNTHETIC DATA — OFFLINE / NOT LIVE</p>
        )}
        {!demo && !snap.authRequired && snap.gate.closed && (snap.health || snap.gate.reasons.length > 0) && (
          <p className="fail-banner" role="alert">{snap.gate.reasons.join(' · ')}</p>
        )}
        {workspace === 'Desk' ? <><div className="desk-summary"><div><span className="k">SPX · {admitted?.market_state?.session ?? 'Session unavailable'}</span><strong className="desk-price">{admitted?.spx_price ?? '—'}</strong></div><div className="desk-summary-meta"><span>Prior H {admitted?.levels.prior_day?.high ?? '—'} · L {admitted?.levels.prior_day?.low ?? '—'} · C {admitted?.levels.prior_day?.close ?? '—'}</span><span>{snap.asOfUtc ? `As of ${new Date(Number(BigInt(snap.asOfUtc) / 1000000n)).toISOString()}` : 'No admitted timestamp'}</span></div><button type="button" onClick={() => setFocus(v => !v)} aria-pressed={focus}>{focus ? 'Exit focus' : 'Focus chart'}</button></div>
        <div className="overlay-row">
          {TOGGLE_KEYS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={overlays[item.key] ? 'pill on' : 'pill'}
              aria-pressed={overlays[item.key]}
              onClick={() => setOverlays((current) => ({ ...current, [item.key]: !current[item.key] }))}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="chart-frame">
          {demo ? (
            <DemoStage />
          ) : (
            <LiveChart
              key={chartInstanceKey}
              onEvidenceReady={setChartEvidence}
              frame={admitted}
              overlays={overlays}
              epoch={snap.epoch}
              verifiedBars={admitted ? snap.verifiedBars : []}
            />
          )}
        </div>
        </> : workspace === 'Scanner' ? <ScannerWorkspace snap={workspaceSnap} demo={demo} onOpenDesk={() => navigate('Desk')} onResearch={() => navigate('Research')} /> : <ResearchWorkspace snap={workspaceSnap} demo={demo} onOpenDesk={() => navigate('Desk')} />}
        {strips && workspace === 'Desk' && (
          <div className="strips">
            {demo ? <DemoStrips /> : <LiveStrip frame={admitted} />}
          </div>
        )}
        </>}
      </main>
      {deskRails && right && !focus && <RailDivider side="right" value={widths.right} onChange={value => setWidths(v => ({ ...v, right: value }))} />}
      {deskRails && (owner
        ? <OwnerDeskContext open={ownerDockOpen} sample={ownerSample} frame={ownerFrame}
            setup={ownerSetup}
            needsSignIn={needsOwnerEvidenceSignIn} levelsVisible={ownerLevelsVisible}
            onToggleLevels={() => setOwnerLevelsVisible(value => !value)}
            watchlist={ownerWatchlist}
            utility={ownerPanel ? {
              label: ownerPanel,
              onClose: closeOwnerPanel,
              content: ownerPanel === 'Scanner'
                ? <OwnerScanner {...ownerWatchlist} view="scanner" />
                : <OwnerResearchPanel />,
            } : undefined} />
        : <RightRail open={right && !focus} onToggle={() => setRight((value) => !value)} snap={snap} demo={demo} />)}
      <footer className="desk-footer"><span>{owner ? 'Private Moomoo display' : deskRails ? (demo || snap.isSynthetic ? 'Offline synthetic' : admitted ? 'Admitted bridge view' : 'Market data withheld') : <WorkspaceDataStatus snap={workspaceSnap} demo={demo} />} · Advisory only · Execution disabled</span><span>Chart timezone: America/New_York{owner ? '' : ' · H overlays'} · Esc exits focus</span></footer>
    </div>
  );
}

function LiveStrip({ frame }: { frame: SpxStateFrame | null }) {
  if (!frame) return <p className="hint">No live strip until the bridge admits a frame.</p>;
  return (
    <p className="hint">
      {frame.frame_id.slice(0, 18)}… · {frame.price_origin} · breakout {String(frame.breakout_state)} · flow {(frame.flow?.features ?? []).map((feature) => feature.name).join(', ') || 'none'}
    </p>
  );
}
