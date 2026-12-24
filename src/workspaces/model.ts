import type { BridgeSnapshot } from '../bridge/useBridge';
import type { OhlcvBarV2 } from '../bridge/v2';
import { nearestLevels, pointDistance } from '../chart/structure';
export type Workspace = 'Desk' | 'Scanner' | 'Research';
const EMPTY_BARS: readonly OhlcvBarV2[] = [];
export function workspaceRoute(search: string): { workspace: Workspace; secondary: boolean } {
  const params = new URLSearchParams(search), name = params.get('workspace');
  return { workspace: name === 'scanner' ? 'Scanner' : name === 'research' ? 'Research' : 'Desk', secondary: params.get('secondary') === '1' };
}
export function workspaceUrl(workspace: Workspace, secondary = false): string {
  return `/?workspace=${workspace.toLowerCase()}${secondary ? '&secondary=1' : ''}`;
}
/** UI projection only; the bridge remains the authority. No retained market cache. */
export function workspaceEvidence(snap: BridgeSnapshot, demo: boolean) {
  const frame = !demo && (snap.connectionGeneration ?? 0) === (snap.viewConnectionGeneration ?? 0) && snap.pill === 'Live Bridge' && !snap.authRequired && !snap.gate.closed && snap.health?.sentinel === 'GREEN' && snap.state?.sentinel === 'GREEN' && (!snap.state.market_state || snap.state.market_state.primary_symbol === 'SPX') ? snap.state : null;
  const bars = frame && snap.barsProvenance === 'committed-storage' ? snap.verifiedBars : EMPTY_BARS;
  const scope = `${snap.epoch ?? ''}:${snap.marketGeneration ?? ''}:${snap.chartPurgeSeq}:${frame?.frame_id ?? ''}:${frame?.as_of_utc ?? ''}`;
  return { frame, bars, scope };
}
export function nsLabel(value: string | number | null | undefined): string {
  if (value == null || !/^\d{1,19}$/.test(String(value))) return 'Unavailable';
  try { return new Date(Number(BigInt(value) / 1000000n)).toISOString(); } catch { return 'Unavailable'; }
}
export function viewAge(value: string | null, synthetic: boolean, nowMs: number): string {
  if (synthetic) return 'Fixture timeline';
  if (!value || !/^\d{1,19}$/.test(value)) return 'Unavailable';
  const age = nowMs - Number(BigInt(value) / 1000000n);
  if (!Number.isFinite(age) || age < 0) return 'Clock mismatch';
  return age < 60000 ? `${Math.floor(age / 1000)}s` : `${Math.floor(age / 60000)}m`;
}
export function scannerRow(snap: BridgeSnapshot, demo: boolean, nowMs: number) {
  const { frame } = workspaceEvidence(snap, demo);
  if (!frame) return null;
  const nearest = [...nearestLevels(frame).all].sort((a,b) => {
    const distance = pointDistance(a.distance.replace(/^[-+]/, ''), b.distance.replace(/^[-+]/, ''));
    return distance?.startsWith('-') ? -1 : distance === '0' ? 0 : 1;
  })[0] ?? null;
  return { symbol: 'SPX' as const, timeframe: '5m' as const, frame, nearest,
    change: frame.spx_price && frame.levels.prior_day ? pointDistance(frame.spx_price, frame.levels.prior_day.close) : null,
    age: viewAge(snap.asOfUtc, snap.isSynthetic, nowMs), state: snap.isSynthetic ? 'Synthetic' : 'Admitted' };
}
/** Only completed admitted bars through the cursor, bounded to a 20-row viewport. */
export function reviewWindow(bars: readonly OhlcvBarV2[], cursor: number): readonly OhlcvBarV2[] {
  if (!Number.isInteger(cursor) || cursor < 0 || cursor >= bars.length) return [];
  return bars.slice(Math.max(0, cursor - 19), cursor + 1);
}
