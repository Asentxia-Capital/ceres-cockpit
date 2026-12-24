import { quoteContract } from '../analytics/contracts';
import { specFor } from '../data/symbols';
import { tape } from '../data/market';
import { px, signedUsd } from '../format';
import { cockpit, type Snapshot } from '../state/cockpit';

export function AgentRail({ snap }: { snap: Snapshot }) {
  const em = snap.analysis.expectedMove || snap.analysis.last * 0.002;
  const flowMax = Math.max(1, Math.abs(snap.divergence.flow));
  return (
    <aside className="rail right">
      <div className="rail-head">
        <h2>Quant agent</h2>
        <span className="sub">{snap.symbol}</span>
      </div>

      <section>
        <h3>What to watch at this level</h3>
        <p>{snap.playbook.watch}</p>
        <p className="confirm">{snap.playbook.confirm}</p>
        <p className="invalid">{snap.playbook.invalid}</p>
      </section>

      <section className={snap.trap ? 'alert' : ''}>
        <h3>Trap / fakeout</h3>
        <p>{snap.trap ?? 'No fakeout on the last bar. Wick behavior is informational.'}</p>
      </section>

      <section>
        <h3>Flow vs price</h3>
        <div className="radar">
          <Meter label="Price" value={Math.max(-1, Math.min(1, snap.divergence.price * 400))} />
          <Meter label="Flow" value={Math.max(-1, Math.min(1, snap.divergence.flow / flowMax))} />
        </div>
        <p>{snap.divergence.note}</p>
      </section>

      <section>
        <h3>Smart contract picker</h3>
        <div className="side-toggle">
          {(['auto', 'C', 'P'] as const).map((side) => (
            <button
              key={side}
              type="button"
              className={snap.contractSide === side ? 'pill on' : 'pill'}
              onClick={() => cockpit.setContractSide(side)}
            >
              {side === 'auto' ? 'Auto' : side === 'C' ? 'Calls' : 'Puts'}
            </button>
          ))}
        </div>
        <ol className="contracts">
          {snap.contracts.map((quote, index) => {
            const stop = quote.side === 'C' ? snap.analysis.last - em * 0.45 : snap.analysis.last + em * 0.45;
            const target = quote.side === 'C' ? snap.analysis.last + em * 0.9 : snap.analysis.last - em * 0.9;
            return (
              <li key={quote.name}>
                <header>
                  <span className="rank">{index + 1}</span>
                  <strong>{quote.name}</strong>
                </header>
                <div className="greeks">
                  <span>Mid <b className="num">{quote.mid.toFixed(2)}</b></span>
                  <span>Spr <b className="num">{quote.spread.toFixed(2)}</b></span>
                  <span>Liq <b className="num">{quote.liquidity.toLocaleString('en-US')}</b></span>
                  <span>Δ <b className="num">{quote.delta.toFixed(2)}</b></span>
                  <span>Γ <b className="num">{quote.gamma.toFixed(3)}</b></span>
                  <span>Θ <b className="num">{quote.theta.toFixed(3)}</b></span>
                </div>
                <button type="button" className="ghost" onClick={() => void cockpit.copyContract(quote, stop, target)}>
                  Copy ticket
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section>
        <h3>Position guardian</h3>
        {snap.positions.length === 0 && <p className="hint">Read-only demo. No order buttons. Copy Ticket is the only ticket action.</p>}
        {snap.positions.map((position) => {
          const spec = specFor(position.symbol);
          const live = spec ? quoteContract(spec, tape.price(position.symbol), position.strike, position.side).mid : position.entryMid;
          const pnl = (live - position.entryMid) * position.multiplier;
          return (
            <div key={position.id} className="lot-card">
              <header>
                <strong>{position.name}</strong>
                <span className={`num ${pnl >= 0 ? 'up' : 'down'}`}>{signedUsd(pnl)}</span>
              </header>
              <div className="greeks">
                <span>Entry <b className="num">{position.entryMid.toFixed(2)}</b></span>
                <span>Live <b className="num">{live.toFixed(2)}</b></span>
                <span>Stop <b className="num">{px(position.stop)}</b></span>
                <span>Trail <b className="num">{px(position.trail)}</b></span>
                <span>Target <b className="num">{px(position.target)}</b></span>
              </div>
            </div>
          );
        })}
        {snap.journal.slice(0, 4).map((entry) => (
          <p key={entry.id} className="journal">
            <span className="k">{entry.action}</span> {entry.symbol} <span className="num">{entry.pnl == null ? '' : signedUsd(entry.pnl)}</span>
            <span className="sub">{entry.note}</span>
          </p>
        ))}
      </section>
    </aside>
  );
}

function Meter({ label, value }: { label: string; value: number }) {
  const width = `${Math.abs(value) * 50}%`;
  return (
    <div className="meter-row">
      <span>{label}</span>
      <div className="bi">
        <span className={value >= 0 ? 'pos' : 'neg'} style={value >= 0 ? { left: '50%', width } : { right: '50%', width }} />
      </div>
    </div>
  );
}
