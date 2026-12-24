import { describe, expect, it } from 'vitest';
import {
  ASSEMBLED_CANDLES_NOTE,
  MIXED_CANDLES_NOTE,
  VERIFIED_OHLCV_NOTE,
  WITHHELD_CANDLES_NOTE,
  createBridgeFeed,
} from '../chart/bridgeBars';
import { OVERLAYS_ON, selectedLevels } from '../chart/levels';
import { hasAdmittedChartPrice } from '../components/LiveChart';
import { activeCopiedTicket } from '../components/RightRail';
import type { BridgeTransport, SocketHandlers, TransportGetResult } from './client';
import { frame, health, ladder, plan } from './fixtures';
import { leasedWorkspaceSnapshot, makeWorkspaceLease } from '../workspaces/lease';
import { createBridgeSession } from './useBridge';
import { evaluateGate } from './gate';
import {
  parseSpxBarsResponse,
  parseViewEnvelope,
  projectV2ReceiverState,
  V2StreamReceiver,
  type HealthV2,
  type SpxBarsResponseV2,
  type ViewEnvelopeV2,
} from './v2';

const NOW_NS = '1797350410000000123';
const EXP_NS = '1797368400000000456';

function healthV2(sentinel: 'GREEN' | 'AMBER' | 'RED' | 'UNKNOWN' = 'GREEN'): HealthV2 {
  const base = health(sentinel);
  return {
    schema_version: '2.0.0',
    live: true,
    sentinel,
    watchdog: {
      ...base.watchdog,
      as_of_ts: NOW_NS,
    },
  };
}

function snapV2(
  epoch: string,
  rev: string,
  gen: string,
  opts?: {
    spxPrice?: string;
    sources?: string[];
    asOfUtc?: string;
  },
): ViewEnvelopeV2 {
  const asOf = opts?.asOfUtc ?? NOW_NS;
  const sources = opts?.sources ?? ['synthetic-live', 'synthetic-rates'];
  const f = frame({
    schema_version: '2.0.0',
    as_of_utc: asOf,
    source_time_utc: asOf,
    spx_price: opts?.spxPrice ?? '5000.00',
    correlation_id: `corr:v2-demo-${gen}`,
    sentinel: 'GREEN',
  });
  const l = ladder({ schema_version: '2.0.0', sentinel: 'GREEN' });
  const p = plan({ schema_version: '2.0.0', sentinel: 'GREEN' });
  return {
    schema_version: '2.0.0',
    kind: 'snapshot',
    epoch,
    revision: rev,
    as_of_utc: asOf,
    expires_at_utc: EXP_NS,
    snapshot: {
      schema_version: '2.0.0',
      epoch,
      revision: rev,
      market_generation: gen,
      as_of_utc: asOf,
      expires_at_utc: EXP_NS,
      health: healthV2('GREEN'),
      spx_state: {
        schema_version: '2.0.0',
        status: 'ok',
        generation: gen,
        as_of_utc: asOf,
        expires_at_utc: EXP_NS,
        authorization: { schema_version: '2.0.0', status: 'authorized' },
        provenance: { schema_version: '2.0.0', status: 'committed-storage', record_count: 18 },
        payload: f,
      },
      spxw_ladder: {
        schema_version: '2.0.0',
        status: 'ok',
        generation: gen,
        as_of_utc: asOf,
        expires_at_utc: EXP_NS,
        authorization: { schema_version: '2.0.0', status: 'authorized' },
        provenance: { schema_version: '2.0.0', status: 'committed-storage', record_count: 2 },
        payload: {
          schema_version: '2.0.0',
          expiration: l.expiration ?? '2026-12-17',
          rungs: l.rungs,
        },
      },
      spxw_plan: {
        schema_version: '2.0.0',
        status: 'ok',
        generation: gen,
        as_of_utc: asOf,
        expires_at_utc: EXP_NS,
        authorization: { schema_version: '2.0.0', status: 'authorized' },
        provenance: { schema_version: '2.0.0', status: 'committed-storage', record_count: 22 },
        payload: p.plan,
      },
      evidence: {
        schema_version: '2.0.0',
        evidence_cutoff_utc: asOf,
        record_count: 22,
        sources,
      },
    },
  };
}

