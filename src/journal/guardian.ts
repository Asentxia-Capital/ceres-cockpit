import { etDateKey } from '../data/time';

export interface Position {
  id: string;
  symbol: string;
  openedAt: number;
  name: string;
  side: 'C' | 'P';
  strike: number;
  entryMid: number;
  entrySpot: number;
  stop: number;
  target: number;
  trail: number;
  peakSpot: number;
  multiplier: number;
}

export interface JournalEntry {
  id: string;
  ts: number;
  symbol: string;
  action: 'open' | 'close';
  ticket: string;
  pnl?: number;
  note: string;
}

interface Saved {
  positions: Position[];
  journal: JournalEntry[];
}

const KEY = 'ceres.guardian.v1';

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function load(): Saved {
  const raw = storage()?.getItem(KEY);
  if (!raw) return { positions: [], journal: [] };
  try {
    const parsed = JSON.parse(raw) as Saved;
    return {
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      journal: Array.isArray(parsed.journal) ? parsed.journal : [],
    };
  } catch {
    return { positions: [], journal: [] };
  }
}

/**
 * Local position journal. Tracks mock lots and never transmits an order.
 */
class Guardian {
  positions: Position[] = [];
  journal: JournalEntry[] = [];
  private seq = 1;

  constructor() {
    const saved = load();
    this.positions = saved.positions;
    this.journal = saved.journal.slice(-200);
    this.seq = this.journal.length + this.positions.length + 1;
  }

  open(input: Omit<Position, 'id' | 'peakSpot' | 'trail'> & { stop: number }, entry: Omit<JournalEntry, 'id' | 'ts' | 'action'>): Position {
    const position: Position = {
      ...input,
      id: `p${this.seq++}`,
      peakSpot: input.entrySpot,
      trail: input.stop,
    };
    this.positions.unshift(position);
    this.journal.unshift({ ...entry, id: `j${this.seq++}`, ts: Date.now(), action: 'open' });
    this.persist();
    return position;
  }

  close(symbol: string, pnl: number, ticket: string): JournalEntry | null {
    const index = this.positions.findIndex((p) => p.symbol === symbol);
    if (index < 0) {
      const note: JournalEntry = {
        id: `j${this.seq++}`,
        ts: Date.now(),
        symbol,
        action: 'close',
        ticket,
        note: 'Close requested — no tracked lot on this symbol.',
      };
      this.journal.unshift(note);
      this.persist();
      return note;
    }
    const [position] = this.positions.splice(index, 1);
    const entry: JournalEntry = {
      id: `j${this.seq++}`,
      ts: Date.now(),
      symbol,
      action: 'close',
      ticket,
      pnl,
      note: `Closed ${position?.name ?? symbol}. Read-only journal.`,
    };
    this.journal.unshift(entry);
    this.persist();
    return entry;
  }

  dayPnl(openPnl: number, now = Date.now()): number {
    const day = etDateKey(now);
    const closed = this.journal
      .filter((e) => e.action === 'close' && e.pnl != null && etDateKey(e.ts) === day)
      .reduce((sum, e) => sum + (e.pnl ?? 0), 0);
    return closed + openPnl;
  }

  private persist(): void {
    storage()?.setItem(KEY, JSON.stringify({ positions: this.positions, journal: this.journal.slice(0, 200) }));
  }
}

export const guardian = new Guardian();
