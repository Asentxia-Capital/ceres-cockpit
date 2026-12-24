import type { BridgeSnapshot } from '../bridge/useBridge';
export interface WorkspaceLease { key: string; deadlineMono: number; deadlineWall: number | null }
export function leaseKey(snap: BridgeSnapshot): string {
  return `${snap.epoch}:${snap.revision}:${snap.asOfUtc}:${snap.expiresAtUtc}:${snap.isSynthetic}`;
}
export function makeWorkspaceLease(snap: BridgeSnapshot, wallMs: number, monoMs: number): WorkspaceLease | null {
  if (!snap.asOfUtc || !snap.expiresAtUtc || !/^\d{1,19}$/.test(snap.asOfUtc) || !/^\d{1,19}$/.test(snap.expiresAtUtc) || !Number.isFinite(wallMs) || !Number.isFinite(monoMs)) return null;
  const asOf = BigInt(snap.asOfUtc), expires = BigInt(snap.expiresAtUtc);
  if (expires <= asOf) return null;
  const duration = Number((expires-asOf)/1000000n);
  const deadlineWall = snap.isSynthetic ? null : Number(expires/1000000n);
  // Fixtures use an explicit bounded lease from first receipt of this view key.
  // Real views also require an unexpired UTC deadline and no future view clock.
  if (!snap.isSynthetic && Number(asOf/1000000n)>wallMs) return null;
  const remaining = deadlineWall === null ? duration : Math.min(duration,deadlineWall-wallMs);
  if (!Number.isFinite(remaining) || remaining<=0) return null;
  return {key:leaseKey(snap),deadlineMono:monoMs+remaining,deadlineWall};
}
export function leaseRemaining(lease: WorkspaceLease | null, wallMs: number, monoMs: number): number {
  if (!lease || !Number.isFinite(wallMs) || !Number.isFinite(monoMs)) return 0;
  return Math.max(0,Math.min(lease.deadlineMono-monoMs,lease.deadlineWall===null?Infinity:lease.deadlineWall-wallMs));
}
export function leasedWorkspaceSnapshot(snap: BridgeSnapshot, lease: WorkspaceLease | null, wallMs: number, monoMs: number): BridgeSnapshot {
  const connected = snap.pill==='Live Bridge';
  const currentConnection = (snap.connectionGeneration ?? 0)===(snap.viewConnectionGeneration ?? 0);
  if (connected && currentConnection && lease?.key===leaseKey(snap) && leaseRemaining(lease,wallMs,monoMs)>0) return snap;
  return {...snap,state:null,verifiedBars:[],barsProvenance:'none',gate:{...snap.gate,closed:true,showLadder:false,showPlan:false,reasons:[...snap.gate.reasons,connected?'workspace-view-expired-or-clock-unverified':'workspace-connection-unavailable']}};
}

export interface WorkspaceLeaseState { key: string; lease: WorkspaceLease | null; connected: boolean; blocked: boolean }
export function advanceWorkspaceLease(state: WorkspaceLeaseState | null, snap: BridgeSnapshot, wallMs: number, monoMs: number): WorkspaceLeaseState {
  const key=leaseKey(snap);
  if (!state || state.key!==key) return {key,lease:makeWorkspaceLease(snap,wallMs,monoMs),connected:snap.pill==='Live Bridge',blocked:false};
  if (state.connected && snap.pill!=='Live Bridge' && !state.blocked) return {...state,blocked:true};
  if (!state.connected && snap.pill==='Live Bridge') return {...state,connected:true};
  return state;
}
