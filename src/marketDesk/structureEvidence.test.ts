import { describe, expect, it } from 'vitest';
import { frame, health } from '../bridge/fixtures';
import type { BridgeSnapshot } from '../bridge/useBridge';
import type { OhlcvBarV2 } from '../bridge/v2';
import { OWNER_HISTORY_LIMIT, type Sample } from './protocol';
import { ownerStructureFrame } from './structureEvidence';
import { tradeSetup } from './tradeSetup';

const start = 1760000100000;
const ns = (ms: number) => String(BigInt(ms) * 1_000_000n);
const bar: OhlcvBarV2 = {
  schema_version: '2.0.0', bar_id: 'bar:example', source: 'moomoo',
  start_time_utc: ns(start), end_time_utc: ns(start + 300000), available_time_utc: ns(start + 300001),
  open: '100.00', high: '102.00', low: '99.00', close: '101.00', volume: '0',
};
const sample: Sample = {
  ticker: 'SPX', interval: '5m', date: '2025-10-09', price: 101, forming: false,
  bars: [{ time: start, open: 100, high: 102, low: 99, close: 101 }],
  owner: { state: 'awaiting', session: 'regular', asOfMs: start + 300002, quoteMs: null, previousClose: 100, priceBasis: 'bar' },
};
const snap: BridgeSnapshot = {
  pill: 'Live Bridge', health: health(), state: frame(), ladder: null, plan: null,
  gate: { closed: false, reasons: [], showLadder: false, showPlan: false }, error: null,
  epoch: 'epoch:a', revision: '2', marketGeneration: '1', asOfUtc: ns(start + 300002),
  expiresAtUtc: ns(start + 320000), invalidationReason: null, invalidationReasons: [],
  resnapshotMinRevision: null, authRequired: false, isSynthetic: false,
  evidenceSources: ['moomoo'], chartPurgeSeq: 0, verifiedBars: [bar], barsProvenance: 'committed-storage',
};

describe('owner structure chart boundary', () => {
  it('accepts an admitted frame with the matching Moomoo tape', () => {
    expect(ownerStructureFrame(snap, sample)).toBe(snap.state);
  });

  it.each<Partial<BridgeSnapshot>>([
    { isSynthetic: true }, { authRequired: true }, { barsProvenance: 'none' }, { health: health('RED') },
    { gate: { ...snap.gate, closed: true } }, { connectionGeneration: 2, viewConnectionGeneration: 1 },
    { verifiedBars: [{ ...bar, source: 'other' }] }, { verifiedBars: [{ ...bar, close: '100' }] },
    { verifiedBars: [{ ...bar, start_time_utc: ns(start + 1) }] },
  ])('withholds revised or unadmitted evidence: %j', patch => {
    expect(ownerStructureFrame({ ...snap, ...patch }, sample)).toBeNull();
  });

  it('withholds other chart scopes and evidence ahead of the chart read', () => {
    expect(ownerStructureFrame(snap, { ...sample, ticker: 'SPY' })).toBeNull();
    expect(ownerStructureFrame(snap, { ...sample, interval: '1m' })).toBeNull();
    expect(ownerStructureFrame(snap, { ...sample, owner: { ...sample.owner!, asOfMs: start + 299999 } })).toBeNull();
  });

  it('allows prior history outside a full chart window and rejects gaps or corrections inside it', () => {
    const earlier = start - 7 * 86400000;
    const row = sample.bars[0];
    const visible = Array.from({ length: OWNER_HISTORY_LIMIT }, (_, index) => ({
      ...row, time: start - (OWNER_HISTORY_LIMIT - index - 1) * 300000,
    }));
    const prior = { ...bar, start_time_utc: ns(earlier), end_time_utc: ns(earlier + 300000) };
    const state = frame();
    state.levels = { ...state.levels, desk: {
      schema_version: '1.0.0', session_date: sample.date, bar_end_utc: bar.end_time_utc,
      or30: null, or60: null, prior_day: null, daily_sma5: '100.00', rsi14: null,
    } };
    const snapshot = { ...snap, state, verifiedBars: [prior, bar] };
    expect(ownerStructureFrame(snapshot, { ...sample, bars: visible })).toBe(state);
    expect(ownerStructureFrame(snapshot, { ...sample, bars: visible.slice(1) })).toBeNull();
    expect(ownerStructureFrame(snapshot, { ...sample, bars: [...visible.slice(0, -1), { ...row, close: 100 }] })).toBeNull();
  });

  it('withholds Trade Setup when the admitted prefix matches but lacks the latest completed chart bar', () => {
    const nowMs = start + 600010;
    const next = { ...sample.bars[0], time: start + 300000 };
    const active: Sample = { ...sample, bars: [...sample.bars, next], owner: {
      ...sample.owner!, state: 'live', asOfMs: nowMs, quoteMs: nowMs - 1,
    } };
    const state = frame({ as_of_utc: ns(nowMs) });
    const snapshot = { ...snap, state, asOfUtc: ns(nowMs) };
    expect(ownerStructureFrame(snapshot, active)).toBe(state);
    expect(tradeSetup(ownerStructureFrame(snapshot, active), bar, active, false, nowMs)).toEqual({
      kind: 'withheld', reason: 'Waiting for the latest completed 5m SPX bar to be verified.',
    });
  });
});