function invV2(
  epoch: string,
  rev: string,
  reason: string,
  opts?: { baseRev?: string; sentinel?: 'GREEN' | 'RED' },
): ViewEnvelopeV2 {
  const baseRev = opts?.baseRev ?? '10';
  return {
    schema_version: '2.0.0',
    kind: 'invalidation',
    epoch,
    revision: rev,
    base_revision: baseRev,
    as_of_utc: NOW_NS,
    reason,
    delta: {
      schema_version: '2.0.0',
      epoch,
      base_revision: baseRev,
      revision: rev,
      as_of_utc: NOW_NS,
      changed_sections: ['spx_state', 'spxw_ladder', 'spxw_plan'],
      health: healthV2(opts?.sentinel ?? 'RED'),
      invalidate_all: true,
      reason,
    },
  };
}

function resnapV2(epoch: string, rev: string, reason: string): ViewEnvelopeV2 {
  return {
    schema_version: '2.0.0',
    kind: 'resnapshot_required',
    epoch,
    revision: rev,
    as_of_utc: NOW_NS,
    reason,
  };
}

class FakeV2Transport implements BridgeTransport {
  responses: TransportGetResult[] = [];
  barsResponses: TransportGetResult[] = [];
  socketPaths: string[] = [];
  sockets: { handlers: SocketHandlers; close: () => void }[] = [];

  async get(path: string): Promise<TransportGetResult> {
    if (path === '/v2/spx/bars') {
      const next = this.barsResponses.shift();
      if (!next) return { ok: false, status: null, unreachable: true };
      return next;
    }
    const next = this.responses.shift();
    if (!next) return { ok: false, status: null, unreachable: true };
    return next;
  }

  openSocket(path: string, handlers: SocketHandlers) {
    this.socketPaths.push(path);
    let closed = false;
    const handle = {
      handlers,
      close: () => {
        if (closed) return;
        closed = true;
        handlers.onClose();
      },
    };
    this.sockets.push(handle);
    queueMicrotask(() => {
      if (!closed) handlers.onOpen();
    });
    return { close: () => handle.close() };
  }
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
}

