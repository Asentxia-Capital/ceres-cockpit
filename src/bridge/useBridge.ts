import { useSyncExternalStore } from 'react';
import { BridgeClient, browserTransport, type BridgeTransport } from './client';
import { evaluateGate, type GateInput } from './gate';
import { parseViewEnvelope, projectV2ReceiverState, V2StreamReceiver, type OhlcvBarV2 } from './v2';
import type {
  ConnectionPill,
  GateDecision,
  HealthResponse,
  SpxStateFrame,
  SpxwLadderResponse,
  SpxwPlanResponse,
} from './types';

export interface BridgeSnapshot {
  /** Client event-boundary fences; never read from provider/wire payloads. */
  connectionGeneration?: number;
  viewConnectionGeneration?: number;
  pill: ConnectionPill;
  health: HealthResponse | null;
  state: SpxStateFrame | null;
  ladder: SpxwLadderResponse | null;
  plan: SpxwPlanResponse | null;
  gate: GateDecision;
  error: string | null;
  epoch: string | null;
  revision: string | null;
  marketGeneration: string | null;
  asOfUtc: string | null;
  expiresAtUtc: string | null;
  invalidationReason: string | null;
  invalidationReasons: string[];
  resnapshotMinRevision: string | null;
  authRequired: boolean;
  isSynthetic: boolean;
  evidenceSources: string[];
  chartPurgeSeq: number;
  verifiedBars: readonly OhlcvBarV2[];
  barsProvenance: 'none' | 'committed-storage';
}

export interface BridgeSession {
  start(): void;
  stop(): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): BridgeSnapshot;
}

const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 10000];
const MAX_HTTP_RESNAPSHOT_RETRIES = 3;

function emptyGate(offline: boolean, authRequired = false): GateDecision {
  return evaluateGate({
    offline,
    authRequired,
    health: null,
    state: null,
    ladder: null,
    plan: null,
  });
}

function emptyV2Fields() {
  return {
    connectionGeneration: 0,
    viewConnectionGeneration: -1,
    epoch: null as string | null,
    revision: null as string | null,
    marketGeneration: null as string | null,
    asOfUtc: null as string | null,
    expiresAtUtc: null as string | null,
    invalidationReason: null as string | null,
    invalidationReasons: [] as string[],
    resnapshotMinRevision: null as string | null,
    authRequired: false,
    isSynthetic: false,
    evidenceSources: [] as string[],
    chartPurgeSeq: 0,
    verifiedBars: [] as readonly OhlcvBarV2[],
    barsProvenance: 'none' as const,
  };
}

