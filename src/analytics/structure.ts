import type { OHLCV } from '@luxalgo/vela';
import { assertDemoQuant } from '../bridge/quantGuard';
import type { SymbolSpec } from '../data/symbols';
import { etDayStart } from '../data/time';

/** Demo preview only. Live Bridge mode must not call this. */

export type Bias = 'up' | 'down' | 'flat';

export interface Zone {
  low: number;
  high: number;
  kind: 'supply' | 'demand';
  side: 'above' | 'below';
  strength: number;
  fatigue: number;
}

export interface Gap {
  time: number;
  top: number;
  bottom: number;
  side: 'bull' | 'bear';
}

export interface StructureMark {
  time: number;
  price: number;
  kind: 'BOS' | 'CHoCH';
  side: 'bull' | 'bear';
}

export interface Analysis {
  last: number;
  open: number;
  vwap: number;
  trend: Bias;
  structure: Bias;
  vwapSide: 'above' | 'below' | 'at';
  zones: Zone[];
  gaps: Gap[];
  marks: StructureMark[];
  callWall: number;
  putWall: number;
  gammaFlip: number;
  gammaFlipConfirmed: boolean;
  expectedMove: number;
  trap: string | null;
  atr: number;
}

const EMPTY: Analysis = {
  last: 0,
  open: 0,
  vwap: 0,
  trend: 'flat',
  structure: 'flat',
  vwapSide: 'at',
  zones: [],
  gaps: [],
  marks: [],
  callWall: 0,
  putWall: 0,
  gammaFlip: 0,
  gammaFlipConfirmed: false,
  expectedMove: 0,
  trap: null,
  atr: 0,
};

function ema(values: number[], length: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (length + 1);
  let e = values[0]!;
  for (let i = 1; i < values.length; i++) e = values[i]! * k + e * (1 - k);
  return e;
}

function atr(bars: readonly OHLCV[], length = 14): number {
  if (bars.length < 2) return 0;
  const start = Math.max(1, bars.length - length);
  let sum = 0;
  let n = 0;
  for (let i = start; i < bars.length; i++) {
    const bar = bars[i]!;
    const prev = bars[i - 1]!.close;
    const tr = Math.max(bar.high - bar.low, Math.abs(bar.high - prev), Math.abs(bar.low - prev));
    sum += tr;
    n += 1;
  }
  return n ? sum / n : 0;
}

function sessionVwap(bars: readonly OHLCV[]): number {
  const last = bars[bars.length - 1];
  if (!last) return 0;
  const dayStart = etDayStart(last.time);
  let pv = 0;
  let vol = 0;
  for (const bar of bars) {
    if (bar.time < dayStart) continue;
    const tp = (bar.high + bar.low + bar.close) / 3;
    const v = bar.volume && bar.volume > 0 ? bar.volume : 1;
    pv += tp * v;
    vol += v;
  }
  return vol ? pv / vol : last.close;
}

interface Swing {
  index: number;
  price: number;
  kind: 'high' | 'low';
}

function swings(bars: readonly OHLCV[]): Swing[] {
  const out: Swing[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const b = bars[i]!;
    let hi = true;
    let lo = true;
    for (const j of [i - 2, i - 1, i + 1, i + 2]) {
      if (b.high < bars[j]!.high) hi = false;
      if (b.low > bars[j]!.low) lo = false;
    }
    if (hi) out.push({ index: i, price: b.high, kind: 'high' });
    if (lo) out.push({ index: i, price: b.low, kind: 'low' });
  }
  return out;
}

function zonesFrom(bars: readonly OHLCV[], last: number): Zone[] {
  const found = swings(bars);
  const thick = Math.max(last * 0.0008, 0.05);
  const clusters: { kind: Swing['kind']; price: number; index: number; touches: number; lastTouch: number }[] = [];
  for (const swing of found) {
    const near = clusters.find((c) => c.kind === swing.kind && Math.abs(c.price - swing.price) <= thick * 1.4);
    if (near) {
      near.price = (near.price + swing.price) / 2;
      near.index = swing.index;
    } else {
      clusters.push({ kind: swing.kind, price: swing.price, index: swing.index, touches: 1, lastTouch: swing.index });
    }
  }
  for (const cluster of clusters) {
    for (let i = cluster.index; i < bars.length; i++) {
      const bar = bars[i]!;
      if (bar.low <= cluster.price + thick && bar.high >= cluster.price - thick) {
        cluster.touches += 1;
        cluster.lastTouch = i;
      }
    }
  }
  const lastIndex = bars.length - 1;
  const zones: Zone[] = clusters.map((c) => {
    const side: Zone['side'] = c.price >= last ? 'above' : 'below';
    return {
      low: c.price - thick,
      high: c.price + thick,
      kind: c.kind === 'high' ? 'supply' : 'demand',
      side,
      strength: Math.max(1, Math.min(5, c.touches)),
      fatigue: Math.max(0, Math.min(1, (lastIndex - c.lastTouch) / 40)),
    };
  });
  const above = zones.filter((z) => z.side === 'above').sort((a, b) => a.low - b.low).slice(0, 2);
  const below = zones.filter((z) => z.side === 'below').sort((a, b) => b.high - a.high).slice(0, 2);
  return [...below, ...above];
}

