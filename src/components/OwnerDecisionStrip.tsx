import { useEffect, useId, useState } from 'react';
import type { SpxStateFrame } from '../bridge/types';
import type { Sample } from '../marketDesk/protocol';
import { clockLabel, deadlineDate, sessionClock, timeUntil } from '../marketDesk/sessionClock';
import { OWNER_QUOTE_FRESH_MS } from '../marketDesk/tradeSetup';
import type { SetupLevel, SetupPresentation } from '../marketDesk/setupPresentation';
import { OWNER_STATE } from '../marketDesk/watchlist';
import { OwnerMarketContext } from './OwnerMarketContext';

function SetupLevels({ levels, barEnd }: { levels: SetupLevel[]; barEnd?: string }) {
  const id = useId();
  const [pinned, setPinned] = useState<string>();
  const [preview, setPreview] = useState<string>();
  const focused = levels.find(level => level.id === (pinned ?? preview));
  return <div className="owner-setup-levels"
    onPointerLeave={() => setPreview(undefined)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPreview(undefined); }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !focused) return;
      event.preventDefault();
      event.stopPropagation();
      setPinned(undefined);
      setPreview(undefined);
    }}>
    {levels.map(level => <button type="button" className="owner-setup-level" key={level.id} data-role={level.role}
      aria-expanded={focused?.id === level.id} aria-controls={id} aria-describedby={focused?.id === level.id ? id : undefined}
      onFocus={() => setPreview(level.id)}
      onPointerEnter={event => { if (event.pointerType === 'mouse') setPreview(level.id); }}
      onClick={() => { setPinned(pinned === level.id ? undefined : level.id); setPreview(undefined); }}>
      <span>{level.label}</span><strong className="num">{level.price}</strong>
    </button>)}
    <div className="owner-level-disclosure" id={id} hidden={!focused} aria-label="Level evidence">
      {focused && <>
        <strong>{focused.label} <span className="num">{focused.price}</span></strong>
        <p>{focused.detail}</p>
        {barEnd && <small>Verified through the {clockLabel(Number(BigInt(barEnd) / 1_000_000n))} close</small>}
      </>}
    </div>
  </div>;
}

export function OwnerDecisionStrip({ sample, setup, connection, references, referencesAvailable, onToggleReferences, regimeFrame, gapFrame }: {
  sample?: Sample;
  setup: SetupPresentation;
  connection: string;
  references: boolean;
  referencesAvailable: boolean;
  onToggleReferences: () => void;
  regimeFrame: SpxStateFrame | null;
  gapFrame: SpxStateFrame | null;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const clock = sessionClock(now);
  const quote = sample?.owner;
  const quoteAge = quote?.quoteMs != null && quote.quoteMs <= now ? now - quote.quoteMs : null;
  const data = quote?.state === 'live'
    ? quoteAge === null || quoteAge >= OWNER_QUOTE_FRESH_MS ? 'Stale quote' : `Fresh quote · ${Math.floor(quoteAge / 1000)}s`
    : quote ? OWNER_STATE[quote.state] : 'Data unavailable';
  return <section className="owner-decision-strip" aria-label="Owner decision strip">
    <div className="owner-setup-card" data-phase={setup.phase}>
      <div className="owner-setup-copy">
        <div className="owner-setup-context">
          {setup.location && <span>{setup.location}</span>}
          {setup.movement !== undefined && <span className="num" data-move={setup.movement[0]}>Last 5m {setup.movement} pts</span>}
        </div>
        <h2 aria-live="polite">{setup.title}</h2>
        <p>{setup.detail}</p>
      </div>
      {setup.levels.length > 0 && <SetupLevels key={setup.levels.map(level => `${level.id}:${level.price}`).join(',')}
        levels={setup.levels} barEnd={setup.barEnd} />}
      {referencesAvailable && <button type="button" className="owner-reference-toggle" aria-pressed={references} onClick={onToggleReferences}>
        {references ? 'Hide extra levels' : 'More levels'}
      </button>}
    </div>
    <div className="owner-status-row">
      <span><strong>{clock.phase}</strong>{clock.next && <> · {clock.next.label} <span className="num">{clockLabel(clock.next.at)} · {timeUntil(now, clock.next.at)}</span></>}</span>
      <span>{data}</span>
      <span>{connection}</span>
      <span className="owner-decision-strip__options"><strong>Options: Withheld</strong> · Inputs unverified</span>
      <details className="owner-session-details">
        <summary>Session details</summary>
        <div className="owner-session-disclosure">
          <span>{clockLabel(now)}</span>
          {clock.next && <span>{clock.next.label} {deadlineDate(clock.next.at)} {clockLabel(clock.next.at)}</span>}
          {clock.today && !clock.today.closed && <>
            <span>Expiring SPXW cutoff {clockLabel(clock.today.spxwCutoff)}</span>
            <span>PM settlement uses component closing prices.</span>
          </>}
          {setup.barEnd && <span>Trend classification unavailable. Movement uses completed 5m closes.</span>}
          {quote?.priceBasis === 'quote' && <span>Chart price uses a quote preview.</span>}
        </div>
      </details>
      <OwnerMarketContext frame={regimeFrame} gapFrame={gapFrame} now={now} />
    </div>
  </section>;
}
