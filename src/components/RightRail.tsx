import { useEffect, useState } from 'react';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { copyTicket } from '../bridge/ticket';

export interface CopiedTicketRecord {
  key: string;
  text: string;
}

export function activeCopiedTicket(
  copied: CopiedTicketRecord | null,
  currentKey: string | null,
): string | null {
  if (!copied || !currentKey || copied.key !== currentKey) return null;
  return copied.text;
}

const TABS = ['Levels', 'SPXW Ladder', '0DTE Plan', 'Health'] as const;
type Tab = (typeof TABS)[number];

export function RightRail({
  open,
  onToggle,
  snap,
  demo,
}: {
  open: boolean;
  onToggle: () => void;
  snap: BridgeSnapshot;
  demo: boolean;
}) {
  const [tab, setTab] = useState<Tab>('Levels');
  const [copied, setCopied] = useState<CopiedTicketRecord | null>(null);
  const withheld = demo || snap.gate.closed;
  const plan = snap.gate.showPlan ? snap.plan?.plan : null;
  const planTicket = !withheld && plan ? copyTicket(plan) : null;
  const planTicketKey = planTicket
    ? `${snap.epoch ?? ''}|${snap.marketGeneration ?? ''}|${planTicket}`
    : null;
  const visibleCopied = activeCopiedTicket(copied, planTicketKey);

  useEffect(() => {
    setCopied((prev) => (prev && planTicketKey && prev.key === planTicketKey ? prev : null));
  }, [planTicketKey]);

  async function copy(): Promise<void> {
    if (!planTicket || !planTicketKey) return;
    try {
      await navigator.clipboard.writeText(planTicket);
      setCopied({ key: planTicketKey, text: planTicket });
    } catch {
      setCopied({ key: planTicketKey, text: `Clipboard blocked · ${planTicket}` });
    }
  }

  return (
    <aside className={`live-rail right ${open ? 'open' : 'shut'}`}>
      <button type="button" className="rail-toggle" onClick={onToggle} aria-expanded={open}>
        {open ? 'Hide rail' : 'Rail'}
      </button>
      <div className="rail-body" hidden={!open}>
        <div className="tabs" role="tablist">
          {TABS.map((name) => (
            <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? 'pill on' : 'pill'} onClick={() => setTab(name)}>
              {name}
            </button>
          ))}
        </div>
        {withheld && <p className="withheld">{demo ? 'Demo preview is on. Bridge ladders and plans stay hidden.' : snap.gate.reasons.join(' · ') || 'Withheld'}</p>}
        {tab === 'Levels' && (
          <div className={withheld ? 'stale' : ''}>
            <h2>Levels</h2>
            <LevelList frame={withheld ? null : snap.state} />
          </div>
        )}
        {tab === 'SPXW Ladder' && (
          <div className={withheld ? 'stale' : ''}>
            <h2>SPXW Ladder</h2>
            {!snap.gate.showLadder || withheld ? <p className="hint">Ladder withheld.</p> : <Ladder snap={snap} />}
          </div>
        )}
        {tab === '0DTE Plan' && (
          <div className={withheld ? 'stale' : ''}>
            <h2>0DTE Plan</h2>
            <p className="ro-badge">Copy Ticket (Read-Only)</p>
            {!plan ? <p className="hint">Plan withheld. Unsized, and never transmitted.</p> : (
              <>
                <p>{plan.manual_execution_note}</p>
                <dl className="readout">
                  <div><dt>Contract</dt><dd className="num">{plan.contract.root} {plan.contract.expiry} {plan.contract.strike}{plan.right === 'call' ? 'C' : 'P'}</dd></div>
                  <div><dt>Premium</dt><dd className="num">{plan.quant_values.premium}</dd></div>
                  <div><dt>IV</dt><dd className="num">{plan.quant_values.implied_volatility}</dd></div>
                  <div><dt>Delta</dt><dd className="num">{plan.quant_values.delta}</dd></div>
                  <div><dt>Stop</dt><dd className="num">{plan.stop_underlying}</dd></div>
                  <div><dt>Targets</dt><dd className="num">{plan.target_ladder_underlying.join(' / ')}</dd></div>
                  <div><dt>Size</dt><dd>{plan.size_state}</dd></div>
                </dl>
                <p className="hint">{plan.liquidity_note}</p>
                <button type="button" onClick={() => void copy()}>Copy Ticket</button>
                {visibleCopied && <p className="ticket">{visibleCopied}</p>}
              </>
            )}
          </div>
        )}
        {tab === 'Health' && (
          <div>
            <h2>Health / Sentinel</h2>
            <p>Sentinel <b>{snap.health?.sentinel ?? 'UNKNOWN'}</b></p>
            <dl className="readout">
              <div><dt>Epoch</dt><dd className="num">{snap.epoch ?? '—'}</dd></div>
              <div><dt>Revision</dt><dd className="num">{snap.revision ?? '—'}</dd></div>
              <div><dt>Generation</dt><dd className="num">{snap.marketGeneration ?? '—'}</dd></div>
              <div><dt>as_of_utc</dt><dd className="num">{snap.asOfUtc ?? '—'}</dd></div>
              <div><dt>expires_at_utc</dt><dd className="num">{snap.expiresAtUtc ?? '—'}</dd></div>
              <div><dt>Invalidation</dt><dd>{snap.invalidationReason ?? 'none'}</dd></div>
              {snap.invalidationReasons.length > 1 && (
                <div><dt>All reasons</dt><dd>{snap.invalidationReasons.join(' · ')}</dd></div>
              )}
              {snap.resnapshotMinRevision != null && (
                <div><dt>Resnap min</dt><dd className="num">{snap.resnapshotMinRevision}</dd></div>
              )}
            </dl>
            <Thesis snap={snap} />
          </div>
        )}
      </div>
    </aside>
  );
}