describe('v2 coherent session and receiver', () => {
  it('updates state, ladder, and plan atomically together and clears all on Sentinel RED', async () => {
    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:1', '4', '1', { spxPrice: '5000.00' }) });
    const queued: { fn: () => void; ms: number }[] = [];
    const session = createBridgeSession({
      transport,
      schedule: (fn, ms) => void queued.push({ fn, ms }),
    });
    let emissions = 0;
    const unsub = session.subscribe(() => {
      emissions += 1;
    });
    session.start();
    await settle();

    const s1 = session.getSnapshot();
    expect(s1.pill).toBe('Live Bridge');
    expect(s1.marketGeneration).toBe('1');
    expect(s1.revision).toBe('4');
    expect(s1.state?.spx_price).toBe('5000.00');
    expect(s1.ladder?.status).toBe('ok');
    expect(s1.plan?.status).toBe('ok');
    expect(s1.isSynthetic).toBe(true);
    expect(s1.gate.showLadder).toBe(true);
    expect(s1.gate.showPlan).toBe(true);

    // Coherent update advances all three panels in a single emission.
    const beforeUpdate = emissions;
    transport.sockets[0]?.handlers.onMessage(snapV2('epoch:1', '5', '2', { spxPrice: '5012.50' }));
    expect(emissions).toBe(beforeUpdate + 1);
    const s2 = session.getSnapshot();
    expect(s2.marketGeneration).toBe('2');
    expect(s2.revision).toBe('5');
    expect(s2.state?.spx_price).toBe('5012.50');
    expect(s2.ladder?.status).toBe('ok');
    expect(s2.plan?.status).toBe('ok');

    // Sentinel RED clears all panels and overlays immediately.
    transport.sockets[0]?.handlers.onMessage(invV2('epoch:1', '6', 'sentinel-not-green', { baseRev: '5' }));
    const s3 = session.getSnapshot();
    expect(s3.state).toBeNull();
    expect(s3.ladder).toBeNull();
    expect(s3.plan).toBeNull();
    expect(s3.health?.sentinel).toBe('RED');
    expect(s3.gate.closed).toBe(true);
    expect(s3.gate.showLadder).toBe(false);
    expect(s3.gate.showPlan).toBe(false);
    expect(s3.gate.reasons).toContain('sentinel-not-green');
    expect(s3.isSynthetic).toBe(true);
    expect(selectedLevels(s3.state, OVERLAYS_ON)).toEqual([]);

    unsub();
    session.stop();
  });

  it('keeps synthetic badge state across storage invalidation and resnapshot, and resets on a new non-synthetic epoch', () => {
    const rx = new V2StreamReceiver();
    expect(rx.apply(snapV2('epoch:syn', '1', '1', { sources: ['synthetic-live'] }))).toBe(true);
    expect(projectV2ReceiverState(rx).isSynthetic).toBe(true);
    expect(rx.apply(invV2('epoch:syn', '2', 'provenance-unverified', { baseRev: '1', sentinel: 'GREEN' }))).toBe(true);
    expect(projectV2ReceiverState(rx).isSynthetic).toBe(true);
    expect(rx.apply(resnapV2('epoch:syn', '3', 'revision-gap'))).toBe(true);
    expect(projectV2ReceiverState(rx).isSynthetic).toBe(true);
    // New non-synthetic epoch resets synthetic state.
    const liveEnv = snapV2('epoch:live', '1', '1', { sources: ['provider-live'] });
    if (liveEnv.snapshot?.spx_state.payload) {
      liveEnv.snapshot.spx_state.payload.correlation_id = 'corr:live-1';
      if (liveEnv.snapshot.spx_state.payload.flow) {
        delete liveEnv.snapshot.spx_state.payload.flow.synthetic_cvd_only;
      }
    }
    expect(rx.apply(liveEnv)).toBe(true);
    expect(projectV2ReceiverState(rx).isSynthetic).toBe(false);
  });

  it('clears copied ticket readout on plan change or invalidation and hides chart price when withheld', () => {
    const copied = { key: 'epoch:1|2|SPXW 5000C | Premium 10.09', text: 'SPXW 5000C | Premium 10.09' };
    expect(activeCopiedTicket(copied, copied.key)).toBe(copied.text);
    expect(activeCopiedTicket(copied, null)).toBeNull();
    expect(activeCopiedTicket(copied, 'epoch:1|3|SPXW 5000C | Premium 10.59')).toBeNull();
    expect(activeCopiedTicket(null, copied.key)).toBeNull();

    expect(hasAdmittedChartPrice(null)).toBe(false);
    expect(hasAdmittedChartPrice(frame({ spx_price: null }))).toBe(false);
    expect(hasAdmittedChartPrice(frame({ spx_price: '5000.00', as_of_utc: NOW_NS }))).toBe(true);
  });

  it('advances chartPurgeSeq and resets receiver across synthetic/live flips, invalidation, auth loss, offline, and epoch gaps', async () => {
    const rx = new V2StreamReceiver();
    const initialSeq = rx.chartPurgeSeq;
    expect(rx.apply(snapV2('epoch:syn', '1', '1', { sources: ['synthetic-live'] }))).toBe(true);
    const afterSynSeq = rx.chartPurgeSeq;
    expect(afterSynSeq).toBeGreaterThan(initialSeq);

    // Sentinel RED invalidation clears market view and advances purge sequence.
    expect(rx.apply(invV2('epoch:syn', '2', 'sentinel-not-green', { baseRev: '1' }))).toBe(true);
    const afterRedSeq = rx.chartPurgeSeq;
    expect(afterRedSeq).toBeGreaterThan(afterSynSeq);

    // Storage invalidation also advances purge sequence.
    expect(rx.apply(invV2('epoch:syn', '3', 'provenance-unverified', { baseRev: '2', sentinel: 'GREEN' }))).toBe(true);
    const afterStorageSeq = rx.chartPurgeSeq;
    expect(afterStorageSeq).toBeGreaterThan(afterRedSeq);

    // resnapshot_required advances purge sequence.
    expect(rx.apply(resnapV2('epoch:syn', '4', 'revision-gap'))).toBe(true);
    const afterResnapSeq = rx.chartPurgeSeq;
    expect(afterResnapSeq).toBeGreaterThan(afterStorageSeq);

    // Switching to a live non-synthetic epoch resets synthetic flag and advances purge sequence.
    const liveEnv = snapV2('epoch:live', '1', '1', { sources: ['provider-live'] });
    if (liveEnv.snapshot?.spx_state.payload) {
      liveEnv.snapshot.spx_state.payload.correlation_id = 'corr:live-1';
      if (liveEnv.snapshot.spx_state.payload.flow) {
        delete liveEnv.snapshot.spx_state.payload.flow.synthetic_cvd_only;
      }
    }
    expect(rx.apply(liveEnv)).toBe(true);
    expect(rx.isSynthetic).toBe(false);
    expect(rx.chartPurgeSeq).toBeGreaterThan(afterResnapSeq);

    // Session-level purge across Auth Required (403 -> null epoch) and Bridge Offline -> recovery.
    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:A', '4', '1') });
    transport.responses.push({ ok: false, status: 403, body: { detail: 'auth required' }, unreachable: false });
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:A', '4', '1') });
    transport.responses.push({ ok: false, status: null, unreachable: true });
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:B', '1', '1') });

    const queued: { fn: () => void; ms: number }[] = [];
    const session = createBridgeSession({
      transport,
      schedule: (fn, ms) => void queued.push({ fn, ms }),
    });
    session.start();
    await settle();
    const seqEpochA = session.getSnapshot().chartPurgeSeq;
    expect(session.getSnapshot().epoch).toBe('epoch:A');

    // Trigger 403 Auth Required via reconnect -> resets receiver & advances purge seq.
    transport.sockets[0]?.close();
    queued.shift()?.fn();
    await settle();
    const authSnap = session.getSnapshot();
    expect(authSnap.pill).toBe('Auth Required');
    expect(authSnap.epoch).toBeNull();
    expect(authSnap.chartPurgeSeq).toBeGreaterThan(seqEpochA);

    // Recover same epoch:A after null gap -> allowed because receiver reset, still new purge seq.
    queued.shift()?.fn();
    await settle();
    const recoveredA = session.getSnapshot();
    expect(recoveredA.pill).toBe('Live Bridge');
    expect(recoveredA.epoch).toBe('epoch:A');
    expect(recoveredA.chartPurgeSeq).toBeGreaterThan(seqEpochA);

    // Trigger Bridge Offline -> resets receiver & advances purge seq again.
    transport.sockets[1]?.close();
    queued.shift()?.fn();
    await settle();
    const offlineSnap = session.getSnapshot();
    expect(offlineSnap.pill).toBe('Bridge Offline');
    expect(offlineSnap.epoch).toBeNull();
    expect(offlineSnap.chartPurgeSeq).toBeGreaterThan(recoveredA.chartPurgeSeq);

    // Reconnect to epoch:B -> cleanly advances purge seq.
    queued.shift()?.fn();
    await settle();
    const recoveredB = session.getSnapshot();
    expect(recoveredB.pill).toBe('Live Bridge');
    expect(recoveredB.epoch).toBe('epoch:B');
    expect(recoveredB.chartPurgeSeq).toBeGreaterThan(offlineSnap.chartPurgeSeq);
    session.stop();
  });

  it('preserves explicit storage failure reason across same-revision invalidations in either order', () => {
    const rx1 = new V2StreamReceiver();
    expect(rx1.apply(snapV2('e1', '10', '1'))).toBe(true);
    expect(rx1.apply(invV2('e1', '11', 'purpose-unauthorized'))).toBe(true);
    expect(rx1.invalidationReason).toBe('purpose-unauthorized');
    expect(rx1.apply(invV2('e1', '11', 'provenance-unverified'))).toBe(true);
    expect(rx1.invalidationReason).toBe('provenance-unverified');
    expect(rx1.invalidationReasons).toEqual(['purpose-unauthorized', 'provenance-unverified']);
    expect(rx1.apply(snapV2('e1', '11', '2'))).toBe(false);
    expect(rx1.spxState).toBeNull();
    expect(rx1.spxwLadder).toBeNull();
    expect(rx1.spxwPlan).toBeNull();

    const rx2 = new V2StreamReceiver();
    expect(rx2.apply(snapV2('e1', '10', '1'))).toBe(true);
    expect(rx2.apply(invV2('e1', '11', 'provenance-unverified'))).toBe(true);
    expect(rx2.apply(invV2('e1', '11', 'purpose-unauthorized'))).toBe(true);
    expect(rx2.invalidationReason).toBe('provenance-unverified');
    expect(projectV2ReceiverState(rx2).invalidationReason).toBe('provenance-unverified');
  });

  it('tracks resnapshot minimum revision, retains pending invalidations, and recovers cleanly', async () => {
    const rx = new V2StreamReceiver();
    expect(rx.apply(snapV2('e1', '10', '1'))).toBe(true);
    expect(rx.apply(resnapV2('e1', '12', 'revision-gap'))).toBe(true);
    expect(rx.resnapshotMinRevision).toBe(12n);
    expect(rx.apply(snapV2('e1', '11', '2'))).toBe(false);
    expect(rx.spxwPlan).toBeNull();
    // Pending explicit invalidation at 11 survives resnapshot_min_revision=12.
    expect(rx.apply(invV2('e1', '11', 'provenance-unverified'))).toBe(true);
    expect(rx.invalidationReason).toBe('provenance-unverified');
    expect(rx.apply(snapV2('e1', '11', '2'))).toBe(false);
    expect(rx.apply(snapV2('e1', '12', '2'))).toBe(true);
    expect(rx.invalidationReason).toBeNull();
    expect(rx.resnapshotMinRevision).toBeNull();

    // Pending invalidation at 12 blocks snapshot(12); snapshot(13) recovers.
    expect(rx.apply(resnapV2('e1', '14', 'slow-subscriber-overflow'))).toBe(true);
    expect(rx.apply(invV2('e1', '14', 'evidence-superseded', { baseRev: '12' }))).toBe(true);
    expect(rx.apply(snapV2('e1', '14', '3'))).toBe(false);
    expect(rx.apply(snapV2('e1', '15', '3'))).toBe(true);

    // Reconnect sends ?epoch=&last_revision= without credentials.
    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:r', '10', '1') });
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:r', '12', '2') });
    const queued: { fn: () => void; ms: number }[] = [];
    const session = createBridgeSession({
      transport,
      schedule: (fn, ms) => void queued.push({ fn, ms }),
    });
    session.start();
    await settle();
    expect(transport.socketPaths[0]).toBe('/v2/stream?epoch=epoch%3Ar&last_revision=10');
    transport.sockets[0]?.close();
    queued[0]?.fn();
    await settle();
    expect(transport.socketPaths[1]).toBe('/v2/stream?epoch=epoch%3Ar&last_revision=12');
    expect(session.getSnapshot().marketGeneration).toBe('2');
    session.stop();
  });

  it('handles HTTP 503 resnapshot retry and 403 Auth Required without falling back to demo', async () => {
    const transport503 = new FakeV2Transport();
    transport503.responses.push({
      ok: false,
      status: 503,
      body: resnapV2('epoch:1', '4', 'snapshot-inconsistent'),
      unreachable: false,
    });
    transport503.responses.push({ ok: true, status: 200, body: snapV2('epoch:1', '4', '1') });
    const session503 = createBridgeSession({ transport: transport503, schedule: () => {} });
    session503.start();
    await settle();
    expect(session503.getSnapshot().pill).toBe('Live Bridge');
    expect(session503.getSnapshot().marketGeneration).toBe('1');
    session503.stop();

    const transport403 = new FakeV2Transport();
    transport403.responses.push({
      ok: false,
      status: 403,
      body: { detail: 'v2 authentication required' },
      unreachable: false,
    });
    const session403 = createBridgeSession({ transport: transport403, schedule: () => {} });
    session403.start();
    await settle();
    const s403 = session403.getSnapshot();
    expect(s403.pill).toBe('Auth Required');
    expect(s403.authRequired).toBe(true);
    expect(s403.gate.closed).toBe(true);
    expect(s403.gate.reasons).toEqual(['v2-auth-required']);
    session403.stop();
  });

  it('keeps high-range revisions and nanosecond timestamps exact strings with BigInt checks', () => {
    const hiA = '9007199254740993';
    const hiB = '9007199254740994';
    const env = snapV2('epoch:hi', hiA, '9007199254740995', { asOfUtc: '1797350410000000123' });
    const parsed = parseViewEnvelope(env);
    expect(parsed).not.toBeNull();
    expect(parsed?.revision).toBe(hiA);
    expect(parsed?.as_of_utc).toBe('1797350410000000123');
    const rx = new V2StreamReceiver();
    expect(rx.apply(parsed!)).toBe(true);
    expect(rx.apply(invV2('epoch:hi', hiB, 'provenance-unverified', { baseRev: hiA }))).toBe(true);
    expect(rx.apply(snapV2('epoch:hi', hiA, '9007199254740995'))).toBe(false);
    expect(rx.lastRevision.toString()).toBe(hiB);
  });

  it('labels price-assembled candles distinctly and resets on epoch change', async () => {
    const feed = createBridgeFeed();
    expect(feed.info?.().displayName).toContain('Price-Assembled Candles');
    expect(ASSEMBLED_CANDLES_NOTE).toMatch(/not verified historical OHLCV/i);
    expect(VERIFIED_OHLCV_NOTE).toMatch(/Verified historical OHLCV/i);
    expect(MIXED_CANDLES_NOTE).toMatch(/forming candle assembled/i);
    expect(WITHHELD_CANDLES_NOTE).toMatch(/No admitted SPX candles/i);
    feed.push(5000, 1_760_000_000_000);
    expect(feed.candleMode()).toBe('price-assembled');
    expect((await feed.getBars('SPX', '1', {})).length).toBe(1);
    feed.reset();
    expect(feed.candleMode()).toBe('none');
    expect((await feed.getBars('SPX', '1', {})).length).toBe(0);
  });

  it('seeds verified OHLCV bars separately, never lets ticks overwrite closed bars, and clears on invalidation', async () => {
    const t0 = 1_797_350_100_000;
    const t1 = t0 + 300_000;
    const feed = createBridgeFeed();
    expect(
      feed.seedVerifiedBars([
        { time: t0, open: 5000, high: 5004, low: 4999, close: 5003, volume: 100 },
        { time: t1, open: 5003, high: 5006, low: 5001, close: 5005, volume: 120 },
      ]),
    ).toBe(true);
    expect(feed.candleMode()).toBe('verified-ohlcv');
    // Tick at or before last closed verified bar must be ignored.
    feed.push(9999, t1);
    const barsBefore = await feed.getBars('SPX', '5', {});
    expect(barsBefore.length).toBe(2);
    expect(barsBefore[1]?.close).toBe(5005);
    // Strictly newer tick forms a live assembled tail without altering verified bars.
    feed.push(5008, t1 + 300_000);
    expect(feed.candleMode()).toBe('mixed');
    const barsMixed = await feed.getBars('SPX', '5', {});
    expect(barsMixed.length).toBe(3);
    expect(barsMixed[1]?.close).toBe(5005);
    expect(barsMixed[2]?.close).toBe(5008);
    await expect(feed.getBars('SPX', '1', {})).rejects.toThrow();
    feed.reset();
    expect(feed.candleMode()).toBe('none');

    // Wire-level parsing + session gating.
    const barsBody: SpxBarsResponseV2 = {
      schema_version: '2.0.0',
      epoch: 'epoch:bars',
      revision: '4',
      market_generation: '1',
      as_of_utc: NOW_NS,
      status: 'ok',
      bar_duration_ns: '300000000000',
      authorization: { schema_version: '2.0.0', status: 'authorized' },
      provenance: { schema_version: '2.0.0', status: 'committed-storage', record_count: 1 },
      sources: ['synthetic-live'],
      bars: [
        {
          schema_version: '2.0.0',
          bar_id: 'bar:1',
          start_time_utc: '1797350100000000000',
          end_time_utc: '1797350400000000000',
          available_time_utc: '1797350400000000000',
          open: '5000.00',
          high: '5004.00',
          low: '4999.00',
          close: '5003.00',
          volume: '100',
          source: 'synthetic-live',
        },
      ],
    };
    expect(parseSpxBarsResponse(barsBody)).not.toBeNull();
    expect(
      parseSpxBarsResponse({
        ...barsBody,
        provenance: { schema_version: '2.0.0', status: 'unverified' },
      }),
    ).toBeNull();

    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:bars', '4', '1') });
    transport.barsResponses.push({ ok: true, status: 200, body: barsBody });
    const session = createBridgeSession({ transport, schedule: () => {} });
    session.start();
    await settle();
    expect(session.getSnapshot().verifiedBars.length).toBe(1);
    expect(session.getSnapshot().barsProvenance).toBe('committed-storage');

    // Sentinel RED immediately clears verifiedBars.
    transport.sockets[0]?.handlers.onMessage(invV2('epoch:bars', '5', 'sentinel-not-green', { baseRev: '4' }));
    expect(session.getSnapshot().verifiedBars.length).toBe(0);
    expect(session.getSnapshot().barsProvenance).toBe('none');
    session.stop();
  });
});


