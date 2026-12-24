/** Staged capabilities. Native availability alone is not evidence validation. */
export const INDICATOR_CATALOG = [
  { type: 'ema', name: 'Exponential moving average', short: 'EMA', status: 'preview', note: 'Price-only visual preview; includes any assembled tail.' },
  { type: 'sma', name: 'Simple moving average', short: 'SMA', status: 'preview', note: 'Price-only visual preview; includes any assembled tail.' },
  { type: 'rsi', name: 'Relative strength index', short: 'RSI', status: 'unavailable', note: 'Not yet verified for the admitted chart path.' },
  { type: 'vwap', name: 'Volume weighted average price', short: 'VWAP', status: 'unavailable', note: 'Requires a verified volume and session contract.' },
  { type: 'volume', name: 'Volume', short: 'Volume', status: 'unavailable', note: 'Cash-index volume semantics are unverified.' },
] as const;
export const DRAWING_CATALOG = [
  { type: 'hline', name: 'Horizontal level', note: 'One click to place a level.' },
  { type: 'trendline', name: 'Trend line', note: 'Choose two anchors.' },
  { type: 'box', name: 'Rectangle zone', note: 'Choose two corners.' },
  { type: 'text', name: 'Text annotation', note: 'Click to type; Ctrl+Enter finishes the text.' },
] as const;
export type DrawingTool = typeof DRAWING_CATALOG[number]['type'];
export interface IndicatorSelection { id: string; type: string; name: string; length: number; visible: boolean }
export function parsePeriod(value: string): number | null {
  if (!/^\d{1,3}$/.test(value)) return null;
  const n = Number(value);
  return n >= 2 && n <= 250 ? n : null;
}
export function matchesCapability(query: string, ...values: string[]): boolean {
  return values.join(' ').toLowerCase().includes(query.trim().toLowerCase().slice(0, 100));
}
export function indicatorUnavailable(type: string, support: readonly string[] | null, ready: boolean, bars: number, period: number | null): string | null {
  const entry = INDICATOR_CATALOG.find(item => item.type === type);
  if (!entry || entry.status !== 'preview') return entry?.note ?? 'Capability unavailable.';
  if (support === null) return 'Checking native support…';
  if (!support.includes(type)) return 'Unavailable in this renderer.';
  if (!ready) return 'Waiting for current verified history.';
  if (period === null || !Number.isInteger(period) || period < 2 || period > 250) return 'Use a whole period from 2 to 250.';
  if (bars < period) return `Needs ${period} verified bars; ${bars} available.`;
  return null;
}
