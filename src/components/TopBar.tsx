import { useEffect, useState } from 'react';
import { mstSession } from '../data/time';
import { px, signedPct, signedUsd } from '../format';
import { cockpit, type Snapshot } from '../state/cockpit';

export function TopBar({ snap }: { snap: Snapshot }) {
  const [now, setNow] = useState(() => Date.now());
  const [planOpen, setPlanOpen] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const session = mstSession(now);
  const vixWidth = Math.max(6, Math.min(100, (snap.vix1d / 32) * 100));

  return (
    <header className="top">
      <div className="brand">
        <span className="mark" aria-hidden="true" />
        <div>
          <strong>CERES</strong>
          <span> × Vela</span>
        </div>
      </div>

      <div className="chip clock">
        <span className="k">MST</span>
        <span className="num">{session.clock}</span>
        <span className={`phase ${session.phase}`}>{session.phase === 'open' ? 'Cash open' : session.phase === 'pre' ? 'Pre-cash' : 'After closeout'}</span>
        <span className="sub">{session.window}</span>
        <span className="sub">{session.countdown} · advisory, no lockout</span>
      </div>

      <div className="chip gauge">
        <span className="k">VIX1D</span>
        <span className="num">{snap.vix1d.toFixed(2)}</span>
        <span className="meter" aria-hidden="true"><span style={{ width: `${vixWidth}%` }} /></span>
        <span className="k">EM</span>
        <span className="num">{px(snap.expectedMove)}</span>
        <span className="sub num">{signedPct(snap.expectedMovePct)}</span>
      </div>

      <div className={`regime ${snap.regime.toLowerCase()}`}>{snap.regime}</div>

      <button
        type="button"
        className={`sentinel ${snap.sentinel}`}
        title={`${snap.feedStack}. Age ${Math.round(snap.tickAgeMs / 100) / 10}s. Numbers dim when the tape is not green. Setups stay visible.`}
        onClick={() => cockpit.setStale(!snap.staleForced)}
      >
        <i />
        {snap.sentinel === 'green' ? 'Data live' : snap.sentinel === 'amber' ? 'Data aging' : 'Data stale'}
        <span className="sub">{snap.staleForced ? 'Simulated' : 'Sentinel'}</span>
      </button>

      <div className="chip pnl">
        <span className="k">Day P&L</span>
        <span className={`num ${snap.dayPnl >= 0 ? 'up' : 'down'}`}>{signedUsd(snap.dayPnl)}</span>
        <span className="sub">Debit <span className="num">{signedUsd(snap.openDebit).replace('+', '')}</span></span>
      </div>

      <div className="plan-wrap">
        <button type="button" className="chip plan-btn" onClick={() => setPlanOpen((v) => !v)}>
          <span className="k">Thesis</span>
          <span className="num">{snap.plan.score}</span>
          <span className="sub">Model {snap.modelScore}</span>
        </button>
        {planOpen && (
          <form className="plan-pop" onSubmit={(e) => e.preventDefault()}>
            <label>
              Bias
              <select value={snap.plan.bias} onChange={(e) => cockpit.setPlan({ bias: e.target.value as Snapshot['plan']['bias'] })}>
                <option value="long">Long</option>
                <option value="flat">Flat</option>
                <option value="short">Short</option>
              </select>
            </label>
            <label>
              Thesis
              <textarea
                rows={3}
                value={snap.plan.thesis}
                placeholder="What you are watching, in your words"
                onChange={(e) => cockpit.setPlan({ thesis: e.target.value })}
              />
            </label>
            <label>
              Invalidation
              <input
                value={snap.plan.invalidation}
                placeholder="What would change your mind"
                onChange={(e) => cockpit.setPlan({ invalidation: e.target.value })}
              />
            </label>
            <label>
              Score <span className="num">{snap.plan.score}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={snap.plan.score}
                onChange={(e) => cockpit.setPlan({ score: Number(e.target.value) })}
              />
            </label>
            <p className="sub">Model alignment {snap.modelScore}. The score is yours — nothing is hidden when it is low.</p>
          </form>
        )}
      </div>

      <a className="vela-link" href="https://github.com/LuxAlgo/Vela" target="_blank" rel="noopener noreferrer">
        Vela
      </a>
    </header>
  );
}