describe('historical candle duration boundary', () => {
  it('keeps all prints inside a completed five-minute bar from changing its OHLC', async () => {
    const feed = createBridgeFeed();
    const time = 1_797_350_100_000;
    feed.seedVerifiedBars([{ time, open: 5000, high: 5004, low: 4999, close: 5003, volume: 100 }]);
    feed.push(9999, time + 60_000);
    feed.push(9999, time + 299_999);
    expect(feed.candleMode()).toBe('verified-ohlcv');
    expect((await feed.getBars('SPX', '5', {}))[0]?.close).toBe(5003);
    feed.push(5006, time + 300_000);
    expect((await feed.getBars('SPX', '5', {})).length).toBe(2);
  });
  it('refuses to represent five-minute history as one-minute OHLCV', async () => {
    const feed = createBridgeFeed();
    feed.seedVerifiedBars([{ time: 1_797_350_100_000, open: 5000, high: 5004, low: 4999, close: 5003 }]);
    await expect(feed.getBars('SPX', '1', {})).rejects.toThrow();
  });
});


function barsFixture(revision = '4', close = '5003.00'): SpxBarsResponseV2 {
  return {
    schema_version: '2.0.0', epoch: 'epoch:fetch', revision, market_generation: '1',
    as_of_utc: NOW_NS, status: 'ok', bar_duration_ns: '300000000000',
    authorization: { schema_version: '2.0.0', status: 'authorized' },
    provenance: { schema_version: '2.0.0', status: 'committed-storage', record_count: 1 },
    sources: ['synthetic-live'], bars: [{
      schema_version: '2.0.0', bar_id: 'bar:fetch', source: 'synthetic-live',
      start_time_utc: '1797350100000000000', end_time_utc: '1797350400000000000',
      available_time_utc: '1797350400000000000', open: '5000.00', high: '5010.00',
      low: '4999.00', close, volume: '100',
    }],
  };
}

