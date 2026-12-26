import { describe, expect, it } from 'vitest';
import { frame } from '../bridge/fixtures';
import type { SpxStateFrame } from '../bridge/types';
import type { OhlcvBarV2 } from '../bridge/v2';
import type { Sample } from './protocol';
import { setupCondition, setupStatus, tradeSetup as evaluateTradeSetup } from './tradeSetup';

const closeTime = Date.UTC(2026, 11, 24, 15, 15);
const ns = (millis: number) => String(BigInt(millis) * 1_000_000n);
const asOf = ns(closeTime + 1000);
const base = frame({ as_of_utc: asOf, spx_price: '6035.10', price_origin: 'live-alerting-only', breakout_state: 3 });
const owner = {
  state: 'live', session: 'regular', asOfMs: closeTime + 2000, quoteMs: closeTime + 1000,
  previousClose: 6000, priceBasis: 'quote',
} as const;
const sample: Sample = {
  ticker: 'SPX', interval: '5m', date: '2026-12-24', price: 6035.10, forming: false,
  owner, bars: [],
};
const bar: OhlcvBarV2 = {
  schema_version: '2.0.0', bar_id: 'bar:completed', source: 'moomoo',
  start_time_utc: ns(closeTime - 300000), end_time_utc: ns(closeTime),
  available_time_utc: ns(closeTime + 1), open: '6010', high: '6020', low: '6006',
  close: '6012.25', volume: '0',
};

function assess(verified: SpxStateFrame | null, completed: OhlcvBarV2 | undefined, active: Sample, nowMs = active.owner?.asOfMs ?? owner.asOfMs) {
  return evaluateTradeSetup(verified, completed, active, false, nowMs);
}

function ownerRead(at: number): Sample {
  return { ...sample, owner: { ...owner, asOfMs: at, quoteMs: at - 1 } };
}

