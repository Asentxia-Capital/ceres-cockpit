import { assertDemoQuant } from '../bridge/quantGuard';
import type { SymbolSpec } from '../data/symbols';
import { expiryLabel } from '../data/time';

/** Demo preview only. Live Bridge mode must not price options here. */

export type OptSide = 'C' | 'P';

export interface ContractQuote {
  name: string;
  strike: number;
  side: OptSide;
  mid: number;
  bid: number;
  ask: number;
  spread: number;
  delta: number;
  gamma: number;
  theta: number;
  liquidity: number;
  score: number;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function contractName(ticker: string, strike: number, side: OptSide, when = Date.now()): string {
  const root = ticker === 'SPX' ? 'SPXW' : ticker;
  const label = Number.isInteger(strike) ? strike.toFixed(0) : strike.toFixed(1);
  return `${root} ${expiryLabel(when)} ${label}${side}`;
}

export function quoteContract(spec: SymbolSpec, spot: number, strike: number, side: OptSide, when = Date.now()): ContractQuote {
  assertDemoQuant('quoteContract');
  const intrinsic = side === 'C' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  const moneyness = spot === 0 ? 0 : (strike - spot) / spot;
  const delta = clamp(side === 'C' ? 0.5 - moneyness * 10 : 0.5 + moneyness * 10, 0.05, 0.95);
  const extrinsic = Math.max(0.08, spot * 0.0032 * (1.2 - Math.abs(delta - 0.5)));
  const mid = Math.max(0.05, intrinsic + extrinsic);
  const spread = Math.max(0.04, mid * 0.012 + Math.abs(moneyness) * spot * 0.0015);
  const bid = Math.max(0.01, mid - spread / 2);
  const ask = mid + spread / 2;
  const gamma = Number((0.018 * Math.exp(-((moneyness * 28) ** 2))).toFixed(4));
  const theta = Number((-0.018 - (1 - Math.abs(delta - 0.45)) * 0.05).toFixed(3));
  const liquidity = Math.round(400 + (1 - Math.min(1, Math.abs(moneyness) * 40)) * (6000 + delta * 4000));
  const score = (mid / spread) * 0.25 + Math.log10(liquidity + 10) * 0.35 + (1 - Math.abs(delta - 0.42)) * 3 + Math.max(0, 0.15 + theta);
  return {
    name: contractName(spec.ticker, strike, side, when),
    strike,
    side,
    mid,
    bid,
    ask,
    spread,
    delta,
    gamma,
    theta,
    liquidity,
    score,
  };
}

export function rankContracts(spec: SymbolSpec, spot: number, side: OptSide, when = Date.now()): ContractQuote[] {
  assertDemoQuant('rankContracts');
  const step = spec.strikeStep;
  const atm = Math.round(spot / step) * step;
  const strikes = [-2, -1, 0, 1, 2].map((k) => Number((atm + k * step).toFixed(4)));
  return strikes
    .map((strike) => quoteContract(spec, spot, strike, side, when))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

export function ticketLine(quote: ContractQuote, stop: number, target: number): string {
  return `${quote.name} | Mid ${quote.mid.toFixed(2)} / Ask ${quote.ask.toFixed(2)} | Stop ${stop.toFixed(2)} / Target ${target.toFixed(2)}`;
}
