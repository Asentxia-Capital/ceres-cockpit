import type { BridgeSnapshot } from '../bridge/useBridge';
import type { SpxStateFrame } from '../bridge/types';
import { workspaceEvidence } from '../workspaces/model';
import type { Sample } from './protocol';

const NS_PER_MS = 1_000_000n;
const FIVE_MINUTES_NS = 300_000_000_000n;
const PRICE_FIELDS = ['open', 'high', 'low', 'close'] as const;

/** The chart is a display projection. Only the existing bridge can admit structure. */
export function ownerStructureFrame(snap: BridgeSnapshot, sample?: Sample): SpxStateFrame | null {
  if (snap.isSynthetic || sample?.ticker !== 'SPX' || sample.interval !== '5m'
    || !sample.owner || ['unavailable', 'delayed'].includes(sample.owner.state)) return null;
  const { frame, bars } = workspaceEvidence(snap, false);
  if (!frame || bars.length === 0) return null;
  const visible = new Map(sample.bars.map(bar => [bar.time, bar]));
  // Compare the entire admitted prefix, so corrections or a different price tape
  // cannot borrow the bridge's evidence just by sharing SPX and a timestamp.
  for (const bar of bars) {
    const start = BigInt(bar.start_time_utc);
    const end = BigInt(bar.end_time_utc);
    if (bar.source !== 'moomoo' || start % NS_PER_MS !== 0n
      || end - start !== FIVE_MINUTES_NS || end > BigInt(sample.owner.asOfMs) * NS_PER_MS) return null;
    const local = visible.get(Number(start / NS_PER_MS));
    if (!local || PRICE_FIELDS.some(field => local[field] !== Number(bar[field]))) return null;
  }
  return frame;
}
