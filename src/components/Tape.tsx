import { TAPE_KINDS, type TapeKind } from '../data/tape';
import { ago } from '../data/time';
import { cockpit, type Snapshot } from '../state/cockpit';

export function Tape({ snap }: { snap: Snapshot }) {
  const shown = snap.tapeFilters.length
    ? snap.tape.filter((item) => snap.tapeFilters.includes(item.kind))
    : snap.tape;
  return (
    <section className="tape">
      <div className="tape-bar">
        <h2>UOA + catalysts</h2>
        <div className="pills">
          {TAPE_KINDS.map((kind) => (
            <button
              key={kind.id}
              type="button"
              className={snap.tapeFilters.includes(kind.id) ? 'pill on' : 'pill'}
              aria-pressed={snap.tapeFilters.includes(kind.id)}
              onClick={() => cockpit.toggleTape(kind.id)}
            >
              {kind.label}
            </button>
          ))}
        </div>
        <span className="hint">Mock tape · no paid feed · click a print to load it</span>
      </div>
      <div className="tape-stream">
        {shown.map((item) => (
          <button key={item.id} type="button" className={`print ${item.kind}`} onClick={() => cockpit.select(item.symbol, 'tape')}>
            <span className={`kind ${item.kind}`}>{label(item.kind)}</span>
            <strong>{item.symbol}</strong>
            <span className="text">{item.text}</span>
            <span className="num fresh">{ago(Date.now() - item.ts)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function label(kind: TapeKind): string {
  if (kind === 'golden') return 'Golden';
  if (kind === 'dark') return 'Dark';
  if (kind === 'headline') return 'News';
  return kind[0]!.toUpperCase() + kind.slice(1);
}