function LevelList({ frame }: { frame: BridgeSnapshot['state'] }) {
  if (!frame) return <p className="hint">No admitted SPX levels.</p>;
  const levels = frame.levels;
  return (
    <dl className="readout">
      <div><dt>ORB</dt><dd className="num">{levels.orb_low ?? '—'} – {levels.orb_high ?? '—'}</dd></div>
      <div><dt>Width</dt><dd className="num">{levels.orb_width ?? '—'}</dd></div>
      <div><dt>Noise</dt><dd className="num">{levels.noise_lower ?? '—'} – {levels.noise_upper ?? '—'}</dd></div>
      <div><dt>Prior OHLC</dt><dd className="num">{levels.prior_day ? `${levels.prior_day.open} / ${levels.prior_day.high} / ${levels.prior_day.low} / ${levels.prior_day.close}` : '—'}</dd></div>
      {levels.swings.map((swing) => (
        <div key={`${swing.side}-${swing.pivot_index}-${swing.confirmed_index}-${swing.available_time_utc}`}><dt>{swing.side}</dt><dd className="num">{swing.value}</dd></div>
      ))}
    </dl>
  );
}

function Ladder({ snap }: { snap: BridgeSnapshot }) {
  return (
    <ul className="rungs">
      {snap.ladder?.rungs.map((rung) => (
        <li key={`${rung.right}-${rung.strike}`}>
          <strong>{rung.right} {rung.strike}</strong>
          <span className="num">{rung.market_price}</span>
          <span className="provenance">origin {rung.implied_volatility.origin} · source {rung.implied_volatility.source}</span>
          <span className="num">IV {rung.implied_volatility.implied_volatility}</span>
          <span className="num">Δ {rung.greeks.delta} Γ {rung.greeks.gamma} Θ {rung.greeks.theta} ν {rung.greeks.vega}</span>
        </li>
      ))}
    </ul>
  );
}

function Thesis({ snap }: { snap: BridgeSnapshot }) {
  const watchdog = snap.health?.watchdog;
  if (!watchdog) return <p className="hint">No watchdog alert.</p>;
  const alert = watchdog.state !== 'LIVE';
  return (
    <div className={alert ? 'thesis-alert' : 'thesis-ok'}>
      <p>{alert ? 'Thesis health alert' : 'Thesis health'} · {watchdog.state}</p>
      <p>{watchdog.detail}</p>
      <p className="hint">Read-only. order_placed {String(watchdog.order_placed)}. side_effects {watchdog.side_effects}.</p>
    </div>
  );
}