describe('verified five-minute bar admission', () => {
  it('rejects wrong duration, duplicate, unordered, future and out-of-range timestamps', () => {
    const valid = barsFixture();
    const bar = valid.bars[0]!;
    const prior = { ...bar, bar_id: 'bar:prior', start_time_utc: '1797349800000000000', end_time_utc: '1797350100000000000', available_time_utc: '1797350100000000000' };
    expect(parseSpxBarsResponse({ ...valid, bars: [prior, bar] })).not.toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bar_duration_ns: '600000000000' })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [bar, bar] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [bar, prior] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...prior, bar_id: bar.bar_id }, bar] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, source: 'unlisted-source' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, sources: [] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, available_time_utc: '1797350500000000000' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, start_time_utc: '99999999999999999999' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, start_time_utc: '1797350100' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, volume: '-1' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, low: '5001' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, high: '5000.0000000000000000001', close: '5000.0000000000000000002' }] })).toBeNull();
    expect(parseSpxBarsResponse({ ...valid, bars: [{ ...bar, open: '9'.repeat(65) }] })).toBeNull();
  });
});

describe('bars fetch recovery and revision fencing', () => {
  it('retries a refused fetch for the same generation', async () => {
    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:fetch', '4', '1') });
    transport.barsResponses.push(
      { ok: false, status: 503, unreachable: false, body: { ...barsFixture(), status: 'refused', reason: 'snapshot-inconsistent', bars: [] } },
      { ok: true, status: 200, body: barsFixture() },
    );
    const session = createBridgeSession({ transport, schedule: () => {} });
    try {
      session.start(); await settle();
      transport.sockets[0]?.handlers.onOpen(); await settle();
      expect(session.getSnapshot().verifiedBars).toHaveLength(1);
    } finally { session.stop(); }
  });

  it('rejects a bars response from an older revision of the same generation', async () => {
    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:fetch', '5', '1') });
    transport.barsResponses.push({ ok: true, status: 200, body: barsFixture('4') });
    const session = createBridgeSession({ transport, schedule: () => {} });
    try {
      session.start(); await settle();
      expect(session.getSnapshot().verifiedBars).toHaveLength(0);
    } finally { session.stop(); }
  });

  it('paints Auth Required and purges data when bars authentication is lost', async () => {
    const transport = new FakeV2Transport();
    transport.responses.push({ ok: true, status: 200, body: snapV2('epoch:fetch', '4', '1') });
    transport.barsResponses.push({ ok: false, status: 403, unreachable: false, body: {} });
    const session = createBridgeSession({ transport, schedule: () => {} });
    try {
      session.start(); await settle();
      expect(session.getSnapshot().authRequired).toBe(true);
      expect(session.getSnapshot().gate.closed).toBe(true);
      expect(session.getSnapshot().verifiedBars).toHaveLength(0);
    } finally { session.stop(); }
  });
});


