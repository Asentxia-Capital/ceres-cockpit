import { ago } from '../data/time';
import { px, signedPct } from '../format';
import { cockpit, type HeatRow, type SetupFilter, type Snapshot } from '../state/cockpit';

const PILLS: { id: SetupFilter; label: string }[] = [
  { id: 'trend', label: 'Confirmed Trend' },
  { id: 'reversal', label: 'Level Reversal/Denial' },
  { id: 'golden', label: 'Golden Sweeps' },
  { id: 'catalyst', label: 'Catalyst Runners' },
  { id: 'odte', label: '0DTE Movers' },
];

const TAG: Record<SetupFilter, string> = {
  trend: 'Trend',
  reversal: 'Level',
  golden: 'Golden',
  catalyst: 'Catalyst',
  odte: '0DTE',
};

export function Heatlist({ snap }: { snap: Snapshot }) {
  return (
    <aside className="rail left">
      <div className="rail-head">
        <h2>Heatlist</h2>
        <span className="ro-badge">DEMO DATA — NOT LIVE</span>
      </div>
      <div className="pills">
        {PILLS.map((pill) => (
          <button
            key={pill.id}
            type="button"
            className={snap.filters.includes(pill.id) ? 'pill on' : 'pill'}
            aria-pressed={snap.filters.includes(pill.id)}
            onClick={() => cockpit.toggleFilter(pill.id)}
          >
            {pill.label}
          </button>
        ))}
      </div>
      <p className="hint">Filters float matches to the top. Every setup stays on the list.</p>
      <div className="rows">
        {snap.rows.map((row) => (
          <Row key={row.ticker} row={row} active={row.ticker === snap.symbol} matched={snap.filters.length === 0 || row.tags.some((tag) => snap.filters.includes(tag))} />
        ))}
      </div>
    </aside>
  );
}

function Row({ row, active, matched }: { row: HeatRow; active: boolean; matched: boolean }) {
  return (
    <article className={`setup ${active ? 'active' : ''} ${matched ? 'match' : ''} ${row.muted ? 'muted' : ''}`}>
      <button type="button" className="setup-main" onClick={() => cockpit.select(row.ticker, 'heatlist')}>
        <header>
          <strong>{row.ticker}</strong>
          <span className="num fresh">{ago(row.freshnessMs)}</span>
        </header>
        <div className="px-line">
          <span className={`num ${row.changePct >= 0 ? 'up' : 'down'}`}>{px(row.price)}</span>
          <span className={`num ${row.changePct >= 0 ? 'up' : 'down'}`}>{signedPct(row.changePct)}</span>
          <Spark values={row.spark} up={row.changePct >= 0} />
        </div>
        <div className="meta">
          <span>{row.inside ? 'Inside level' : `${row.distance.toFixed(2)} pts`}</span>
          <span className="num">{(row.distancePct * 100).toFixed(2)}%</span>
          {row.openLots > 0 && <span className="lot">{row.openLots} tracked</span>}
        </div>
        <div className="tags">
          {row.tags.length === 0 && <span className="tag quiet">Watching</span>}
          {row.tags.map((tag) => (
            <span key={tag} className={`tag ${tag}`}>{TAG[tag]}</span>
          ))}
          {row.pinned && <span className="tag pin">Pinned</span>}
          {row.muted && <span className="tag mute">Muted</span>}
        </div>
      </button>
      <div className="row-actions">
        <button type="button" onClick={() => cockpit.togglePin(row.ticker)}>{row.pinned ? 'Unpin' : 'Pin'}</button>
        <button type="button" onClick={() => cockpit.toggleMute(row.ticker)}>{row.muted ? 'Unmute' : 'Mute'}</button>
      </div>
    </article>
  );
}

function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <svg className="spark" width="72" height="22" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const w = 72;
  const h = 22;
  const d = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - ((v - min) / (max - min || 1)) * (h - 4);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg className={`spark ${up ? 'up' : 'down'}`} width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
