export interface SymbolSpec {
  ticker: string;
  name: string;
  prefix: string;
  type: 'index' | 'etf' | 'stock';
  start: number;
  /** Typical per-minute fractional move. */
  vol: number;
  mintick: number;
  strikeStep: number;
  multiplier: number;
}

export const SYMBOLS: readonly SymbolSpec[] = [
  { ticker: 'SPX', name: 'S&P 500', prefix: 'CBOE', type: 'index', start: 6012, vol: 0.00022, mintick: 0.01, strikeStep: 25, multiplier: 100 },
  { ticker: 'SPY', name: 'SPDR S&P 500', prefix: 'NYSEARCA', type: 'etf', start: 600.4, vol: 0.00024, mintick: 0.01, strikeStep: 1, multiplier: 100 },
  { ticker: 'QQQ', name: 'Invesco QQQ', prefix: 'NASDAQ', type: 'etf', start: 528.2, vol: 0.00028, mintick: 0.01, strikeStep: 1, multiplier: 100 },
  { ticker: 'NVDA', name: 'NVIDIA', prefix: 'NASDAQ', type: 'stock', start: 142.6, vol: 0.00055, mintick: 0.01, strikeStep: 2.5, multiplier: 100 },
  { ticker: 'TSLA', name: 'Tesla', prefix: 'NASDAQ', type: 'stock', start: 412.8, vol: 0.0007, mintick: 0.01, strikeStep: 5, multiplier: 100 },
  { ticker: 'AMD', name: 'AMD', prefix: 'NASDAQ', type: 'stock', start: 138.4, vol: 0.00062, mintick: 0.01, strikeStep: 2.5, multiplier: 100 },
  { ticker: 'META', name: 'Meta Platforms', prefix: 'NASDAQ', type: 'stock', start: 615.5, vol: 0.00048, mintick: 0.01, strikeStep: 5, multiplier: 100 },
];

export function specFor(ticker: string): SymbolSpec | undefined {
  const bare = ticker.includes(':') ? ticker.slice(ticker.lastIndexOf(':') + 1) : ticker;
  return SYMBOLS.find((s) => s.ticker === bare.toUpperCase());
}

export type CanonTf = '1' | '5' | '15' | '60' | '1D';

export function normalizeTf(raw: string): CanonTf | null {
  const t = raw.trim();
  if (t === '1M' || t === 'M' || t === 'W' || t === '1W' || t === '3M' || t === '12M') return null;
  const x = t.toLowerCase();
  if (x === '1' || x === '1m') return '1';
  if (x === '5' || x === '5m') return '5';
  if (x === '15' || x === '15m') return '15';
  if (x === '60' || x === '60m' || x === '1h') return '60';
  if (t === 'D' || x === '1d' || t === '1D') return '1D';
  return null;
}

export const TIMEFRAMES: { id: CanonTf; label: string }[] = [
  { id: '1', label: '1m' },
  { id: '5', label: '5m' },
  { id: '15', label: '15m' },
  { id: '60', label: '1h' },
  { id: '1D', label: 'D' },
];

export function barsForTf(tf: string): number {
  const n = normalizeTf(tf);
  if (n === '1') return 700;
  if (n === '1D') return 180;
  if (n === '60') return 220;
  return 420;
}