function gapsFrom(bars: readonly OHLCV[]): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 2; i < bars.length; i++) {
    const older = bars[i - 2]!;
    const newer = bars[i]!;
    if (newer.low > older.high) {
      let open = true;
      for (let j = i + 1; j < bars.length; j++) {
        if (bars[j]!.low <= older.high) {
          open = false;
          break;
        }
      }
      if (open) gaps.push({ time: newer.time, top: newer.low, bottom: older.high, side: 'bull' });
    } else if (newer.high < older.low) {
      let open = true;
      for (let j = i + 1; j < bars.length; j++) {
        if (bars[j]!.high >= older.low) {
          open = false;
          break;
        }
      }
      if (open) gaps.push({ time: newer.time, top: older.low, bottom: newer.high, side: 'bear' });
    }
  }
  return gaps.slice(-5);
}

function marksFrom(bars: readonly OHLCV[]): { marks: StructureMark[]; structure: Bias } {
  const found = swings(bars);
  let trend: Bias = 'flat';
  const marks: StructureMark[] = [];
  for (const swing of found) {
    for (let j = swing.index + 1; j < bars.length; j++) {
      const bar = bars[j]!;
      const bull = swing.kind === 'high' && bar.close > swing.price;
      const bear = swing.kind === 'low' && bar.close < swing.price;
      if (!bull && !bear) continue;
      const side: 'bull' | 'bear' = bull ? 'bull' : 'bear';
      const against = (side === 'bull' && trend === 'down') || (side === 'bear' && trend === 'up');
      marks.push({
        time: bar.time,
        price: swing.price,
        kind: against ? 'CHoCH' : 'BOS',
        side,
      });
      trend = side === 'bull' ? 'up' : 'down';
      break;
    }
  }
  const last = marks[marks.length - 1];
  const structure: Bias = !last ? 'flat' : last.side === 'bull' ? 'up' : 'down';
  return { marks: marks.slice(-4), structure };
}

export function analyze(bars: readonly OHLCV[], spec: SymbolSpec, vix1d: number): Analysis {
  assertDemoQuant('analyze');
  if (bars.length < 5) return { ...EMPTY, last: bars[bars.length - 1]?.close ?? spec.start };
  const lastBar = bars[bars.length - 1]!;
  const last = lastBar.close;
  const closes = bars.map((b) => b.close);
  const fast = ema(closes, 20);
  const slow = ema(closes, 50);
  const spread = Math.abs(fast - slow) / last;
  const trend: Bias = spread < 0.00015 ? 'flat' : fast >= slow ? 'up' : 'down';
  const vwap = sessionVwap(bars);
  const vwapBand = Math.abs(last - vwap) / last;
  const vwapSide: Analysis['vwapSide'] = vwapBand < 0.0002 ? 'at' : last >= vwap ? 'above' : 'below';
  const range = atr(bars);
  const zones = zonesFrom(bars, last);
  const { marks, structure } = marksFrom(bars);
  const step = spec.strikeStep;
  const callWall = Math.ceil((last + step * 0.6) / step) * step;
  const putWall = Math.floor((last - step * 0.6) / step) * step;
  const gammaFlip = (callWall + putWall) / 2;
  const crosses = lastBar.low < gammaFlip && lastBar.high > gammaFlip;
  const tail = bars.slice(-3);
  const sameSide = tail.every((b) => b.close > gammaFlip) || tail.every((b) => b.close < gammaFlip);
  const expectedMove = last * (vix1d / 100) / Math.sqrt(252);
  const body = Math.abs(lastBar.close - lastBar.open);
  const wickUp = lastBar.high - Math.max(lastBar.open, lastBar.close);
  const wickDn = Math.min(lastBar.open, lastBar.close) - lastBar.low;
  let trap: string | null = null;
  if (wickUp > body * 1.8 && wickUp > range * 0.45) {
    trap = 'Upper wick failed to hold — possible fakeout through the high. Advisory only.';
  } else if (wickDn > body * 1.8 && wickDn > range * 0.45) {
    trap = 'Lower wick was bought back — possible fakeout under the low. Advisory only.';
  }
  const dayStart = etDayStart(lastBar.time);
  const dayOpen = bars.find((b) => b.time >= dayStart)?.open ?? lastBar.open;
  return {
    last,
    open: dayOpen,
    vwap,
    trend,
    structure,
    vwapSide,
    zones,
    gaps: gapsFrom(bars),
    marks,
    callWall,
    putWall,
    gammaFlip,
    gammaFlipConfirmed: !crosses && sameSide,
    expectedMove,
    trap,
    atr: range,
  };
}

export function nearestZone(analysis: Analysis): Zone | null {
  if (analysis.zones.length === 0) return null;
  return analysis.zones.reduce((best, zone) => {
    const dist = Math.min(Math.abs(analysis.last - zone.low), Math.abs(analysis.last - zone.high));
    const bestDist = Math.min(Math.abs(analysis.last - best.low), Math.abs(analysis.last - best.high));
    return dist < bestDist ? zone : best;
  });
}

export function zoneDistance(analysis: Analysis): { points: number; pct: number; inside: boolean } {
  const zone = nearestZone(analysis);
  if (!zone || !analysis.last) return { points: 0, pct: 0, inside: false };
  const inside = analysis.last >= zone.low && analysis.last <= zone.high;
  const points = inside ? 0 : Math.min(Math.abs(analysis.last - zone.low), Math.abs(analysis.last - zone.high));
  return { points, pct: points / analysis.last, inside };
}

export interface AlignmentCell {
  label: '1m' | '5m' | '15m' | '1h' | 'D';
  trend: Bias;
  structure: Bias;
  vwap: Analysis['vwapSide'];
}

export function alignmentOf(partial: Pick<Analysis, 'trend' | 'structure' | 'vwapSide'>, label: AlignmentCell['label']): AlignmentCell {
  return { label, trend: partial.trend, structure: partial.structure, vwap: partial.vwapSide };
}
