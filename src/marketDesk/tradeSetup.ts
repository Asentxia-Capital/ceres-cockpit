import type { LevelLifecycle, SpxStateFrame } from '../bridge/types';
import type { OhlcvBarV2 } from '../bridge/v2';
import { nearestLevels, pointDistance, type StructuralLevel } from '../chart/structure';
import type { Sample } from './protocol';

type Side = 'upside' | 'downside';
type Direction = Side | 'range';
type Basis = 'opening range' | 'confirmed swing';
type Scenario = {
  side: Side;
  edge: string;
  beyondEdge: boolean;
  state: LevelLifecycle | null;
  targets: readonly StructuralLevel[];
};

const NS_PER_MS = 1_000_000n;
const FIVE_MINUTES_NS = 300_000_000_000n;
// Keep this watch lifetime at or inside OwnerMarket's quote freshness limit.
export const OWNER_QUOTE_FRESH_MS = 20_000;

export type TradeSetup =
  | { kind: 'withheld'; reason: string }
  | { kind: 'watch'; direction: Direction; basis: Basis; minutes?: 30 | 60; close: string; barEnd: string; expiresAtMs: number; scenarios: readonly Scenario[] };

export function setupStatus(setup: TradeSetup) {
  if (setup.kind === 'withheld') return 'Withheld';
  if (setup.scenarios.every(scenario => scenario.state === 'invalidated')) return 'Invalidated';
  return setup.scenarios.some(scenario => scenario.state === 'retest-held' && scenario.beyondEdge)
    ? 'Retest confirmed' : 'Wait for confirmation';
}

export function setupCondition(scenario: Scenario, minutes?: 30 | 60) {
  if (scenario.state === 'invalidated') return 'Invalidated';
  if (scenario.state === 'retest-held') return 'Held';
  if (scenario.state === 'broken' || (!minutes && scenario.beyondEdge)) return 'Retest';
  return 'Trigger';
}

const nyDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

function ns(value: string | number): bigint | null {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  return /^\d{1,19}$/.test(String(value)) ? BigInt(value) : null;
}

function positive(value: string | null): value is string {
  return Boolean(value && pointDistance(value, '0')?.startsWith('+'));
}

function withheld(reason: string): TradeSetup {
  return { kind: 'withheld', reason };
}

function swingRange(levels: SpxStateFrame['levels'], start: bigint) {
  const eligible = levels.swings.filter(pivot => {
    const clock = ns(pivot.available_time_utc);
    return clock !== null && clock < start;
  });
  eligible.sort((a, b) => b.confirmed_index - a.confirmed_index);
  return {
    high: eligible.find(pivot => pivot.side === 'high')?.value ?? null,
    low: eligible.find(pivot => pivot.side === 'low')?.value ?? null,
  };
}