it('records a close/reopen fence before any React render can coalesce the notifications', async () => {
  const transport = new FakeV2Transport();
  transport.responses.push({ok:true,status:200,body:snapV2('epoch:batched','1','1')});
  const session=createBridgeSession({transport,schedule:()=>{}});
  session.start();await settle();
  const initial=session.getSnapshot();
  expect(initial.connectionGeneration).toBe(initial.viewConnectionGeneration);
  // Deliberately inspect only the final snapshot, as a batched subscriber would.
  transport.sockets[0]!.handlers.onClose();
  transport.sockets[0]!.handlers.onOpen();
  const reopened=session.getSnapshot();
  expect(reopened.pill).toBe('Live Bridge');
  expect(reopened.state).not.toBeNull(); // legacy retained receiver, not new proof
  expect(reopened.connectionGeneration).not.toBe(reopened.viewConnectionGeneration);
  const lease=makeWorkspaceLease(reopened,Date.now(),0);
  expect(leasedWorkspaceSnapshot(reopened,lease,Date.now(),1).state).toBeNull();
  transport.sockets[0]!.handlers.onMessage(snapV2('epoch:batched','2','2'));
  const fresh=session.getSnapshot();
  expect(fresh.connectionGeneration).toBe(fresh.viewConnectionGeneration);
  expect(leasedWorkspaceSnapshot(fresh,makeWorkspaceLease(fresh,Date.now(),2),Date.now(),3).state).not.toBeNull();
  session.stop();
});


