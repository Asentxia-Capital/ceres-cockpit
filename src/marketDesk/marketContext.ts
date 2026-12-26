import type { DeskFreshValue, SpxStateFrame } from '../bridge/types';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { workspaceEvidence } from '../workspaces/model';
import calendar from './macroSchedule.json';
import { SESSION_ZONE } from './protocol';

const NS_PER_MS = 1_000_000n;
const dayLabel = new Intl.DateTimeFormat('en-CA', { timeZone: SESSION_ZONE, dateStyle: 'short' });

export function verifiedMarketContext(snap: BridgeSnapshot): SpxStateFrame | null {
  const { frame, bars } = workspaceEvidence(snap, false);
  return !snap.isSynthetic && bars.length > 0 && frame?.schema_version === '2.0.0'
    && !frame.ood_novelty ? frame : null;
}

export function readMarketContext(frame: SpxStateFrame | null, gapFrame: SpxStateFrame | null, now: number) {
  const asOf = BigInt(now) * NS_PER_MS;
  const fresh = (item?: DeskFreshValue | null) => item && BigInt(item.fresh_until_utc) >= asOf ? Number(item.value) : null;
  const ratios = frame && BigInt(frame.as_of_utc) <= asOf ? frame.desk_volatility : null;
  const liveRatios = ratios?.sources.some(source => /synthetic|demo/i.test(source)) ? null : ratios;
  return {
    vix1d: fresh(liveRatios?.vix1d_vix),
    vix9d: fresh(liveRatios?.vix9d_vix),
    gap: fresh(gapFrame && BigInt(gapFrame.as_of_utc) <= asOf ? gapFrame.levels.desk?.opening_gap : null),
  };
}

export function macroContext(now: number) {
  if (now < calendar.observedMs) return null;
  const covered = now >= calendar.coverageStartMs && now < calendar.coverageEndMs;
  const date = dayLabel.format(now);
  const today = covered ? calendar.events.filter(event => dayLabel.format(event.scheduledMs) === date) : [];
  const next = calendar.events.find(event => event.scheduledMs > now && !today.includes(event));
  return { covered, today, next, revision: calendar.revision, observedMs: calendar.observedMs };
}