describe('Owner Trade Setup from completed structure', () => {
  it('shows two watch scenarios inside the range even if the later quote is above it', () => {
    const result = assess(base, bar, sample);
    expect(result).toMatchObject({
      kind: 'watch', direction: 'range', close: bar.close,
      scenarios: [
        { side: 'upside', edge: '6018.00', beyondEdge: false, targets: [{ price: '6020.00' }, { price: '6030.00' }] },
        { side: 'downside', edge: '6008.00', beyondEdge: false, targets: [{ price: '6004.50' }, { price: '5984.00' }] },
      ],
    });
  });

  it.each([
    ['6018.00', 'range'], ['6008.00', 'range'],
    ['6018.0000000001', 'upside'], ['6007.9999999999', 'downside'],
  ])('compares completed close %s to the exact opening-range boundaries', (close, direction) => {
    expect(assess(base, { ...bar, close }, sample)).toMatchObject({ kind: 'watch', direction });
  });

  it('only shows targets beyond the latest completed close and withholds future swing levels', () => {
    const future = { ...base.levels.swings[0], value: '6025', available_time_utc: ns(closeTime + 2000) };
    const next = { ...base, levels: { ...base.levels, swings: [...base.levels.swings, future] } };
    expect(assess(next, { ...bar, close: '6021' }, sample)).toMatchObject({
      kind: 'watch', direction: 'upside',
      scenarios: [{ side: 'upside', edge: '6018.00', beyondEdge: true, targets: [{ price: '6030.00' }] }],
    });
    expect(assess(base, { ...bar, close: '6030.00' }, sample)).toMatchObject({
      kind: 'watch', scenarios: [{ targets: [] }],
    });
  });

  it('works with the SPX-only structure frame even when optional market state is absent', () => {
    const { kind } = assess({ ...base, market_state: null }, { ...bar, close: '6003' }, sample);
    expect(kind).toBe('watch');
  });

  it.each([
    ['testing', 'Trigger', 'Wait for confirmation'],
    ['broken', 'Retest', 'Wait for confirmation'],
    ['retest-held', 'Held', 'Retest confirmed'],
    ['invalidated', 'Invalidated', 'Invalidated'],
  ] as const)('requires committed lifecycle state %s for the exact next condition', (highState, condition, status) => {
    const verified: SpxStateFrame = { ...base, levels: { ...base.levels, desk: {
      schema_version: '1.0.0', session_date: sample.date, bar_end_utc: bar.end_time_utc,
      or60: { minutes: 60, high: '6014', low: '6000', width_pct: '0.233333', meets_min_width: true,
        high_state: highState, low_state: 'untested' },
      or30: null, prior_day: null, daily_sma5: null, rsi14: null,
    } } };
    const result = assess(verified, { ...bar, close: '6015' }, sample);
    expect(result.kind).toBe('watch');
    if (result.kind !== 'watch') return;
    expect(setupCondition(result.scenarios[0], result.minutes)).toBe(condition);
    expect(setupStatus(result)).toBe(status);
  });

  it('falls back to a confirmed swing pair that was available before the completed bar', () => {
    const swingOnly = { ...base, levels: { ...base.levels, orb_high: null, orb_low: null } };
    expect(assess(swingOnly, { ...bar, close: '6022' }, sample)).toMatchObject({
      kind: 'watch', basis: 'confirmed swing', direction: 'upside',
      scenarios: [{ edge: '6020.00', targets: [{ price: '6030.00' }] }],
    });
    const swings = base.levels.swings.map(pivot => ({ ...pivot, available_time_utc: bar.start_time_utc }));
    expect(assess({ ...swingOnly, levels: { ...swingOnly.levels, swings } }, bar, sample).kind).toBe('withheld');
  });

  it.each([
    { ...sample, ticker: 'AAPL' }, { ...sample, interval: '1m' },
    { ...sample, owner: { ...owner, state: 'closed' } },
    { ...sample, owner: { ...owner, state: 'delayed' } },
    { ...sample, owner: { ...owner, state: 'awaiting' } },
    { ...sample, owner: { ...owner, session: 'pre-market' } },
  ] satisfies Sample[])('withholds price scenarios outside the live regular-session SPX chart', active => {
    expect(assess(base, bar, active)).toEqual({ kind: 'withheld', reason: expect.any(String) });
  });

  it.each([
    null,
    { ...base, sentinel: 'RED' },
    { ...base, ood_novelty: true },
    { ...base, market_state: { ...base.market_state!, tradability: 'abstain' } },
    { ...base, levels: { ...base.levels, orb_high: null } },
    { ...base, levels: { ...base.levels, orb_high: '6007' } },
    { ...base, as_of_utc: ns(closeTime + 86_400_000) },
  ] satisfies (typeof base | null)[])('withholds setup for an invalid, stale or refused evidence frame', verified => {
    expect(assess(verified, bar, sample)).toEqual({ kind: 'withheld', reason: expect.any(String) });
  });

  it('withholds a missing, not-yet-available, or misordered completed bar', () => {
    for (const completed of [undefined, { ...bar, available_time_utc: ns(closeTime + 3000) },
      { ...bar, available_time_utc: ns(closeTime - 1) }]) {
      expect(assess(base, completed, sample).kind).toBe('withheld');
    }
  });

  it('withholds a same-day earlier close when a fresh bridge has reached the next boundary', () => {
    const before = closeTime + 299999;
    expect(assess({ ...base, as_of_utc: ns(before) }, bar, ownerRead(before))).toMatchObject({
      kind: 'watch', expiresAtMs: closeTime + 300000,
    });
    for (const advance of [300000, 7_200_000]) {
      const at = closeTime + advance;
      expect(assess({ ...base, as_of_utc: ns(at) }, bar, ownerRead(at))).toEqual({
        kind: 'withheld', reason: 'Waiting for the latest completed 5m SPX bar to be verified.',
      });
    }
  });

  it('withholds when the Owner read advances first and recovers after the next bar is committed', () => {
    const nextOwner = ownerRead(closeTime + 300002);
    expect(assess(base, bar, nextOwner).kind).toBe('withheld');
    const nextBridge = { ...base, as_of_utc: ns(closeTime + 300002) };
    const nextBar = { ...bar, start_time_utc: bar.end_time_utc, end_time_utc: ns(closeTime + 300000),
      available_time_utc: ns(closeTime + 300001) };
    expect(assess(nextBridge, nextBar, sample).kind).toBe('withheld');
    expect(assess(nextBridge, nextBar, nextOwner).kind).toBe('watch');
  });

  it('expires a cached Owner quote at its freshness deadline without a new read', () => {
    expect(assess(base, bar, sample, owner.quoteMs + 19_999)).toMatchObject({
      kind: 'watch', expiresAtMs: owner.quoteMs + 20_000,
    });
    expect(assess(base, bar, sample, owner.quoteMs + 20_000)).toEqual({
      kind: 'withheld', reason: 'Waiting for a fresh timestamped SPX quote.',
    });
  });

  it.each([null, owner.asOfMs + 1, owner.asOfMs - 54_000])('rejects a live flag with missing, future, or stale quote time %j', quoteMs => {
    expect(assess(base, bar, { ...sample, owner: { ...owner, quoteMs } }).kind).toBe('withheld');
  });

  it('refuses a read ahead of the current clock', () => {
    expect(assess(base, bar, sample, owner.asOfMs - 1).kind).toBe('withheld');
  });
});
