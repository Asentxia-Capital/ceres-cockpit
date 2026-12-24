import type { BarRange, OHLCV } from '@luxalgo/vela';
import { bus } from './bus';
import { SYMBOLS, normalizeTf, specFor, type CanonTf, type SymbolSpec } from './symbols';
import type { TapeItem, TapeKind } from './tape';
import { ET, etDateKey, inExtended, zonedParts, zonedToUtc } from './time';

export type SessionName = 'regular' | 'extended';

interface DailyBar extends OHLCV {
  key: string;
}

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(ticker: string, salt: number): number {
  let h = salt;
  for (let i = 0; i < ticker.length; i++) h = Math.imul(h ^ ticker.charCodeAt(i), 16777619);
  return h >>> 0;
}

function weekdayStamp(ms: number): boolean {
  const wd = zonedParts(ms, ET).weekday;
  return wd !== 'Sat' && wd !== 'Sun';
}

function lastWeekdays(count: number, endMs: number): number[] {
  const days: number[] = [];
  let t = endMs;
  for (let guard = 0; days.length < count && guard < 400; guard++) {
    if (weekdayStamp(t)) days.push(t);
    t -= 86_400_000;
  }
  return days.reverse();
}

function sessionBounds(dayMs: number, session: SessionName): { start: number; end: number } {
  const p = zonedParts(dayMs, ET);
  if (session === 'regular') {
    return {
      start: zonedToUtc(p.year, p.month, p.day, 9, 30, ET),
      end: zonedToUtc(p.year, p.month, p.day, 16, 0, ET),
    };
  }
  return {
    start: zonedToUtc(p.year, p.month, p.day, 4, 0, ET),
    end: zonedToUtc(p.year, p.month, p.day, 20, 0, ET),
  };
}

/**
 * America/New_York is a whole-hour offset from UTC, and the cash/extended
 * session never contains the DST fold, so an ET minute bucket is the UTC bucket.
 */
function bucketStart(ms: number, minutes: number): number {
  const span = minutes * 60_000;
  return Math.floor(ms / span) * span;
}

interface Watcher {
  ticker: string;
  tf: CanonTf;
  session: SessionName;
  onBar: (bar: OHLCV) => void;
}

const HEADLINES: Record<string, string[]> = {
  SPX: ['Desk note: dealers short gamma into the close', 'Index rebalance flow hitting the open', 'Fed speaker pushes the front end around'],
  SPY: ['ETF creation basket running above the NAV', 'Cash session volume concentrating in SPY'],
  QQQ: ['Megacap basket leading the Nasdaq tape', 'Growth factor bid shows up in QQQ'],
  NVDA: ['Supply-chain note on accelerator shipments', 'Options complex leans into the weekly call wing'],
  TSLA: ['Delivery chatter moving the single-name tape', 'Auto desk flags a squeeze in weeklies'],
  AMD: ['Semi complex catching a sympathy bid', 'Street note reiterates the data-center ramp'],
  META: ['Ad-spend print circulating on the desk', 'Communication services leading large-cap growth'],
};

/**
 * Local mock tape. No sockets, no broker, no API keys.
 * `subscribe` on the DataProvider forwards these bars into Vela.
 */
export class MockTape {
  playing = true;
  speed = 1;
  vix1d = 13.6;
  lastTickAt = Date.now();
  readonly items: TapeItem[] = [];

