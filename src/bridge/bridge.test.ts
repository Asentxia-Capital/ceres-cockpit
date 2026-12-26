import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rankContracts, quoteContract } from '../analytics/contracts';
import { analyze } from '../analytics/structure';
import { SYMBOLS } from '../data/symbols';
import { parseChartCommand } from '../chart/commands';
import { OVERLAYS_ON, selectedLevels } from '../chart/levels';
import { nsToMs } from '../chart/bridgeBars';
import { BridgeClient, type BridgeTransport, type SocketHandlers } from './client';
import { frame, health, ladder, plan } from './fixtures';
import { evaluateGate } from './gate';
import { parseBridgeJson } from './parse';
import { copyTicket } from './ticket';
import { createBridgeSession } from './useBridge';
import type { SentinelName } from './types';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function walk(rel: string, seen = new Set<string>()): Set<string> {
  const file = join(root, rel);
  if (seen.has(file)) return seen;
  seen.add(file);
  const text = readFileSync(file, 'utf8');
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('import type')) continue;
    if (line.includes('import(')) continue;
    for (const match of line.matchAll(/from '(\.[^']+)'/g)) {
      const spec = match[1] ?? '';
      const base = resolve(dirname(file), spec);
      if (base.endsWith('.json')) {
        JSON.parse(readFileSync(base, 'utf8'));
        continue;
      }
      const next = base.endsWith('.ts') || base.endsWith('.tsx') ? base : `${base}.ts`;
      const target = existsSync(next) ? next : `${base}.tsx`;
      walk(target.slice(root.length + 1), seen);
    }
  }
  return seen;
}

class FakeTransport implements BridgeTransport {
  fail = false;
  healthBody: unknown = health();
  stateBody: unknown = frame();
  ladderBody: unknown = ladder();
  planBody: unknown = plan();
  sockets: { handlers: SocketHandlers; close: () => void }[] = [];

  async get(path: string) {
    if (this.fail) return { ok: false as const, unreachable: true as const };
    const body = path.endsWith('/health')
      ? this.healthBody
      : path.endsWith('/state')
        ? this.stateBody
        : path.endsWith('/ladder')
          ? this.ladderBody
          : this.planBody;
    return { ok: true as const, body };
  }