export function createBridgeSession(options?: {
  transport?: BridgeTransport;
  schedule?: (fn: () => void, ms: number) => void;
  pollMs?: number;
  protocol?: 'v1' | 'v2';
}): BridgeSession {
  const transport = options?.transport ?? browserTransport();
  const schedule = options?.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
  const pollMs = options?.pollMs ?? 2000;
  const protocol = options?.protocol ?? 'v2';
  const client = new BridgeClient(transport);
  const receiver = new V2StreamReceiver();
  let snapshot: BridgeSnapshot = {
    pill: 'Reconnecting',
    health: null,
    state: null,
    ladder: null,
    plan: null,
    gate: emptyGate(false),
    error: null,
    ...emptyV2Fields(),
  };
  const listeners = new Set<() => void>();
  let socket: { close: () => void } | null = null;
  let socketToken = 0;
  let stopped = true;
  let attempt = 0;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let generation = 0;
  let localPurgeSeq = 0;
  let connectionGeneration = 0;
  let viewConnectionGeneration = -1;
  let wasGateClosed = false;
  let verifiedBars: readonly OhlcvBarV2[] = [];
  let barsProvenance: 'none' | 'committed-storage' = 'none';
  let barsRequestSeq = 0;
  let barsFetchKey: string | null = null;
  let barsFetchedForKey: string | null = null;

  function clearVerifiedBars(): void {
    barsRequestSeq += 1;
    verifiedBars = [];
    barsProvenance = 'none';
    barsFetchKey = null;
    barsFetchedForKey = null;
  }

  async function fetchVerifiedBars(
    gen: number,
    expectedEpoch: string,
    expectedMarketGen: string,
    expectedRevision: string,
  ): Promise<void> {
    const key = `${expectedEpoch}|${expectedMarketGen}|${expectedRevision}`;
    if (barsFetchKey === key || barsFetchedForKey === key) return;
    barsFetchKey = key;
    const requestSeq = ++barsRequestSeq;
    try {
      const result = await client.spxBarsV2();
      if (
        gen !== generation ||
        stopped ||
        barsFetchKey !== key ||
        requestSeq !== barsRequestSeq ||
        receiver.lastRevision.toString() !== expectedRevision ||
        receiver.epoch !== expectedEpoch ||
        receiver.snapshot?.market_generation !== expectedMarketGen ||
        snapshot.gate.closed
      ) {
        return;
      }
      if (result.kind === 'auth-required') {
        closeSocket();
        receiver.reset();
        clearVerifiedBars();
        localPurgeSeq += 1;
        wasGateClosed = true;
        paint({
          pill: 'Auth Required', health: null, state: null, ladder: null, plan: null,
          ...emptyV2Fields(), authRequired: true, error: 'v2-auth-required',
          chartPurgeSeq: receiver.chartPurgeSeq + localPurgeSeq,
        }, false);
        scheduleReconnect(gen);
        return;
      }
      const payload = result.response;
      if (
        result.status === 200 &&
        payload.status === 'ok' &&
        payload.epoch === expectedEpoch &&
        payload.revision === expectedRevision &&
        payload.market_generation === expectedMarketGen &&
        payload.authorization.status === 'authorized' &&
        payload.provenance.status === 'committed-storage' &&
        payload.bars.length > 0
      ) {
        verifiedBars = payload.bars;
        barsProvenance = 'committed-storage';
        barsFetchedForKey = key;
        paint({ verifiedBars, barsProvenance }, false);
      } else {
        verifiedBars = [];
        barsProvenance = 'none';
        barsFetchedForKey = null;
        paint({ verifiedBars, barsProvenance }, false);
      }
    } catch {
      if (requestSeq === barsRequestSeq && !stopped) {
        verifiedBars = [];
        barsProvenance = 'none';
        paint({ verifiedBars, barsProvenance }, false);
      }
    } finally {
      if (requestSeq === barsRequestSeq) barsFetchKey = null;
    }
  }

  function emit(next: BridgeSnapshot): void {
    snapshot = { ...next, connectionGeneration, viewConnectionGeneration };
    for (const listener of listeners) listener();
  }

  function paint(partial: Partial<BridgeSnapshot>, offline: boolean): void {
    const health = partial.health === undefined ? snapshot.health : partial.health;
    const state = partial.state === undefined ? snapshot.state : partial.state;
    const ladder = partial.ladder === undefined ? snapshot.ladder : partial.ladder;
    const plan = partial.plan === undefined ? snapshot.plan : partial.plan;
    const authRequired = partial.authRequired ?? snapshot.authRequired;
    const invalidationReason =
      partial.invalidationReason === undefined ? snapshot.invalidationReason : partial.invalidationReason;
    const invalidationReasons =
      partial.invalidationReasons === undefined ? snapshot.invalidationReasons : partial.invalidationReasons;
    const input: GateInput = {
      offline,
      authRequired,
      health,
      state,
      ladder,
      plan,
      invalidationReason,
      invalidationReasons,
    };
    emit({
      pill: partial.pill ?? snapshot.pill,
      health,
      state,
      ladder,
      plan,
      gate: evaluateGate(input),
      error: partial.error === undefined ? snapshot.error : partial.error,
      epoch: partial.epoch === undefined ? snapshot.epoch : partial.epoch,
      revision: partial.revision === undefined ? snapshot.revision : partial.revision,
      marketGeneration:
        partial.marketGeneration === undefined ? snapshot.marketGeneration : partial.marketGeneration,
      asOfUtc: partial.asOfUtc === undefined ? snapshot.asOfUtc : partial.asOfUtc,
      expiresAtUtc: partial.expiresAtUtc === undefined ? snapshot.expiresAtUtc : partial.expiresAtUtc,
      invalidationReason,
      invalidationReasons,
      resnapshotMinRevision:
        partial.resnapshotMinRevision === undefined
          ? snapshot.resnapshotMinRevision
          : partial.resnapshotMinRevision,
      authRequired,
      isSynthetic: partial.isSynthetic ?? snapshot.isSynthetic,
      evidenceSources:
        partial.evidenceSources === undefined ? snapshot.evidenceSources : partial.evidenceSources,
      chartPurgeSeq:
        partial.chartPurgeSeq === undefined ? snapshot.chartPurgeSeq : partial.chartPurgeSeq,
      verifiedBars:
        partial.verifiedBars === undefined ? snapshot.verifiedBars : partial.verifiedBars,
      barsProvenance:
        partial.barsProvenance === undefined ? snapshot.barsProvenance : partial.barsProvenance,
    });
  }

  function paintFromReceiver(pill: ConnectionPill, error: string | null = null): void {
    const view = projectV2ReceiverState(receiver);
    const gate = evaluateGate({
      offline: false,
      authRequired: false,
      health: view.health,
      state: view.state,
      ladder: view.ladder,
      plan: view.plan,
      invalidationReason: view.invalidationReason,
      invalidationReasons: view.invalidationReasons,
      expiredReason: view.expiredReason,
      resnapshotReason: view.resnapshotReason,
    });
    if (gate.closed && !wasGateClosed) {
      localPurgeSeq += 1;
    }
    if (gate.closed || view.epoch == null || view.marketGeneration == null) {
      clearVerifiedBars();
    } else if (barsFetchedForKey != null && barsFetchedForKey !== `${view.epoch}|${view.marketGeneration}|${view.revision}`) {
      verifiedBars = [];
      barsProvenance = 'none';
    }
    wasGateClosed = gate.closed;
    emit({
      pill,
      health: view.health,
      state: view.state,
      ladder: view.ladder,
      plan: view.plan,
      gate,
      error,
      epoch: view.epoch,
      revision: view.revision,
      marketGeneration: view.marketGeneration,
      asOfUtc: view.asOfUtc,
      expiresAtUtc: view.expiresAtUtc,
      invalidationReason: view.invalidationReason,
      invalidationReasons: view.invalidationReasons,
      resnapshotMinRevision: view.resnapshotMinRevision,
      authRequired: false,
      isSynthetic: view.isSynthetic,
      evidenceSources: view.evidenceSources,
      chartPurgeSeq: view.chartPurgeSeq + localPurgeSeq,
      verifiedBars,
      barsProvenance,
    });
    if (!gate.closed && view.epoch != null && view.marketGeneration != null && view.revision != null && protocol === 'v2') {
      void fetchVerifiedBars(generation, view.epoch, view.marketGeneration, view.revision);
    }
  }

  function closeSocket(): void {
    socketToken += 1;
    const current = socket;
    socket = null;
    current?.close();
  }

  function scheduleReconnect(gen: number): void {
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 10000;
    attempt += 1;
    schedule(() => {
      void reconnect(gen);
    }, delay);
  }

  async function refreshHttpV1(gen: number): Promise<boolean> {
    try {
      const health = await client.health();
      if (gen !== generation) return false;
      if (!health) throw new Error('invalid-payload');
      const [state, ladder, plan] = await Promise.all([client.state(), client.ladder(), client.plan()]);
      if (gen !== generation) return false;
      paint(
        {
          health,
          state,
          ladder,
          plan,
          error: null,
          pill: snapshot.pill === 'Bridge Offline' ? 'Reconnecting' : snapshot.pill,
          authRequired: false,
        },
        false,
      );
      return true;
    } catch (error) {
      if (gen !== generation || stopped) return false;
      const unreachable = error instanceof Error && error.message === 'bridge-unreachable';
      paint(
        {
          pill: 'Bridge Offline',
          health: null,
          state: null,
          ladder: null,
          plan: null,
          error: unreachable ? 'bridge-unreachable' : 'invalid-payload',
          ...emptyV2Fields(),
        },
        true,
      );
      closeSocket();
      scheduleReconnect(gen);
      return false;
    }
  }

  async function refreshHttpV2(gen: number): Promise<boolean> {
    try {
      for (let retry = 0; retry < MAX_HTTP_RESNAPSHOT_RETRIES; retry += 1) {
        const result = await client.viewV2();
        if (gen !== generation || stopped) return false;
        if (result.kind === 'auth-required') {
          closeSocket();
          receiver.reset();
          clearVerifiedBars();
          localPurgeSeq += 1;
          wasGateClosed = true;
          paint(
            {
              pill: 'Auth Required',
              health: null,
              state: null,
              ladder: null,
              plan: null,
              error: 'v2-auth-required',
              ...emptyV2Fields(),
              authRequired: true,
              chartPurgeSeq: receiver.chartPurgeSeq + localPurgeSeq,
            },
            false,
          );
          scheduleReconnect(gen);
          return false;
        }
        const env = result.envelope;
        if (result.status === 503 || env.kind === 'resnapshot_required') {
          receiver.apply(env);
          paintFromReceiver('Reconnecting', env.reason ?? 'snapshot-inconsistent');
          continue;
        }
        const accepted = receiver.apply(env);
        if (accepted && env.kind === 'snapshot') viewConnectionGeneration = connectionGeneration;
        paintFromReceiver(snapshot.pill === 'Live Bridge' ? 'Live Bridge' : 'Reconnecting', null);
        return true;
      }
      scheduleReconnect(gen);
      return false;
    } catch (error) {
      if (gen !== generation || stopped) return false;
      const unreachable = error instanceof Error && error.message === 'bridge-unreachable';
      closeSocket();
      receiver.reset();
      clearVerifiedBars();
      localPurgeSeq += 1;
      wasGateClosed = true;
      paint(
        {
          pill: 'Bridge Offline',
          health: null,
          state: null,
          ladder: null,
          plan: null,
          error: unreachable ? 'bridge-unreachable' : 'invalid-payload',
          ...emptyV2Fields(),
          chartPurgeSeq: receiver.chartPurgeSeq + localPurgeSeq,
        },
        true,
      );
      scheduleReconnect(gen);
      return false;
    }
  }

  function connectV1(gen: number): void {
    if (stopped || gen !== generation) return;
    const token = ++socketToken;
    const previous = socket;
    let closed = false;
    socket = client.stream({
      onOpen() {
        if (gen !== generation || token !== socketToken) return;
        attempt = 0;
        paint({ pill: 'Live Bridge' }, false);
      },
      onMessage(body) {
        if (gen !== generation || token !== socketToken) return;
        const frame = parseStream(body);
        if (!frame) {
          paint({ state: null, error: 'invalid-payload' }, false);
          return;
        }
        paint({ state: frame, error: null, pill: 'Live Bridge' }, false);
      },
      onClose() {
        if (closed || token !== socketToken || stopped || gen !== generation) return;
        closed = true;
        if (snapshot.pill === 'Bridge Offline') return;
        paint({ pill: 'Reconnecting' }, false);
        scheduleReconnect(gen);
      },
    });
    previous?.close();
  }

  function connectV2(gen: number): void {
    if (stopped || gen !== generation) return;
    const token = ++socketToken;
    const previous = socket;
    let closed = false;
    const params =
      receiver.epoch != null && receiver.lastRevision >= 0n
        ? { epoch: receiver.epoch, lastRevision: receiver.lastRevision.toString() }
        : {};
    socket = client.streamV2(params, {
      onOpen() {
        if (gen !== generation || token !== socketToken) return;
        attempt = 0;
        paintFromReceiver('Live Bridge', null);
      },
      onMessage(body) {
        if (gen !== generation || token !== socketToken) return;
        const env = parseViewEnvelope(body);
        if (!env) {
          paintFromReceiver('Reconnecting', 'invalid-payload');
          return;
        }
        const accepted = receiver.apply(env);
        if (!accepted) {
          return;
        }
        if (env.kind === 'snapshot') viewConnectionGeneration = connectionGeneration;
        paintFromReceiver('Live Bridge', null);
      },
      onClose() {
        if (closed || token !== socketToken || stopped || gen !== generation) return;
        closed = true;
        if (snapshot.pill === 'Bridge Offline' || snapshot.pill === 'Auth Required') return;
        connectionGeneration += 1;
        paintFromReceiver('Reconnecting', null);
        scheduleReconnect(gen);
      },
    });
    previous?.close();
  }

  async function reconnect(gen: number): Promise<void> {
    if (protocol === 'v1') {
      const ok = await refreshHttpV1(gen);
      if (ok) connectV1(gen);
      return;
    }
    const ok = await refreshHttpV2(gen);
    if (ok) connectV2(gen);
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      generation += 1;
      const gen = generation;
      attempt = 0;
      paint({ pill: 'Reconnecting', error: null, authRequired: false }, false);
      void reconnect(gen);
      if (protocol === 'v1') {
        pollTimer = setInterval(() => {
          if (snapshot.pill === 'Bridge Offline') return;
          void refreshHttpV1(gen);
        }, pollMs);
      }
    },
    stop() {
      stopped = true;
      generation += 1;
      closeSocket();
      receiver.reset();
      clearVerifiedBars();
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return snapshot;
    },
  };
}

function parseStream(body: unknown): SpxStateFrame | null {
  if (!body || typeof body !== 'object') return null;
  const row = body as SpxStateFrame;
  if (row.schema_version !== '1.0.0' || typeof row.frame_id !== 'string' || typeof row.ood_novelty !== 'boolean') {
    return null;
  }
  return row;
}

let singleton: BridgeSession | null = null;

export function bridgeSession(): BridgeSession {
  if (!singleton) singleton = createBridgeSession();
  return singleton;
}

export function useBridge(): BridgeSnapshot {
  const session = bridgeSession();
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}
