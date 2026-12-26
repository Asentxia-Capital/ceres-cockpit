import type { SpxStateFrame } from '../bridge/types';

export function structureLabel(code: SpxStateFrame['breakout_state']): string {
  return code === 0 ? 'No break detected' : code === 1 ? 'Wick test' : code === 2 ? 'Close-confirmed break' : code === 3 ? 'Reclaimed level' : 'Structure unavailable';
}
function exactPrice(value: string): { coefficient: bigint; scale: number } | null {
  if (value.length > 128) return null;
  const match = /^\+?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(value);
  if (!match) return null;
  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? 0);
  const scale = fraction.length - exponent;
  if (Math.abs(scale) > 128) return null;
  const coefficient = BigInt(match[1] + fraction);
  return scale < 0 ? { coefficient: coefficient * 10n ** BigInt(-scale), scale: 0 } : { coefficient, scale };
}
function scaledPair(a: string, b: string): [bigint, bigint, number] | null {
  const left = exactPrice(a), right = exactPrice(b);
  if (!left || !right) return null;
  const scale = Math.max(left.scale, right.scale);
  return [left.coefficient * 10n ** BigInt(scale - left.scale), right.coefficient * 10n ** BigInt(scale - right.scale), scale];
}
function formatted(value: bigint, scale: number): string {
  const negative = value < 0n; const digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
  const text = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, '') : digits;
  return `${negative ? '-' : value > 0n ? '+' : ''}${text}`;
}
export function pointDistance(price: string, spot: string): string | null {
  const pair = scaledPair(price, spot);
  if (!pair) return null;
  const [a, b, scale] = pair; return formatted(a - b, scale);
}
export interface StructuralLevel { price: string; sources: string[]; distance: string; side: 'support' | 'resistance' | 'at level' }
export function nearestLevels(frame: SpxStateFrame | null, reference = frame?.spx_price): { visible: StructuralLevel[]; all: StructuralLevel[]; hidden: number; unavailable: number } {
  if (!frame || !reference) return { visible: [], all: [], hidden: 0, unavailable: 0 };
  const candidates: { price: string | null; source: string }[] = frame.levels.swings.map(p => ({ price: p.value, source: `Confirmed ${p.side}` }));
  candidates.push({ price: frame.levels.orb_high, source: 'Opening range high' }, { price: frame.levels.orb_low, source: 'Opening range low' });
  for (const range of [frame.levels.desk?.or30, frame.levels.desk?.or60]) {
    if (range) candidates.push({ price: range.high, source: `OR${range.minutes} high` }, { price: range.low, source: `OR${range.minutes} low` });
  }
  const prior = frame.levels.desk ? frame.levels.desk.prior_day : frame.levels.prior_day;
  if (prior) candidates.push({ price: prior.high, source: 'Prior session high' }, { price: prior.low, source: 'Prior session low' });
  let unavailable = 0;
  const grouped = new Map<string, StructuralLevel>();
  for (const { price, source } of candidates) {
    if (price === null) continue;
    const distance = pointDistance(price, reference);
    if (distance === null) { unavailable++; continue; }
    const key = distance === '-0' ? '0' : distance;
    const existing = grouped.get(key);
    if (existing) { if (!existing.sources.includes(source)) existing.sources.push(source); }
    else grouped.set(key, { price, sources: [source], distance, side: distance === '0' ? 'at level' : distance.startsWith('-') ? 'support' : 'resistance' });
  }
  const sorted = [...grouped.values()].sort((a, b) => { const [x, y] = scaledPair(a.price, b.price)!; return x < y ? -1 : x > y ? 1 : 0; });
  const resistance = sorted.filter(l => l.side === 'resistance');
  const support = sorted.filter(l => l.side === 'support').reverse();
  const testing = sorted.filter(l => l.side === 'at level');
  const all = [...testing, ...resistance, ...support];
  const visible = [...testing, ...resistance.slice(0, 3), ...support.slice(0, 3)];
  return { visible, all, hidden: all.length - visible.length, unavailable };
}