it('does not acknowledge an old HTTP snapshot during reconnect merely because it returned 200', async () => {
  const transport=new FakeV2Transport();
  transport.responses.push({ok:true,status:200,body:snapV2('epoch:duplicate','1','1')});
  transport.responses.push({ok:true,status:200,body:snapV2('epoch:duplicate','1','1')});
  const queued: (()=>void)[]=[];
  const session=createBridgeSession({transport,schedule:fn=>void queued.push(fn)});
  session.start();await settle();
  transport.sockets[0]!.close();queued[0]!();await settle();
  const duplicate=session.getSnapshot();
  expect(duplicate.pill).toBe('Live Bridge');
  expect(duplicate.connectionGeneration).not.toBe(duplicate.viewConnectionGeneration);
  expect(leasedWorkspaceSnapshot(duplicate,makeWorkspaceLease(duplicate,Date.now(),0),Date.now(),1).state).toBeNull();
  transport.sockets[1]!.handlers.onMessage(snapV2('epoch:duplicate','2','2'));
  expect(session.getSnapshot().connectionGeneration).toBe(session.getSnapshot().viewConnectionGeneration);
  session.stop();
});

function spxOnlySnapshot(): ViewEnvelopeV2 {
  const env=snapV2('epoch:fetch','4','1');
  const snapshot=env.snapshot!;
  snapshot.spxw_ladder={...snapshot.spxw_ladder,status:'unavailable',reason:'feed-unavailable',payload:null};
  snapshot.spxw_plan={...snapshot.spxw_plan,status:'unavailable',reason:'feed-unavailable',payload:null};
  return env;
}
describe('SPX-only optional options projections',()=>{
  it('fetches verified SPX bars while unavailable optional options remain absent',async()=>{
    const transport=new FakeV2Transport();
    transport.responses.push({ok:true,status:200,body:spxOnlySnapshot()});
    transport.barsResponses.push({ok:true,status:200,body:barsFixture()});
    const session=createBridgeSession({transport,schedule:()=>undefined});
    try {
      session.start();await settle();await settle();
      const view=session.getSnapshot();
      expect(view.state?.spx_price).toBe('5000.00');
      expect(view.gate.closed).toBe(false);
      expect(view.verifiedBars).toHaveLength(1);
      expect(view.ladder).toBeNull();expect(view.plan).toBeNull();
      expect(view.gate.showLadder).toBe(false);expect(view.gate.showPlan).toBe(false);
    } finally {session.stop();}
  });
  it.each(['ladder','plan'] as const)('preserves an actual %s refusal even with a valid SPX view',section=>{
    const env=spxOnlySnapshot();const snap=env.snapshot!;
    if(section==='ladder')snap.spxw_ladder={...snap.spxw_ladder,status:'abstain',reason:'purpose-unauthorized'};
    else snap.spxw_plan={...snap.spxw_plan,status:'refused',reason:'provenance-unverified'};
    const receiver=new V2StreamReceiver();expect(receiver.apply(env)).toBe(true);
    const view=projectV2ReceiverState(receiver);const gate=evaluateGate({offline:false,...view});
    expect(gate.closed).toBe(true);expect(gate.showLadder).toBe(false);expect(gate.showPlan).toBe(false);
  });
  it('does not admit a refused SPX section when both options sections are unavailable',()=>{
    const env=spxOnlySnapshot();env.snapshot!.spx_state={...env.snapshot!.spx_state,status:'refused',reason:'purpose-unauthorized',payload:null};
    const receiver=new V2StreamReceiver();expect(receiver.apply(env)).toBe(true);
    const view=projectV2ReceiverState(receiver);expect(view.state).toBeNull();
    expect(evaluateGate({offline:false,...view}).closed).toBe(true);
  });
});

describe('SPX-only health refusals',()=>{
  it.each(['RED','UNKNOWN'] as const)('keeps %s health closed without optional options',sentinel=>{
    const env=spxOnlySnapshot();env.snapshot!.health=healthV2(sentinel);
    const receiver=new V2StreamReceiver();expect(receiver.apply(env)).toBe(true);
    const view=projectV2ReceiverState(receiver);
    expect(evaluateGate({offline:false,...view}).closed).toBe(true);
  });
});
