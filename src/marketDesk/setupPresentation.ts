import type { OhlcvBarV2 } from '../bridge/v2';
import { pointDistance } from '../chart/structure';
import type { Sample } from './protocol';
import { OWNER_QUOTE_FRESH_MS, type TradeSetup } from './tradeSetup';

type Watch = Extract<TradeSetup, { kind: 'watch' }>;
type Scenario = Watch['scenarios'][number];

export interface SetupLevel {
  id: string;
  label: string;
  chartLabel: string;
  price: string;
  role: 'edge' | 'target';
  detail: string;
}

export interface SetupPresentation {
  phase: 'unavailable' | 'stale' | 'watch' | 'retest' | 'preview' | 'held' | 'risk' | 'failed';
  title: string;
  detail: string;
  location?: string;
  movement?: string;
  barEnd?: string;
  levels: SetupLevel[];
}

function edgeLevel(scenario: Scenario, basis: string, watchingBoth: boolean): SetupLevel {
  const up = scenario.side === 'upside';
  const side = up ? 'Upside' : 'Downside';
  const held = scenario.state === 'retest-held';
  const waitingForRetest = scenario.state === 'broken';
  const label = watchingBoth ? `${side} edge` : held ? 'Invalidation' : waitingForRetest ? 'Retest level' : 'Trigger level';
  const edge = `${basis} ${up ? 'high' : 'low'}`;
  const invalidation = `A completed 5m close ${up ? 'at or below' : 'at or above'} this level invalidates a confirmed break.`;
  const detail = held || waitingForRetest
    ? `${edge}. ${invalidation}`
    : `${edge}. Watch for a completed close ${up ? 'above' : 'below'} this level${scenario.state !== null ? ' by the ATR buffer' : ''}. ${invalidation}`;
  return { id: scenario.side, label, chartLabel: held ? 'Invalidation' : `${side} edge`, price: scenario.edge, role: 'edge', detail };
}

export function presentSetup(setup: TradeSetup, sample?: Sample, previous?: OhlcvBarV2, now = Date.now()): SetupPresentation {
  if (setup.kind === 'withheld') {
    const quote = sample?.owner;
    const stale = quote?.state === 'live' && (quote.quoteMs === null || quote.quoteMs > now || now - quote.quoteMs >= OWNER_QUOTE_FRESH_MS);
    return { phase: stale ? 'stale' : 'unavailable', title: stale ? 'Setup paused · Stale quote' : 'Setup unavailable', detail: setup.reason, levels: [] };
  }

  const basis = setup.minutes ? `OR${setup.minutes}` : setup.basis === 'opening range' ? 'opening range' : 'swing range';
  const location = setup.direction === 'range' ? `Inside ${basis}` : `${setup.direction === 'upside' ? 'Above' : 'Below'} ${basis}`;
  const movement = previous && BigInt(previous.end_time_utc) + 300_000_000_000n === BigInt(setup.barEnd)
    ? pointDistance(setup.close, previous.close) ?? undefined : undefined;
  const context = { barEnd: setup.barEnd, location, movement };
  const failed = setup.scenarios.filter(scenario => scenario.state === 'invalidated');
  if (failed.length > 0) {
    const sides = failed.map(scenario => `${scenario.side} ${scenario.edge}`).join(' and ');
    return { ...context, phase: 'failed', title: 'Failed breakout',
      detail: `Committed 5m close invalidated the ${basis} ${sides} break${failed.length > 1 ? 's' : ''}.`, levels: [] };
  }

  if (setup.direction === 'range') {
    return { ...context, phase: 'watch', title: 'Watching both range edges',
      detail: 'Wait for a completed break beyond an edge.', levels: setup.scenarios.map(scenario => edgeLevel(scenario, basis, true)) };
  }

  const scenario = setup.scenarios[0];
  const up = scenario.side === 'upside';
  const level = edgeLevel(scenario, basis, false);
  const target = scenario.targets[0];
  const levels: SetupLevel[] = target ? [level, { id: `target-${scenario.side}`, label: 'Next level', chartLabel: 'Next level',
    price: target.price, role: 'target', detail: `${target.sources.join(' · ')}. ${target.distance} pts from the completed close.` }] : [level];
  const invalidates = up ? '≤' : '≥';
  const holds = up ? 'above' : 'below';
  // A fresh quote can preview a revisit, but cannot confirm a retest or a failure.
  const atEdge = sample?.owner?.priceBasis === 'quote'
    && (up ? sample.price <= Number(scenario.edge) : sample.price >= Number(scenario.edge));
  if (scenario.state === 'retest-held') {
    if (atEdge) {
      return { ...context, phase: 'risk', title: 'Invalidation under test',
        detail: `Quote preview. A 5m close ${invalidates} ${scenario.edge} invalidates the held retest.`, levels };
    }
    return { ...context, phase: 'held', title: `${basis} retest confirmed`,
      detail: `Invalidates on a 5m close ${invalidates} ${scenario.edge}.`, levels };
  }
  if (scenario.state === 'broken') {
    return { ...context, phase: atEdge ? 'preview' : 'retest', title: atEdge ? 'Retest in progress' : 'Break confirmed · Waiting for retest',
      detail: atEdge ? `Quote preview. A 5m close must hold ${holds} ${scenario.edge}.`
        : `Watch for a retest and a completed 5m close ${holds} ${scenario.edge}.`, levels };
  }
  return { ...context, phase: 'watch', title: 'Watching the breakout level',
    detail: `Wait for a completed 5m close ${holds} ${scenario.edge}${scenario.state !== null ? ' by the ATR buffer' : ''}.`, levels };
}
