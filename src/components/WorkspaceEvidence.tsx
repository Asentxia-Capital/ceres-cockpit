import type { BridgeSnapshot } from '../bridge/useBridge';
import type { SpxStateFrame } from '../bridge/types';
import { nsLabel, workspaceEvidence } from '../workspaces/model';
export function WorkspaceEvidence({ snap, frame }: { snap: BridgeSnapshot; frame: SpxStateFrame | null }) {
  const withheld = !frame ? snap.authRequired ? 'Authentication is required in this window.' : snap.pill !== 'Live Bridge' ? 'Connection unavailable. Previous market values are withheld.' : snap.gate.reasons.includes('workspace-view-expired-or-clock-unverified') ? 'This window needs a fresh admitted view: its lease expired, its clock is unverified, or it is reconnecting.' : 'Bridge safeguards are withholding current evidence.' : null;
  return <section className="workspace-evidence" aria-label="Workspace data state"><div><span className="k">DATA STATE</span><strong>{frame ? (snap.isSynthetic ? 'Synthetic · not live' : 'Admitted bridge data') : 'Market data withheld'}</strong></div><div><span className="k">CONNECTION</span><strong>{snap.pill === 'Live Bridge' ? 'Bridge connected' : snap.pill}</strong></div><div><span className="k">VIEW AS OF · UTC</span><span className="num">{frame ? nsLabel(snap.asOfUtc) : 'Unavailable'}</span></div><div><span className="k">SCOPE</span><span>SPX · 5m · revision {snap.revision ?? '—'}</span></div>{withheld&&<p role="status" className="workspace-withheld">{withheld}</p>}<details><summary>Provenance and limits</summary><dl className="workspace-facts"><div><dt>Frame</dt><dd>{frame?.frame_id ?? 'Unavailable'}</dd></div><div><dt>Epoch</dt><dd>{frame ? snap.epoch ?? 'Unavailable' : 'Unavailable'}</dd></div><div><dt>Sources</dt><dd>{frame ? snap.evidenceSources.join(', ') || 'Unavailable' : 'Unavailable'}</dd></div><div><dt>History provenance</dt><dd>{frame ? snap.barsProvenance : 'Unavailable'}</dd></div></dl><p className="hint">Each window admits its own view. Local clock age is not proof of provider latency. No orders, exports or live activation.</p></details></section>;
}

/** The footer uses the same admitted projection as secondary market fields. */
export function WorkspaceDataStatus({ snap, demo }: { snap: BridgeSnapshot; demo: boolean }) {
  const { frame } = workspaceEvidence(snap, demo);
  return <>{!frame ? 'Market data withheld' : snap.isSynthetic ? 'Offline synthetic' : 'Admitted bridge view'}</>;
}
