import { playbook, whyMoving } from '../analytics/narrative';
import { quoteContract, rankContracts, ticketLine, type ContractQuote, type OptSide } from '../analytics/contracts';
import {
  alignmentOf,
  analyze,
  zoneDistance,
  type AlignmentCell,
  type Analysis,
  type Bias,
} from '../analytics/structure';
import { bus } from '../data/bus';
import { FEED_STACK } from '../data/feedStack';
import { tape, type SessionName } from '../data/market';
import { SYMBOLS, specFor } from '../data/symbols';
import type { TapeItem, TapeKind } from '../data/tape';
import { guardian, type JournalEntry, type Position } from '../journal/guardian';

export type SetupFilter = 'trend' | 'reversal' | 'golden' | 'catalyst' | 'odte';
export type Sentinel = 'green' | 'amber' | 'red';
export type Regime = 'Pin' | 'Neutral' | 'Expansion';

export interface HeatRow {
  ticker: string;
  name: string;
  price: number;
  changePct: number;
  freshnessMs: number;
  distance: number;
  distancePct: number;
  inside: boolean;
  spark: number[];
  tags: SetupFilter[];
  score: number;
  pinned: boolean;
  muted: boolean;
  openLots: number;
}

export interface Divergence {
  active: boolean;
  note: string;
  price: number;
  flow: number;
}

export interface TradePlan {
  bias: 'long' | 'short' | 'flat';
  thesis: string;
  invalidation: string;
  score: number;
}

export interface Snapshot {
  symbol: string;
  timeframe: string;
  session: SessionName;
  playing: boolean;
  speed: number;
  clean: boolean;
  sentinel: Sentinel;
  staleForced: boolean;
  tickAgeMs: number;
  feedStack: string;
  vix1d: number;
  expectedMove: number;
  expectedMovePct: number;
  regime: Regime;
  rows: HeatRow[];
  filters: SetupFilter[];
  alignment: AlignmentCell[];
  analysis: Analysis;
  why: { line: string; body: string };
  playbook: { watch: string; confirm: string; invalid: string };
  trap: string | null;
  divergence: Divergence;
  contracts: ContractQuote[];
  contractSide: 'auto' | OptSide;
  positions: Position[];
  journal: JournalEntry[];
  dayPnl: number;
  openDebit: number;
  plan: TradePlan;
  modelScore: number;
  tape: TapeItem[];
  tapeFilters: TapeKind[];
  toast: { text: string; at: number } | null;
}

const PLAN_KEY = 'ceres.plan.v1';

function loadPlan(): TradePlan {
  try {
    const raw = localStorage.getItem(PLAN_KEY);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw) as TradePlan;
    return {
      bias: parsed.bias ?? 'flat',
      thesis: parsed.thesis ?? '',
      invalidation: parsed.invalidation ?? '',
      score: Number.isFinite(parsed.score) ? parsed.score : 50,
    };
  } catch {
    return { bias: 'flat', thesis: '', invalidation: '', score: 50 };
  }
}

