import { useEffect, useId, useState } from 'react';
import type { SpxStateFrame } from '../bridge/types';
import type { OhlcvBarV2 } from '../bridge/v2';
import type { Sample } from '../marketDesk/protocol';
import { tradeSetup } from '../marketDesk/tradeSetup';

const CLOSE_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const DIRECTION = {
  upside: 'Upside bias',
  downside: 'Downside bias',
};

function currentTime(clock: { wallMs: number; monoMs: number }) {
  // A backwards wall-clock adjustment must not extend the quote's lifetime.
  return Math.max(Date.now(), clock.wallMs + Math.floor(performance.now() - clock.monoMs));
}

export function TradeSetupPanel({ frame, bar, sample, needsSignIn }: {
  frame: SpxStateFrame | null;
  bar?: OhlcvBarV2;
  sample?: Sample;
  needsSignIn: boolean;
}) {
  const title = useId();
  const [clock] = useState(() => ({ wallMs: Date.now(), monoMs: performance.now() }));
  const [, setClockTick] = useState(0);
  const setup = tradeSetup(frame, bar, sample, needsSignIn, currentTime(clock));
  const expiresAt = setup.kind === 'watch' ? setup.expiresAtMs : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const refreshClock = () => setClockTick(tick => tick + 1);
    const timer = window.setTimeout(refreshClock, Math.max(0, expiresAt - currentTime(clock)) + 1);
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, [clock, expiresAt]);
  return <section className="trade-setup" aria-labelledby={title}>
    <header className="trade-setup__heading">
      <h2 id={title}>Trade Setup</h2>
      <span className="trade-setup__status" data-state={setup.kind} role="status">
        {setup.kind === 'watch' ? 'Wait for confirmation' : 'Withheld'}
      </span>
    </header>
    {setup.kind === 'withheld' ? <p className="hint">{setup.reason}</p> : <>
      <div className="trade-setup__direction">
        <strong>{setup.direction === 'range'
          ? `Inside the ${setup.basis === 'opening range' ? 'opening range' : 'confirmed swing range'}`
          : DIRECTION[setup.direction]}</strong>
        <span className="hint">SPX · 5m close <span className="num">{setup.close}</span> · {CLOSE_TIME.format(Number(BigInt(setup.barEnd) / 1_000_000n))}</span>
      </div>
      {setup.scenarios.map(({ side, edge, beyondEdge, targets }) => {
        const upward = side === 'upside';
        const beyond = upward ? 'above' : 'below';
        return <div className="trade-setup__scenario" key={side}>
          <h3>{upward ? 'Upside' : 'Downside'} <span className="hint">· {setup.basis} {upward ? 'high' : 'low'} <span className="num">{edge}</span></span></h3>
          <dl>
            <div><dt>Entry trigger</dt><dd>{beyondEdge
              ? `A completed 5m retest that holds and closes ${beyond} ${edge}.`
              : `A completed 5m close ${beyond} ${edge}, then a held retest.`}</dd></div>
            <div><dt>Invalidation</dt><dd>A completed 5m close {upward ? 'at or below' : 'at or above'} <span className="num">{edge}</span> after the break.</dd></div>
            <div><dt>Structural targets</dt><dd>{targets.length
              ? <ul>{targets.map(target => <li key={target.price}><strong className="num">{target.price}</strong><span className="hint">{target.sources.join(' · ')}</span></li>)}</ul>
              : <span className="hint">No verified level beyond {beyondEdge ? 'the completed close' : 'the trigger'}.</span>}</dd></div>
          </dl>
        </div>;
      })}
      <p className="hint">Retest confirmation is unavailable. These are watch conditions for manual review.</p>
    </>}
  </section>;
}
