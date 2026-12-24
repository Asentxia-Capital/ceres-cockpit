import type { Analysis } from './structure';
import { nearestZone } from './structure';

export function whyMoving(symbol: string, analysis: Analysis, headline?: string): { line: string; body: string } {
  const zone = nearestZone(analysis);
  const where = zone
    ? `${zone.kind} ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}`
    : 'session VWAP';
  const line = headline ?? `${symbol} is trading into ${where}.`;
  const trend = analysis.trend === 'flat' ? 'Trend is flat' : `Trend is ${analysis.trend}`;
  const struct = analysis.structure === 'flat' ? 'structure has not committed' : `structure is ${analysis.structure}`;
  const flip = analysis.gammaFlipConfirmed
    ? 'Gamma flip has accepted a side on recent closes.'
    : 'Gamma flip: crossing not confirmed.';
  const body = [
    `${symbol} last ${analysis.last.toFixed(2)} versus VWAP ${analysis.vwap.toFixed(2)}.`,
    `${trend}; ${struct}.`,
    analysis.trap ?? 'No wick-trap is active on the last bar.',
    flip,
    'Advisory only — a watch narrative, not an order.',
  ].join(' ');
  return { line, body };
}

export function playbook(analysis: Analysis): { watch: string; confirm: string; invalid: string } {
  const zone = nearestZone(analysis);
  const watch = zone
    ? `Nearest ${zone.kind} is ${zone.low.toFixed(2)}–${zone.high.toFixed(2)}. Strength ${zone.strength}/5, fatigue ${(zone.fatigue * 100).toFixed(0)}%. Two zones each side of price stay on the chart.`
    : `No swing zone is close. VWAP at ${analysis.vwap.toFixed(2)} is the reference.`;
  const confirm =
    analysis.trend === 'down'
      ? 'Confirmation to watch: a close that holds under the zone, with structure and VWAP still pointing down.'
      : 'Confirmation to watch: a close that holds above the zone, with structure and VWAP still pointing up.';
  const invalid = 'Invalidation to watch: a close through the zone the other way, or a CHoCH against the active structure. Nothing here blocks a setup.';
  return { watch, confirm, invalid };
}