  private readonly minutes = new Map<string, OHLCV[]>();
  private readonly daily = new Map<string, DailyBar[]>();
  private readonly last = new Map<string, number>();
  private readonly prevClose = new Map<string, number>();
  private readonly rng = new Map<string, () => number>();
  private readonly watchers = new Set<Watcher>();
  private readonly touched = new Map<string, number>();
  private readonly cashSpans: { start: number; end: number }[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private tapeTimer: ReturnType<typeof setInterval> | null = null;
  private seq = 1;

  constructor() {
    for (const spec of SYMBOLS) {
      this.rng.set(spec.ticker, mulberry32(seedOf(spec.ticker, 0x9e3779b9)));
      this.build(spec);
    }
    this.seedTape();
    this.tick();
    this.restart();
  }

  spec(ticker: string): SymbolSpec | undefined {
    return specFor(ticker);
  }

  price(ticker: string): number {
    return this.last.get(specFor(ticker)?.ticker ?? '') ?? 0;
  }

  touchedAt(ticker: string): number {
    return this.touched.get(specFor(ticker)?.ticker ?? '') ?? this.lastTickAt;
  }

  changePct(ticker: string): number {
    const spec = specFor(ticker);
    if (!spec) return 0;
    const prev = this.prevClose.get(spec.ticker) ?? spec.start;
    const px = this.price(spec.ticker);
    return prev ? (px - prev) / prev : 0;
  }

  bars(ticker: string, tf: string, session: SessionName, limit: number): OHLCV[] {
    const spec = specFor(ticker);
    const canon = normalizeTf(tf);
    if (!spec || !canon) return [];
    const rows = this.series(spec.ticker, canon, session);
    return limit > 0 && rows.length > limit ? rows.slice(-limit) : rows.slice();
  }

  query(ticker: string, tf: string, session: SessionName, range: BarRange): OHLCV[] {
    let rows = this.bars(ticker, tf, session, 0);
    if (range.to != null) {
      const to = range.to;
      rows = rows.filter((b) => b.time <= to);
    }
    if (range.from != null) {
      const from = range.from;
      rows = rows.filter((b) => b.time >= from);
    }
    if (range.limit != null && rows.length > range.limit) rows = rows.slice(-range.limit);
    return rows;
  }

  watch(ticker: string, tf: string, session: SessionName, onBar: (bar: OHLCV) => void): () => void {
    const spec = specFor(ticker);
    const canon = normalizeTf(tf);
    if (!spec || !canon) return () => {};
    const watcher: Watcher = { ticker: spec.ticker, tf: canon, session, onBar };
    this.watchers.add(watcher);
    const bar = this.forming(spec.ticker, canon, session);
    if (bar) onBar(bar);
    return () => this.watchers.delete(watcher);
  }

  setPlaying(on: boolean): void {
    this.playing = on;
    this.restart();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.restart();
  }

  private build(spec: SymbolSpec): void {
    const rand = this.rng.get(spec.ticker)!;
    const days = lastWeekdays(180, Date.now());
    let px = spec.start * (0.86 + rand() * 0.08);
    const dailies: DailyBar[] = [];
    for (const day of days) {
      const p = zonedParts(day, ET);
      const openTime = zonedToUtc(p.year, p.month, p.day, 9, 30, ET);
      const open = px;
      const drift = (rand() - 0.48) * spec.vol * 18 * px;
      const close = Math.max(spec.start * 0.4, open + drift);
      const high = Math.max(open, close) + Math.abs(drift) * rand();
      const low = Math.min(open, close) - Math.abs(drift) * rand() * 0.8;
      px = close;
      dailies.push({
        key: etDateKey(openTime),
        time: openTime,
        open,
        high,
        low,
        close,
        volume: Math.round(8e6 + rand() * 2e7),
      });
    }

    const minuteDays = days.slice(-12);
    const minutes: OHLCV[] = [];
    for (let di = 0; di < minuteDays.length; di++) {
      const day = minuteDays[di]!;
      const key = etDateKey(day);
      const prior = dailies[days.length - minuteDays.length + di - 1];
      let mpx = prior?.close ?? px;
      const { start, end } = sessionBounds(day, 'extended');
      const regular = sessionBounds(day, 'regular');
      this.rememberCash(regular.start, regular.end);
      const stop = Math.min(end, Math.floor(Date.now() / 60_000) * 60_000 + 60_000);
      const dayStart = minutes.length;
      for (let t = start; t < stop; t += 60_000) {
        const shock = (rand() - 0.48) * spec.vol * mpx;
        const open = mpx;
        const close = Math.max(1, open + shock);
        const high = Math.max(open, close) + Math.abs(shock) * rand();
        const low = Math.max(0.5, Math.min(open, close) - Math.abs(shock) * rand());
        mpx = close;
        const cash = t >= regular.start && t < regular.end;
        minutes.push({
          time: t,
          open,
          high,
          low,
          close,
          volume: Math.round((spec.type === 'index' ? 0 : 4e4) + rand() * (cash ? 2.2e5 : 6e4)),
        });
      }
      const todays: OHLCV[] = [];
      for (let i = dayStart; i < minutes.length; i++) {
        const bar = minutes[i]!;
        if (bar.time >= regular.start && bar.time < regular.end) todays.push(bar);
      }
      const slot = dailies.find((b) => b.key === key);
      if (slot && todays.length) {
        slot.open = todays[0]!.open;
        slot.close = todays[todays.length - 1]!.close;
        slot.high = Math.max(...todays.map((b) => b.high));
        slot.low = Math.min(...todays.map((b) => b.low));
        slot.volume = todays.reduce((s, b) => s + (b.volume ?? 0), 0);
      }
    }

    // Land the live print on the published anchor so strikes (SPX ~6000) stay realistic.
    const anchor = minutes[minutes.length - 1]?.close ?? dailies[dailies.length - 1]?.close ?? spec.start;
    if (anchor > 0) {
      const scale = spec.start / anchor;
      for (const bar of minutes) {
        bar.open *= scale;
        bar.high *= scale;
        bar.low *= scale;
        bar.close *= scale;
      }
      for (const bar of dailies) {
        bar.open *= scale;
        bar.high *= scale;
        bar.low *= scale;
        bar.close *= scale;
      }
    }

    const lastBar = minutes[minutes.length - 1];
    const prev = dailies.length > 1 ? dailies[dailies.length - 2]! : dailies[dailies.length - 1]!;
    this.minutes.set(spec.ticker, minutes);
    this.daily.set(spec.ticker, dailies);
    this.last.set(spec.ticker, lastBar?.close ?? spec.start);
    this.touched.set(spec.ticker, Date.now());
    this.prevClose.set(spec.ticker, prev.close);
    if (minutes.length < 50) {
      console.warn(`CERES tape for ${spec.ticker} is short (${minutes.length} minutes)`);
    }
  }

  private series(ticker: string, tf: CanonTf, session: SessionName): OHLCV[] {
    if (tf === '1D') {
      const rows = (this.daily.get(ticker) ?? []).map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));
      const live = this.price(ticker);
      const last = rows[rows.length - 1];
      if (last && live) {
        last.close = live;
        last.high = Math.max(last.high, live);
        last.low = Math.min(last.low, live);
      }
      return rows;
    }
    const span = tf === '1' ? 1 : tf === '5' ? 5 : tf === '15' ? 15 : 60;
    const minutes = this.minutes.get(ticker) ?? [];
    const source = session === 'regular' ? minutes.filter((b) => this.inCash(b.time)) : minutes;
    return aggregate(source, span);
  }

  private rememberCash(start: number, end: number): void {
    if (this.cashSpans.some((span) => span.start === start)) return;
    this.cashSpans.push({ start, end });
    this.cashSpans.sort((a, b) => a.start - b.start);
  }

  private inCash(ms: number): boolean {
    for (let i = this.cashSpans.length - 1; i >= 0; i--) {
      const span = this.cashSpans[i]!;
      if (ms >= span.start) return ms < span.end;
    }
    return false;
  }

  private ensureCash(ms: number): void {
    for (let i = this.cashSpans.length - 1; i >= 0; i--) {
      const span = this.cashSpans[i]!;
      if (ms >= span.start - 6 * 3_600_000 && ms < span.end + 8 * 3_600_000) return;
    }
    const regular = sessionBounds(ms, 'regular');
    this.rememberCash(regular.start, regular.end);
  }

  private forming(ticker: string, tf: CanonTf, session: SessionName): OHLCV | null {
    const rows = this.series(ticker, tf, session);
    return rows[rows.length - 1] ?? null;
  }

  private restart(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.tapeTimer) clearInterval(this.tapeTimer);
    this.timer = null;
    this.tapeTimer = null;
    if (!this.playing) return;
    const tickMs = Math.max(48, Math.round(280 / this.speed));
    this.timer = setInterval(() => this.tick(), tickMs);
    const tapeMs = Math.max(420, Math.round(2800 / this.speed));
    this.tapeTimer = setInterval(() => this.pushTape(), tapeMs);
  }

  private tick(): void {
    const now = Date.now();
    this.roll(now);
    for (const spec of SYMBOLS) {
      const rand = this.rng.get(spec.ticker)!;
      const minutes = this.minutes.get(spec.ticker);
      const bar = minutes?.[minutes.length - 1];
      if (!bar) continue;
      const mag = spec.vol * bar.close * (0.28 + this.speed * 0.12);
      const shock = (rand() - 0.49) * mag;
      const close = Math.max(1, bar.close + shock);
      bar.close = close;
      bar.high = Math.max(bar.high, close);
      bar.low = Math.min(bar.low, close);
      bar.volume = (bar.volume ?? 0) + Math.round(400 * (1 + rand()) * this.speed);
      this.last.set(spec.ticker, close);
      this.touched.set(spec.ticker, now);
      const dailies = this.daily.get(spec.ticker);
      const daily = dailies?.[dailies.length - 1];
      if (daily && etDateKey(daily.time) === etDateKey(bar.time)) {
        daily.close = close;
        daily.high = Math.max(daily.high, close);
        daily.low = Math.min(daily.low, close);
      }
    }
    this.vix1d = Math.min(32, Math.max(9, this.vix1d + ((this.rng.get('SPX')!() - 0.5) * 0.05)));
    this.lastTickAt = now;
    const spx = this.price('SPX');
    bus.emit('feed:tick', { symbol: 'SPX', price: spx, time: now });
    for (const watcher of this.watchers) {
      const bar = this.forming(watcher.ticker, watcher.tf, watcher.session);
      if (bar) watcher.onBar({ ...bar });
    }
  }

  private roll(now: number): void {
    if (!inExtended(now)) return;
    const open = Math.floor(now / 60_000) * 60_000;
    for (const spec of SYMBOLS) {
      const arr = this.minutes.get(spec.ticker);
      if (!arr) continue;
      const last = arr[arr.length - 1];
      if (last && open <= last.time) continue;
      this.ensureCash(open);
      const px = last?.close ?? spec.start;
      arr.push({ time: open, open: px, high: px, low: px, close: px, volume: 0 });
    }
  }

  private seedTape(): void {
    const now = Date.now();
    const seeds: Array<Omit<TapeItem, 'id'>> = [
      { ts: now - 46_000, symbol: 'SPX', kind: 'headline', text: HEADLINES.SPX![0]! },
      { ts: now - 38_000, symbol: 'NVDA', kind: 'golden', text: 'Golden sweep 1,840× calls at the offer', side: 'C', premium: 2_400_000 },
      { ts: now - 27_000, symbol: 'SPY', kind: 'sweep', text: 'Call sweep 620× just above the ask', side: 'C', premium: 410_000 },
      { ts: now - 18_000, symbol: 'TSLA', kind: 'block', text: 'Block 12,400 shares through the mid', premium: 5_100_000 },
      { ts: now - 12_000, symbol: 'QQQ', kind: 'dark', text: 'Dark pool 186k shares under the offer', premium: 98_000_000 },
      { ts: now - 8_000, symbol: 'META', kind: 'sweep', text: 'Put sweep 410× into the bid', side: 'P', premium: 260_000 },
    ];
    for (const item of seeds) this.items.push({ ...item, id: `t${this.seq++}` });
  }

  private pushTape(): void {
    const rand = this.rng.get('SPX')!;
    const spec = SYMBOLS[Math.floor(rand() * SYMBOLS.length)]!;
    const roll = rand();
    let kind: TapeKind = 'sweep';
    if (roll > 0.93) kind = 'halt';
    else if (roll > 0.78) kind = 'headline';
    else if (roll > 0.62) kind = 'dark';
    else if (roll > 0.48) kind = 'block';
    else if (roll > 0.3) kind = 'golden';
    const side: 'C' | 'P' = rand() > 0.45 ? 'C' : 'P';
    const px = this.price(spec.ticker);
    const premium = Math.round((80_000 + rand() * 3_200_000) * (kind === 'golden' ? 2.4 : 1));
    const text = tapeText(kind, spec.ticker, side, px, premium);
    const item: TapeItem = {
      id: `t${this.seq++}`,
      ts: Date.now(),
      symbol: spec.ticker,
      kind,
      text,
      side: kind === 'sweep' || kind === 'golden' ? side : undefined,
      premium: kind === 'headline' || kind === 'halt' ? undefined : premium,
    };
    this.items.push(item);
    if (this.items.length > 80) this.items.splice(0, this.items.length - 80);
    bus.emit('tape:item', item);
  }
}

