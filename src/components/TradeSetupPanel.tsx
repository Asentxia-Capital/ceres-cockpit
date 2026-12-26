import { useId } from 'react';
import { setupCondition, setupStatus, type TradeSetup } from '../marketDesk/tradeSetup';

const CLOSE_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const DIRECTION = {
  upside: 'Upside bias',
  downside: 'Downside bias',
};

export function TradeSetupPanel({ setup }: { setup: TradeSetup }) {
  const title = useId();
  return <section className="trade-setup" aria-labelledby={title}>
    <header className="trade-setup__heading">
      <h2 id={title}>Trade Setup</h2>
      <span className="trade-setup__status" data-state={setup.kind} role="status">
        {setupStatus(setup)}
      </span>
    </header>
    {setup.kind === 'withheld' ? <p className="hint">{setup.reason}</p> : <>
      <div className="trade-setup__direction">
        <strong>{setup.direction === 'range'
          ? `Inside the ${setup.basis === 'opening range' ? 'opening range' : 'confirmed swing range'}`
          : DIRECTION[setup.direction]}</strong>
        <span className="hint">SPX · 5m close <span className="num">{setup.close}</span> · {CLOSE_TIME.format(Number(BigInt(setup.barEnd) / 1_000_000n))}</span>
      </div>
      {setup.scenarios.map(scenario => {
        const { side, edge, beyondEdge, state, targets } = scenario;
        const condition = setupCondition(scenario, setup.minutes);
        const upward = side === 'upside';
        const beyond = upward ? 'above' : 'below';
        return <div className="trade-setup__scenario" key={side}>
          <h3>{upward ? 'Upside' : 'Downside'} <span className="hint">· {setup.minutes ? `OR${setup.minutes}` : setup.basis} {upward ? 'high' : 'low'} <span className="num">{edge}</span></span></h3>
          <dl>
            <div><dt>Entry trigger</dt><dd>{state === 'invalidated' ? 'Invalidated on a completed close. Wait for a new setup.'
              : state === 'retest-held' ? 'A committed retest held this edge.'
              : condition === 'Retest'
              ? `A completed 5m retest that holds and closes ${beyond} ${edge}.`
              : `A completed 5m close ${beyond} ${edge}${setup.minutes ? ' by the ATR buffer' : ''}, then a held retest.`}</dd></div>
            <div><dt>Invalidation</dt><dd>A completed 5m close {upward ? 'at or below' : 'at or above'} <span className="num">{edge}</span> after the break.</dd></div>
            <div><dt>Structural targets</dt><dd>{state === 'invalidated' ? 'Withheld' : targets.length
              ? <ul>{targets.map(target => <li key={target.price}><strong className="num">{target.price}</strong><span className="hint">{target.sources.join(' · ')}</span></li>)}</ul>
              : <span className="hint">No verified level beyond {beyondEdge ? 'the completed close' : 'the trigger'}.</span>}</dd></div>
          </dl>
        </div>;
      })}
      <p className="hint">{setup.scenarios.every(scenario => scenario.state === null)
        ? 'Retest confirmation is unavailable. These are watch conditions for manual review.'
        : 'Level states use completed bars. Strategy eligibility remains withheld.'}</p>
    </>}
  </section>;
}