function savePlan(plan: TradePlan): void {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
  } catch {
    /* private mode */
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function agrees(cell: AlignmentCell): boolean {
  if (cell.trend === 'flat') return false;
  const vwap: Bias = cell.vwap === 'above' ? 'up' : cell.vwap === 'below' ? 'down' : 'flat';
  return cell.trend === cell.structure && cell.trend === vwap;
}

const state = {
  symbol: 'SPX',
  timeframe: '5',
  session: 'extended' as SessionName,
  clean: false,
  staleForced: false,
  filters: new Set<SetupFilter>(),
  tapeFilters: new Set<TapeKind>(),
  pins: new Set<string>(),
  mutes: new Set<string>(),
  plan: loadPlan(),
  contractSide: 'auto' as 'auto' | OptSide,
  toast: null as { text: string; at: number } | null,
};

let snapshot: Snapshot = build();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function sideFor(analysis: Analysis): OptSide {
  if (state.contractSide !== 'auto') return state.contractSide;
  if (state.plan.bias === 'short') return 'P';
  if (state.plan.bias === 'long') return 'C';
  return analysis.trend === 'down' ? 'P' : 'C';
}

function build(): Snapshot {
  const now = Date.now();
  const session = state.session;
  const activeSpec = specFor(state.symbol) ?? SYMBOLS[0]!;
  const activeBars = tape.bars(activeSpec.ticker, state.timeframe, session, 280);
  const analysis = analyze(activeBars, activeSpec, tape.vix1d);
  const alignTfs: { tf: string; label: AlignmentCell['label'] }[] = [
    { tf: '1', label: '1m' },
    { tf: '5', label: '5m' },
    { tf: '15', label: '15m' },
    { tf: '60', label: '1h' },
    { tf: '1D', label: 'D' },
  ];
  const alignment = alignTfs.map(({ tf, label }) => {
    const part = analyze(tape.bars(activeSpec.ticker, tf, session, 160), activeSpec, tape.vix1d);
    return alignmentOf(part, label);
  });
  const modelScore = Math.round((alignment.filter(agrees).length / alignment.length) * 100);
  const recent = tape.items.filter((item) => now - item.ts < 5 * 60_000);
  const headline = [...tape.items].reverse().find((item) => item.symbol === activeSpec.ticker && item.kind === 'headline');
  const rows = SYMBOLS.map((spec) => {
    const bars = tape.bars(spec.ticker, '5', session, 160);
    const view = analyze(bars, spec, tape.vix1d);
    const dist = zoneDistance(view);
    const tags: SetupFilter[] = [];
    const vwapBias: Bias = view.vwapSide === 'above' ? 'up' : view.vwapSide === 'below' ? 'down' : 'flat';
    if (view.trend !== 'flat' && view.trend === view.structure && view.trend === vwapBias) tags.push('trend');
    if (dist.inside || dist.pct < 0.0015) tags.push('reversal');
    if (recent.some((item) => item.symbol === spec.ticker && item.kind === 'golden')) tags.push('golden');
    if (recent.some((item) => item.symbol === spec.ticker && (item.kind === 'headline' || item.kind === 'halt'))) tags.push('catalyst');
    if (view.expectedMove > 0 && Math.abs(view.last - view.open) / view.expectedMove > 0.45) tags.push('odte');
    const weights: Record<SetupFilter, number> = { trend: 30, reversal: 26, golden: 22, catalyst: 16, odte: 20 };
    const score = tags.reduce((sum, tag) => sum + weights[tag], 0) + Math.min(18, Math.abs(tape.changePct(spec.ticker)) * 800);
    return {
      ticker: spec.ticker,
      name: spec.name,
      price: tape.price(spec.ticker),
      changePct: tape.changePct(spec.ticker),
      freshnessMs: Math.max(0, now - tape.touchedAt(spec.ticker)),
      distance: dist.points,
      distancePct: dist.pct,
      inside: dist.inside,
      spark: bars.slice(-28).map((b) => b.close),
      tags,
      score,
      pinned: state.pins.has(spec.ticker),
      muted: state.mutes.has(spec.ticker),
      openLots: guardian.positions.filter((p) => p.symbol === spec.ticker).length,
    } satisfies HeatRow;
  });
  const selected = state.filters;
  rows.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.muted !== b.muted) return a.muted ? 1 : -1;
    if (selected.size) {
      const am = a.tags.some((tag) => selected.has(tag));
      const bm = b.tags.some((tag) => selected.has(tag));
      if (am !== bm) return am ? -1 : 1;
    }
    return b.score - a.score;
  });

  const prints = tape.items.filter((item) => item.symbol === activeSpec.ticker && item.premium && now - item.ts < 3 * 60_000);
  const flow = prints.reduce((sum, item) => sum + (item.side === 'P' ? -(item.premium ?? 0) : item.premium ?? 0), 0);
  const closes = activeBars.map((b) => b.close);
  const priceDelta = closes.length > 8 ? (closes[closes.length - 1]! - closes[closes.length - 8]!) / closes[closes.length - 8]! : 0;
  const flowSign = flow === 0 ? 0 : Math.sign(flow);
  const priceSign = Math.abs(priceDelta) < 0.0004 ? 0 : Math.sign(priceDelta);
  const diverge = flowSign !== 0 && priceSign !== 0 && flowSign !== priceSign;
  const divergence: Divergence = {
    active: diverge,
    price: priceDelta,
    flow,
    note: diverge
      ? 'Price and option premium are leaning opposite ways. Flow is not confirming the move. Advisory only.'
      : prints.length
        ? 'Flow and price are leaning the same way on the recent prints.'
        : 'Flow quiet — radar is waiting for fresh premium.',
  };

  let openPnl = 0;
  let openDebit = 0;
  for (const position of guardian.positions) {
    const spec = specFor(position.symbol);
    const spot = tape.price(position.symbol);
    if (!spec || !spot) continue;
    const em = analyze(tape.bars(position.symbol, '5', session, 80), spec, tape.vix1d).expectedMove;
    if (position.side === 'C') {
      position.peakSpot = Math.max(position.peakSpot, spot);
      if (position.peakSpot - position.entrySpot > em * 0.25) {
        position.trail = Math.max(position.trail, position.peakSpot - em * 0.3);
      }
    } else {
      position.peakSpot = Math.min(position.peakSpot, spot);
      if (position.entrySpot - position.peakSpot > em * 0.25) {
        position.trail = Math.min(position.trail, position.peakSpot + em * 0.3);
      }
    }
    const live = quoteContract(spec, spot, position.strike, position.side).mid;
    openPnl += (live - position.entryMid) * position.multiplier;
    openDebit += position.entryMid * position.multiplier;
  }

  const age = now - tape.lastTickAt;
  const sentinel: Sentinel = state.staleForced ? 'red' : age < 2000 ? 'green' : age < 8000 ? 'amber' : 'red';
  const toast = state.toast && now - state.toast.at < 6500 ? state.toast : null;
  const side = sideFor(analysis);
  const movePct = analysis.last ? analysis.expectedMove / analysis.last : 0;
  const pinnedToFlip = analysis.last && Math.abs(analysis.last - analysis.gammaFlip) / analysis.last < 0.0015;
  const regime: Regime = pinnedToFlip && tape.vix1d < 16 ? 'Pin' : movePct > 0.012 || tape.vix1d > 20 ? 'Expansion' : 'Neutral';

  return {
    symbol: activeSpec.ticker,
    timeframe: state.timeframe,
    session,
    playing: tape.playing,
    speed: tape.speed,
    clean: state.clean,
    sentinel,
    staleForced: state.staleForced,
    tickAgeMs: age,
    feedStack: FEED_STACK,
    vix1d: tape.vix1d,
    expectedMove: analysis.expectedMove,
    expectedMovePct: movePct,
    regime,
    rows,
    filters: [...state.filters],
    alignment,
    analysis,
    why: whyMoving(activeSpec.ticker, analysis, headline?.text),
    playbook: playbook(analysis),
    trap: analysis.trap,
    divergence,
    contracts: rankContracts(activeSpec, analysis.last || tape.price(activeSpec.ticker), side),
    contractSide: state.contractSide,
    positions: guardian.positions.map((p) => ({ ...p })),
    journal: guardian.journal.slice(0, 12),
    dayPnl: guardian.dayPnl(openPnl, now),
    openDebit,
    plan: { ...state.plan },
    modelScore,
    tape: tape.items.slice().reverse(),
    tapeFilters: [...state.tapeFilters],
    toast,
  };
}