function tapeText(kind: TapeKind, ticker: string, side: 'C' | 'P', px: number, premium: number): string {
  const wing = side === 'C' ? 'calls' : 'puts';
  const money = premium >= 1_000_000 ? `$${(premium / 1_000_000).toFixed(1)}M` : `$${Math.round(premium / 1000)}k`;
  if (kind === 'golden') return `Golden sweep ${wing} ${money} lifting the offer`;
  if (kind === 'sweep') return `${side === 'C' ? 'Call' : 'Put'} sweep ${money} ${side === 'C' ? 'above the ask' : 'into the bid'}`;
  if (kind === 'block') return `Block print ${money} around ${px.toFixed(2)}`;
  if (kind === 'dark') return `Dark pool print ${money} off the lit book`;
  if (kind === 'halt') return `LULD pause noted on ${ticker} — informational`;
  const pool = HEADLINES[ticker] ?? [`Fresh desk note on ${ticker}`];
  return pool[Math.floor(Math.random() * pool.length)]!;
}

function aggregate(bars: readonly OHLCV[], minutes: number): OHLCV[] {
  const out: OHLCV[] = [];
  let cur: OHLCV | null = null;
  let key = Number.NaN;
  for (const bar of bars) {
    const bucket = bucketStart(bar.time, minutes);
    if (bucket !== key) {
      if (cur) out.push(cur);
      key = bucket;
      cur = { ...bar, time: bucket };
    } else if (cur) {
      cur.high = Math.max(cur.high, bar.high);
      cur.low = Math.min(cur.low, bar.low);
      cur.close = bar.close;
      cur.volume = (cur.volume ?? 0) + (bar.volume ?? 0);
    }
  }
  if (cur) out.push(cur);
  return out;
}

export const tape = new MockTape();
