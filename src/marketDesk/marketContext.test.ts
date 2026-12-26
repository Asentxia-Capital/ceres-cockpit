import { describe, expect, it } from 'vitest';
import { frame, health } from '../bridge/fixtures';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { macroContext, readMarketContext, verifiedMarketContext } from './marketContext';

const now = Date.UTC(2026, 11, 28, 15);
const ns = (ms: number) => String(BigInt(ms) * 1_000_000n);
const metric = (value: string, expiry: number) => ({ schema_version: '1.0.0' as const, value, fresh_until_utc: ns(expiry) });
const current = frame({ schema_version: '2.0.0', as_of_utc: ns(now), desk_volatility: {
  schema_version: '1.0.0', evidence_cutoff_utc: ns(now), records_sha256: 'a'.repeat(64), sources: ['moomoo'],
  vix1d_vix: metric('0.755', now + 1000), vix9d_vix: metric('1.1', now + 10000),
} });
const gapFrame = { ...current, levels: { ...current.levels, desk: {
  schema_version: '1.0.0' as const, session_date: '2026-12-28', bar_end_utc: ns(now),
  or30: null, or60: null, rsi14: null, daily_sma5: null, prior_day: null, opening_gap: metric('-0.425', now + 2000),
} } };

describe('Owner Desk market context', () => {
  it('expires each verified ratio and the matched gap independently', () => {
    expect(readMarketContext(current, gapFrame, now)).toEqual({ vix1d: 0.755, vix9d: 1.1, gap: -0.425 });
    expect(readMarketContext(current, gapFrame, now + 2001)).toEqual({ vix1d: null, vix9d: 1.1, gap: null });
    expect(readMarketContext(current, null, now).gap).toBeNull();
    expect(readMarketContext(current, gapFrame, now - 1)).toEqual({ vix1d: null, vix9d: null, gap: null });
  });

  it('withholds synthetic ratios even if the SPX frame is admitted', () => {
    const mixed = { ...current, desk_volatility: { ...current.desk_volatility!, sources: ['synthetic-live'] } };
    expect(readMarketContext(mixed, gapFrame, now)).toEqual({ vix1d: null, vix9d: null, gap: -0.425 });
  });

  it('never treats synthetic, disconnected, or uncommitted views as market context', () => {
    const snap: BridgeSnapshot = {
      pill: 'Live Bridge', health: health(), state: current, ladder: null, plan: null,
      gate: { closed: false, reasons: [], showLadder: false, showPlan: false }, error: null,
      epoch: 'epoch:regime', revision: '1', marketGeneration: '1', asOfUtc: ns(now), expiresAtUtc: null,
      invalidationReason: null, invalidationReasons: [], resnapshotMinRevision: null, authRequired: false,
      isSynthetic: false, evidenceSources: ['moomoo'], chartPurgeSeq: 0, barsProvenance: 'committed-storage',
      verifiedBars: [{ schema_version: '2.0.0', bar_id: 'bar:test', source: 'moomoo',
        start_time_utc: ns(now - 300000), end_time_utc: ns(now), available_time_utc: ns(now),
        open: '6000', high: '6001', low: '5999', close: '6001', volume: '0' }],
    };
    expect(verifiedMarketContext(snap)).toBe(current);
    for (const patch of [
      { isSynthetic: true }, { authRequired: true }, { barsProvenance: 'none' as const },
      { health: health('RED') }, { connectionGeneration: 2, viewConnectionGeneration: 1 },
    ]) expect(verifiedMarketContext({ ...snap, ...patch })).toBeNull();
  });

  it('does not backdate the observed calendar and uses New York release days', () => {
    expect(macroContext(Date.UTC(2026, 11, 25))).toBeNull();
    expect(macroContext(now)).toMatchObject({ covered: false, today: [], next: { kind: 'NFP' } });
    expect(macroContext(Date.UTC(2027, 0, 8, 4, 59))).toMatchObject({ covered: true, today: [] });
    expect(macroContext(Date.UTC(2027, 0, 8, 5))).toMatchObject({ covered: true, today: [{ kind: 'NFP' }] });
  });
});