function publish(): void {
  snapshot = build();
  for (const listener of listeners) listener();
}

function arm(): void {
  if (timer) clearInterval(timer);
  timer = setInterval(publish, tape.playing ? 280 : 1000);
}

function resolveSide(symbol: string): OptSide {
  const spec = specFor(symbol);
  if (!spec) return 'C';
  const view = analyze(tape.bars(symbol, state.timeframe, state.session, 200), spec, tape.vix1d);
  return sideFor(view);
}

async function remember(text: string): Promise<void> {
  const ok = await copyText(text);
  state.toast = { text: ok ? text : `Clipboard blocked · ${text}`, at: Date.now() };
  publish();
}

export const cockpit = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot(): Snapshot {
    return snapshot;
  },
  select(symbol: string, source: string): void {
    const spec = specFor(symbol);
    if (!spec) return;
    state.symbol = spec.ticker;
    bus.emit('symbol:selected', { symbol: spec.ticker, source });
    publish();
  },
  setTimeframe(tf: string): void {
    state.timeframe = tf;
    publish();
  },
  setSession(session: SessionName): void {
    state.session = session;
    publish();
  },
  setPlaying(on: boolean): void {
    tape.setPlaying(on);
    arm();
    publish();
  },
  setSpeed(speed: number): void {
    tape.setSpeed(speed);
    arm();
    publish();
  },
  toggleClean(): void {
    state.clean = !state.clean;
    publish();
  },
  setStale(on: boolean): void {
    state.staleForced = on;
    publish();
  },
  toggleFilter(id: SetupFilter): void {
    if (state.filters.has(id)) state.filters.delete(id);
    else state.filters.add(id);
    publish();
  },
  toggleTape(kind: TapeKind): void {
    if (state.tapeFilters.has(kind)) state.tapeFilters.delete(kind);
    else state.tapeFilters.add(kind);
    publish();
  },
  togglePin(symbol: string): void {
    if (state.pins.has(symbol)) state.pins.delete(symbol);
    else state.pins.add(symbol);
    publish();
  },
  toggleMute(symbol: string): void {
    if (state.mutes.has(symbol)) state.mutes.delete(symbol);
    else state.mutes.add(symbol);
    publish();
  },
  setContractSide(side: 'auto' | OptSide): void {
    state.contractSide = side;
    publish();
  },
  setPlan(patch: Partial<TradePlan>): void {
    state.plan = { ...state.plan, ...patch };
    savePlan(state.plan);
    publish();
  },
  async openPosition(symbol: string): Promise<void> {
    const spec = specFor(symbol);
    if (!spec) return;
    const spot = tape.price(symbol);
    const view = analyze(tape.bars(symbol, state.timeframe, state.session, 220), spec, tape.vix1d);
    const side = resolveSide(symbol);
    const top = rankContracts(spec, spot, side)[0];
    if (!top) return;
    const em = Math.max(view.expectedMove, spot * 0.002);
    const stop = side === 'C' ? spot - em * 0.45 : spot + em * 0.45;
    const target = side === 'C' ? spot + em * 0.9 : spot - em * 0.9;
    const line = ticketLine(top, stop, target);
    guardian.open(
      {
        symbol: spec.ticker,
        openedAt: Date.now(),
        name: top.name,
        side,
        strike: top.strike,
        entryMid: top.mid,
        entrySpot: spot,
        stop,
        target,
        multiplier: spec.multiplier,
      },
      { symbol: spec.ticker, ticket: line, note: 'Tracked locally. Nothing was transmitted.' },
    );
    bus.emit('journal:updated', { open: guardian.positions.length });
    await remember(line);
  },
  async closePosition(symbol: string): Promise<void> {
    const spec = specFor(symbol);
    const spot = tape.price(symbol);
    const position = guardian.positions.find((p) => p.symbol === symbol);
    if (!spec || !position) {
      const line = `${symbol} | no tracked lot`;
      guardian.close(symbol, 0, line);
      bus.emit('journal:updated', { open: guardian.positions.length });
      await remember(line);
      return;
    }
    const live = quoteContract(spec, spot, position.strike, position.side);
    const pnl = (live.mid - position.entryMid) * position.multiplier;
    const line = `CLOSE ${position.name} | Mid ${live.mid.toFixed(2)} / Ask ${live.ask.toFixed(2)} | Stop ${position.trail.toFixed(2)} / Target ${position.target.toFixed(2)}`;
    guardian.close(symbol, pnl, line);
    bus.emit('journal:updated', { open: guardian.positions.length });
    await remember(line);
  },
  async copyContract(quote: ContractQuote, stop: number, target: number): Promise<void> {
    await remember(ticketLine(quote, stop, target));
  },
};

bus.on('feed:tick', () => {
  /* snapshot refresh is interval-driven so a tick burst cannot rebuild the desk every frame */
});
bus.on('tape:item', () => {
  if (snapshot) publish();
});

/** Demo preview only. Live Bridge mode never imports this module. */
export function startDemoCockpit(): () => void {
  tape.setPlaying(true);
  publish();
  arm();
  return () => {
    tape.setPlaying(false);
    if (timer) clearInterval(timer);
    timer = null;
  };
}
