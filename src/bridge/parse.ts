import {
  isSentinel,
  type HealthResponse,
  type SpxStateFrame,
  type SpxwLadderResponse,
  type SpxwPlanResponse,
} from './types';

/** Keep nanosecond integers exact. JSON.parse would round anything past 2^53. */
export function parseBridgeJson(text: string): unknown {
  const safe = text.replace(/([:[\],]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"');
  return JSON.parse(safe) as unknown;
}

function record(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export function parseHealth(body: unknown): HealthResponse | null {
  const row = record(body);
  if (!row || row.schema_version !== '1.0.0' || row.live !== true || !isSentinel(row.sentinel)) return null;
  const watchdog = record(row.watchdog);
  if (!watchdog || typeof watchdog.detail !== 'string' || typeof watchdog.state !== 'string') return null;
  return body as HealthResponse;
}

export function parseState(body: unknown): SpxStateFrame | null {
  if (body == null) return null;
  const row = record(body);
  if (!row || row.schema_version !== '1.0.0' || typeof row.frame_id !== 'string') return null;
  if (!isSentinel(row.sentinel) || typeof row.ood_novelty !== 'boolean') return null;
  if (!record(row.levels) || typeof row.price_origin !== 'string') return null;
  return body as SpxStateFrame;
}

export function parseLadder(body: unknown): SpxwLadderResponse | null {
  const row = record(body);
  if (!row || row.schema_version !== '1.0.0' || !isSentinel(row.sentinel)) return null;
  if (row.status !== 'ok' && row.status !== 'abstain') return null;
  if (!Array.isArray(row.rungs)) return null;
  return body as SpxwLadderResponse;
}

export function parsePlan(body: unknown): SpxwPlanResponse | null {
  const row = record(body);
  if (!row || row.schema_version !== '1.0.0' || !isSentinel(row.sentinel)) return null;
  if (row.status !== 'ok' && row.status !== 'refused') return null;
  if (typeof row.correlation_id !== 'string') return null;
  return body as SpxwPlanResponse;
}