  openSocket(_path: string, handlers: SocketHandlers) {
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

function sessionFor(transport: FakeTransport) {
  const queued: { fn: () => void; ms: number }[] = [];
  const session = createBridgeSession({
    transport,
    pollMs: 60_000,
    protocol: 'v1',
    schedule(fn, ms) {
      queued.push({ fn, ms });
    },
  });
  return { session, queued };
}

describe('fail closed', () => {
  it('admits a green frame, ladder, and unsized plan', () => {
    const gate = evaluateGate({ offline: false, health: health(), state: frame(), ladder: ladder(), plan: plan() });
    expect(gate.closed).toBe(false);
    expect(gate.showLadder).toBe(true);
    expect(gate.showPlan).toBe(true);
    expect(gate.reasons).toEqual([]);
  });

  it.each(['RED', 'AMBER', 'UNKNOWN'] as SentinelName[])('closes on sentinel %s', (sentinel) => {
    const gate = evaluateGate({
      offline: false,
      health: health(sentinel),
      state: frame({ sentinel }),
      ladder: ladder({ sentinel, status: 'abstain', reason: 'sentinel-not-green', rungs: [], expiration: null }),
      plan: plan({ sentinel, status: 'refused', reason: 'sentinel-not-green', plan: null }),
    });
    expect(gate.closed).toBe(true);
    expect(gate.showLadder).toBe(false);
    expect(gate.showPlan).toBe(false);
    expect(gate.reasons).toContain('sentinel-not-green');
  });

  it('keeps the exact abstain and refused reasons', () => {
    const reasons = [
      'stale-feed',
      'feed-unavailable',
      'calendar-unavailable',
      'not-zero-dte',
      'session-closed',
      'quant-rejected',
      'clock-skew',
    ] as const;
    for (const reason of reasons) {
      const gate = evaluateGate({
        offline: false,
        health: health(),
        state: frame(),
        ladder: ladder({ status: 'abstain', reason, rungs: [], expiration: null }),
        plan: plan({ status: 'refused', reason, plan: null }),
      });
      expect(gate.reasons).toEqual([reason]);
      expect(gate.showLadder).toBe(false);
      expect(gate.showPlan).toBe(false);
    }
  });

  it('closes on out-of-distribution novelty and a null state', () => {
    const novel = evaluateGate({
      offline: false,
      health: health(),
      state: frame({ ood_novelty: true }),
      ladder: ladder(),
      plan: plan(),
    });
    expect(novel.closed).toBe(true);
    expect(novel.reasons).toContain('ood_novelty');
    expect(novel.showLadder).toBe(false);
    const missing = evaluateGate({ offline: false, health: health(), state: null, ladder: ladder(), plan: plan() });
    expect(missing.closed).toBe(true);
    expect(missing.reasons).toContain('state-null');
    expect(missing.showPlan).toBe(false);
  });
});

describe('live session', () => {
  it('paints green payloads and applies a stream frame', async () => {
    const transport = new FakeTransport();
    const { session } = sessionFor(transport);
    session.start();
    await settle();
    const snap = session.getSnapshot();
    expect(snap.pill).toBe('Live Bridge');
    expect(snap.state?.spx_price).toBe('6012.25');
    expect(snap.ladder?.rungs[0]?.greeks.delta).toBe('0.42');
    expect(snap.plan?.plan?.size_state).toBe('not-sized');
    expect(snap.gate.showPlan).toBe(true);
    transport.sockets[0]?.handlers.onMessage(frame({ spx_price: '6100.50', frame_id: 'spx-frame:' + 'b'.repeat(64) }));
    expect(session.getSnapshot().state?.spx_price).toBe('6100.50');
    session.stop();
  });

  it('reconnects with backoff and reports the bridge offline', async () => {
    const transport = new FakeTransport();
    const { session, queued } = sessionFor(transport);
    session.start();
    await settle();
    transport.sockets[0]?.close();
    expect(session.getSnapshot().pill).toBe('Reconnecting');
    expect(queued[0]?.ms).toBe(500);
    transport.fail = true;
    queued[0]?.fn();
    await settle();
    expect(session.getSnapshot().pill).toBe('Bridge Offline');
    expect(session.getSnapshot().error).toBe('bridge-unreachable');
    expect(session.getSnapshot().gate.closed).toBe(true);
    expect(session.getSnapshot().gate.showLadder).toBe(false);
    session.stop();
  });

  it('comes back to Live Bridge when the retry reaches the bridge', async () => {
    const transport = new FakeTransport();
    transport.fail = true;
    const { session, queued } = sessionFor(transport);
    session.start();
    await settle();
    expect(session.getSnapshot().pill).toBe('Bridge Offline');
    transport.fail = false;
    queued[0]?.fn();
    await settle();
    expect(session.getSnapshot().pill).toBe('Live Bridge');
    expect(session.getSnapshot().gate.showPlan).toBe(true);
    expect(session.getSnapshot().ladder?.rungs[0]?.implied_volatility.source).toBe('ceres-quant');
    session.stop();
  });
});

describe('browser quant stays off', () => {
  it('refuses option pricing, IV, and greeks outside demo preview', () => {
    const spec = SYMBOLS[0];
    if (!spec) throw new Error('missing symbol');
    const bars = [{ time: 1, open: 100, high: 101, low: 99, close: 100, volume: 1 }];
    expect(() => analyze(bars, spec, 16)).toThrow(/disabled in Live Bridge mode/);
    expect(() => quoteContract(spec, 100, 100, 'C')).toThrow(/disabled in Live Bridge mode/);
    expect(() => rankContracts(spec, 100, 'C')).toThrow(/disabled in Live Bridge mode/);
  });

  it('copies the bridge premium string without arithmetic', () => {
    const body = plan().plan;
    if (!body) throw new Error('missing plan');
    const line = copyTicket(body);
    expect(line).toBe('SPXW 2026-12-17 6010C | Premium 3.40 | Stop 6001.00 / Target 6020.00 / 6028.00 | not-sized');
    expect(line).toContain('3.40');
  });

  it('does not statically import demo quant from the live entry', () => {
    const files = [...walk('src/main.tsx'), ...walk('src/App.tsx')];
    const joined = files.join('\n');
    expect(joined).not.toContain('analytics/structure');
    expect(joined).not.toContain('analytics/contracts');
    expect(joined).not.toContain('state/cockpit');
    expect(joined).not.toContain('data/market');
  });
});

describe('bridge client and overlays', () => {
  it('rejects a payload that is not a state frame', async () => {
    const client = new BridgeClient({
      async get() {
        return { ok: true, body: { schema_version: '0.0.0' } };
      },
      openSocket() {
        return { close() {} };
      },
    });
    await expect(client.state()).rejects.toThrow(/invalid-payload/);
  });

  it('hides a level family when its toggle is off', () => {
    const shown = selectedLevels(frame(), { ...OVERLAYS_ON, orb: false, noise: false });
    expect(shown.some((line) => line.key.startsWith('orb') || line.key.startsWith('noise'))).toBe(false);
    expect(shown.some((line) => line.key.startsWith('swing'))).toBe(true);
    expect(selectedLevels(null, OVERLAYS_ON)).toEqual([]);
  });

  it('parses draw commands and nanosecond clocks', () => {
    expect(parseChartCommand('{"command":"draw_level","price":"6010.5","label":"agent"}')).toEqual({
      command: 'draw_level',
      price: '6010.5',
      label: 'agent',
    });
    expect(parseChartCommand('{"command":"clear_drawings"}')).toEqual({ command: 'clear_drawings' });
    expect(nsToMs('1760000000000000000')).toBe(1760000000000);
    expect(parseBridgeJson('{"as_of_utc":1760000000000000000,"price":"6012.25"}')).toEqual({
      as_of_utc: '1760000000000000000',
      price: '6012.25',
    });
  });
});