// Called with the frame and history from the same verified Owner Desk snapshot.
// Use the completed bar even when the frame's price is a later, alerting-only quote.
export function tradeSetup(
  frame: SpxStateFrame | null,
  bar: OhlcvBarV2 | undefined,
  sample: Sample | undefined,
  needsSignIn: boolean,
  nowMs: number,
): TradeSetup {
  if (!sample) return withheld('Waiting for the active chart.');
  if (sample.ticker !== 'SPX' || sample.interval !== '5m') return withheld('Select SPX on the 5-minute chart.');
  if (sample.owner?.state === 'closed') return withheld('Market closed. Setups resume during the regular cash session.');
  if (!sample.owner || sample.owner.state !== 'live' || sample.owner.session !== 'regular') {
    return withheld('Waiting for fresh regular-session SPX data.');
  }
  const { asOfMs: readMs, quoteMs } = sample.owner;
  if (quoteMs === null || !Number.isSafeInteger(quoteMs) || !Number.isSafeInteger(readMs)
      || !Number.isSafeInteger(nowMs) || quoteMs <= 0 || quoteMs > readMs || readMs > nowMs
      || nowMs - quoteMs >= OWNER_QUOTE_FRESH_MS) {
    return withheld('Waiting for a fresh timestamped SPX quote.');
  }
  if (!frame || frame.sentinel !== 'GREEN' || frame.ood_novelty || !bar) {
    return withheld(needsSignIn
      ? 'Open the evidence bridge’s private launch link to enable verified SPX structure.'
      : 'Waiting for verified SPX structure and matching committed bars.');
  }
  if (frame.market_state && (frame.market_state.tradability !== 'active'
      || frame.market_state.sentinel_status !== 'GREEN' || frame.market_state.session !== 'rth')) {
    return withheld('The verified market state is withholding setups.');
  }

  const start = ns(bar.start_time_utc);
  const end = ns(bar.end_time_utc);
  const available = ns(bar.available_time_utc);
  const asOf = ns(frame.as_of_utc);
  const ownerAsOf = BigInt(readMs) * NS_PER_MS;
  if (start === null || end === null || available === null || asOf === null || asOf / NS_PER_MS > BigInt(nowMs)
      || end - start !== FIVE_MINUTES_NS || available < end || available > asOf || end > ownerAsOf
      || nyDay.format(Number(end / NS_PER_MS)) !== nyDay.format(Number(asOf / NS_PER_MS))) {
    return withheld('Waiting for completed SPX evidence from the current cash session.');
  }
  // A current quote or a matching earlier prefix cannot stand in for the next bar.
  const nextClose = end + FIVE_MINUTES_NS;
  if (asOf >= nextClose || BigInt(nowMs) * NS_PER_MS >= nextClose) {
    return withheld('Waiting for the latest completed 5m SPX bar to be verified.');
  }

  const desk = frame.levels.desk;
  if (desk && (desk.bar_end_utc !== bar.end_time_utc || desk.session_date !== sample.date)) {
    return withheld('Waiting for structure tied to the latest completed SPX bar.');
  }
  const range = desk?.or60 ?? desk?.or30;
  const orbHigh = range?.high ?? frame.levels.orb_high;
  const orbLow = range?.low ?? frame.levels.orb_low;
  const basis: Basis = orbHigh === null && orbLow === null ? 'confirmed swing' : 'opening range';
  const { high, low } = basis === 'confirmed swing'
    ? swingRange(frame.levels, start)
    : { high: orbHigh, low: orbLow };
  if (!positive(high) || !positive(low) || !pointDistance(high, low)?.startsWith('+') || !positive(bar.close)) {
    return withheld('Waiting for a completed opening range or a confirmed swing pair.');
  }
  const above = pointDistance(bar.close, high)?.startsWith('+');
  const below = pointDistance(bar.close, low)?.startsWith('-');
  const direction = above ? 'upside' : below ? 'downside' : 'range';
  const sides: Side[] = direction === 'range' ? ['upside', 'downside'] : [direction];
  const levels = {
    ...frame.levels,
    swings: frame.levels.swings.filter(pivot => {
      const clock = ns(pivot.available_time_utc);
      return clock !== null && clock <= asOf;
    }),
  };
  const scenarios = sides.map(side => {
    const upward = side === 'upside';
    const edge = upward ? high : low;
    const beyondEdge = direction === side;
    const state = (upward ? range?.high_state : range?.low_state) ?? null;
    const reference = beyondEdge ? bar.close : edge;
    const { all } = nearestLevels({ ...frame, levels }, reference);
    const targets = all.filter(level => level.side === (upward ? 'resistance' : 'support') && positive(level.price)).slice(0, 2);
    return { side, edge, beyondEdge, state, targets };
  });
  const expiresAtMs = Math.min(quoteMs + OWNER_QUOTE_FRESH_MS, Number(nextClose / NS_PER_MS));
  return { kind: 'watch', direction, basis, ...(range && { minutes: range.minutes }),
    close: bar.close, barEnd: bar.end_time_utc, expiresAtMs, scenarios };
}
