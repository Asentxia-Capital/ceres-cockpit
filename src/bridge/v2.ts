/** Exact-string CERES v2 coherent read protocol types, parser, receiver, and UI projection. */
import {
  isSentinel,
  type AdvisoryPlan,
  type HealthResponse,
  type SentinelName,
  type SpxStateFrame,
  type SpxwLadderResponse,
  type SpxwLadderRung,
  type SpxwPlanResponse,
  type WatchdogAlert,
} from './types';

export type ExactNanosecondStr = string;
export type ExactRevisionStr = string;
export type SectionStatusV2 = 'ok' | 'refused' | 'abstain' | 'unavailable';
export type SectionNameV2 = 'health' | 'spx_state' | 'spxw_ladder' | 'spxw_plan';
export type EnvelopeKindV2 = 'snapshot' | 'invalidation' | 'resnapshot_required' | 'expired';

export const STORAGE_FAILURE_REASONS: ReadonlySet<string> = new Set([
  'provenance-unverified',
  'evidence-superseded',
  'evidence-not-admissible',
]);

const EXACT_DIGITS_RE = /^[0-9]+$/;

export interface ViewAuthStateV2 {
  schema_version: '2.0.0';
  status: 'authorized' | 'unauthorized' | 'not-applicable';
  reason?: string | null;
}

export interface ViewProvenanceStateV2 {
  schema_version: '2.0.0';
  status: 'committed-storage' | 'unverified' | 'not-applicable';
  reason?: string | null;
  record_count?: number;
  records_sha256?: string | null;
}

export interface EvidenceSummaryV2 {
  schema_version: '2.0.0';
  evidence_cutoff_utc?: ExactNanosecondStr | null;
  record_count?: number;
  records_sha256?: string | null;
  sources: string[];
}

export interface HealthV2 {
  schema_version: '2.0.0';
  live: true;
  sentinel: SentinelName;
  watchdog: WatchdogAlert;
}

interface SectionBaseV2 {
  schema_version: '2.0.0';
  status: SectionStatusV2;
  reason?: string | null;
  generation?: ExactRevisionStr | null;
  as_of_utc: ExactNanosecondStr;
  expires_at_utc?: ExactNanosecondStr | null;
  authorization: ViewAuthStateV2;
  provenance: ViewProvenanceStateV2;
}

export interface SpxStateSectionV2 extends SectionBaseV2 {
  payload?: SpxStateFrame | null;
}

export interface SpxwLadderPayloadV2 {
  schema_version: '2.0.0';
  expiration: string;
  rungs: SpxwLadderRung[];
}

export interface SpxwLadderSectionV2 extends SectionBaseV2 {
  payload?: SpxwLadderPayloadV2 | null;
}

export interface SpxwPlanSectionV2 extends SectionBaseV2 {
  payload?: AdvisoryPlan | null;
}

export interface ViewSnapshotV2 {
  schema_version: '2.0.0';
  epoch: string;
  revision: ExactRevisionStr;
  market_generation: ExactRevisionStr;
  as_of_utc: ExactNanosecondStr;
  expires_at_utc?: ExactNanosecondStr | null;
  health: HealthV2;
  spx_state: SpxStateSectionV2;
  spxw_ladder: SpxwLadderSectionV2;
  spxw_plan: SpxwPlanSectionV2;
  evidence: EvidenceSummaryV2;
}

export interface ViewDeltaV2 {
  schema_version: '2.0.0';
  epoch: string;
  base_revision: ExactRevisionStr;
  revision: ExactRevisionStr;
  as_of_utc: ExactNanosecondStr;
  changed_sections: SectionNameV2[];
  health?: HealthV2 | null;
  invalidate_all: boolean;
  reason?: string | null;
}

export interface OhlcvBarV2 {
  schema_version: '2.0.0';
  bar_id: string;
  start_time_utc: ExactNanosecondStr;
  end_time_utc: ExactNanosecondStr;
  available_time_utc: ExactNanosecondStr;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  source: string;
}

export interface SpxBarsResponseV2 {
  schema_version: '2.0.0';
  epoch: string;
  revision: ExactRevisionStr;
  market_generation: ExactRevisionStr;
  as_of_utc: ExactNanosecondStr;
  status: SectionStatusV2;
  reason?: string | null;
  bar_duration_ns?: ExactNanosecondStr | null;
  authorization: ViewAuthStateV2;
  provenance: ViewProvenanceStateV2;
  sources: string[];
  bars: OhlcvBarV2[];
}

export interface ViewEnvelopeV2 {
  schema_version: '2.0.0';
  kind: EnvelopeKindV2;
  epoch: string;
  revision: ExactRevisionStr;
  base_revision?: ExactRevisionStr | null;
  as_of_utc: ExactNanosecondStr;
  expires_at_utc?: ExactNanosecondStr | null;
  reason?: string | null;
  snapshot?: ViewSnapshotV2 | null;
  delta?: ViewDeltaV2 | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function isExactDigits(value: unknown): value is string {
  return typeof value === 'string' && EXACT_DIGITS_RE.test(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalExactDigits(value: unknown): boolean {
  return value == null || isExactDigits(value);
}

function isHealthV2(value: unknown): value is HealthV2 {
  const row = asRecord(value);
  if (!row || row.schema_version !== '2.0.0' || row.live !== true || !isSentinel(row.sentinel)) return false;
  const watchdog = asRecord(row.watchdog);
  if (!watchdog || typeof watchdog.state !== 'string' || typeof watchdog.detail !== 'string') return false;
  return isExactDigits(watchdog.as_of_ts);
}

function isSectionStatus(value: unknown): value is SectionStatusV2 {
  return value === 'ok' || value === 'refused' || value === 'abstain' || value === 'unavailable';
}

function isSectionBase(value: unknown): value is Record<string, unknown> {
  const row = asRecord(value);
  if (!row || row.schema_version !== '2.0.0' || !isSectionStatus(row.status)) return false;
  if (!isExactDigits(row.as_of_utc) || !isOptionalExactDigits(row.expires_at_utc)) return false;
  if (!isOptionalExactDigits(row.generation)) return false;
  if (!asRecord(row.authorization) || !asRecord(row.provenance)) return false;
  return true;
}

function isExactDecimalString(value: unknown): value is string {
  return typeof value === 'string' && /^-?[0-9]+(\.[0-9]+)?$/.test(value);
}

function compareNonnegativeDecimals(left: string, right: string): number {
  const [leftWhole = '0', leftFraction = ''] = left.split('.');
  const [rightWhole = '0', rightFraction = ''] = right.split('.');
  const a = leftWhole.replace(/^0+/, '') || '0';
  const b = rightWhole.replace(/^0+/, '') || '0';
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  const width = Math.max(leftFraction.length, rightFraction.length);
  const af = leftFraction.padEnd(width, '0');
  const bf = rightFraction.padEnd(width, '0');
  return af === bf ? 0 : af < bf ? -1 : 1;
}

const levelStates = new Set(['untested', 'testing', 'broken', 'retest-held', 'invalidated']);
const dateShape = /^\d{4}-\d{2}-\d{2}$/;

function boundedDecimal(input: unknown): input is string {
  return isExactDecimalString(input) && input.length <= 64 && !input.startsWith('-') && Number.isFinite(Number(input));
}

function validOpeningRange(input: unknown, minutes: number) {
  if (input === null) return true;
  const row = asRecord(input);
  return Boolean(row && row.minutes === minutes && boundedDecimal(row.high) && boundedDecimal(row.low)
    && Number(row.low) > 0 && compareNonnegativeDecimals(row.high, row.low) >= 0
    && boundedDecimal(row.width_pct) && typeof row.meets_min_width === 'boolean'
    && [row.high_state, row.low_state].every(state => state === null || typeof state === 'string' && levelStates.has(state)));
}

export function validDeskProjection(payload: unknown, cutoff: string) {
  const frame = asRecord(payload);
  const volatility = frame?.desk_volatility;
  if (volatility != null) {
    const row = asRecord(volatility);
    if (!row || row.schema_version !== '1.0.0' || !isExactDigits(cutoff) || cutoff.length > 19
      || !isExactDigits(row.evidence_cutoff_utc) || row.evidence_cutoff_utc.length > 19
      || BigInt(row.evidence_cutoff_utc) > BigInt(cutoff)
      || typeof row.records_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.records_sha256)
      || !Array.isArray(row.sources) || row.sources.length < 1 || row.sources.length > 3 || !row.sources.every(isNonBlankString)
      || !validDeskValue(row.vix1d_vix, true)
      || !validDeskValue(row.vix9d_vix, true) || (row.vix1d_vix === null && row.vix9d_vix === null)) return false;
  }
  const levels = asRecord(frame?.levels);
  if (levels?.desk == null) return true;
  if (!isExactDigits(cutoff) || cutoff.length > 19) return false;
  const d = asRecord(levels.desk);
  if (!d || d.schema_version !== '1.0.0' || typeof d.session_date !== 'string' || !dateShape.test(d.session_date)) return false;
  if (d.bar_end_utc !== null && (!isExactDigits(d.bar_end_utc) || d.bar_end_utc.length > 19 || BigInt(d.bar_end_utc) > BigInt(cutoff))) return false;
  if (!validOpeningRange(d.or30, 30) || !validOpeningRange(d.or60, 60)) return false;
  if (d.bar_end_utc === null && (d.or30 !== null || d.or60 !== null || d.rsi14 !== null)) return false;
  if (d.daily_sma5 !== null && (!boundedDecimal(d.daily_sma5) || Number(d.daily_sma5) <= 0)) return false;
  if (d.rsi14 !== null && (!boundedDecimal(d.rsi14) || compareNonnegativeDecimals(d.rsi14, '100') > 0)) return false;
  if (d.opening_gap != null && (d.bar_end_utc === null || !validDeskValue(d.opening_gap, false))) return false;
  if (d.prior_day === null) return true;
  const p = asRecord(d.prior_day);
  if (!p || typeof p.session_date !== 'string' || !dateShape.test(p.session_date) || p.session_date >= d.session_date) return false;
  const { open, high, low, close } = p;
  return boundedDecimal(open) && boundedDecimal(high) && boundedDecimal(low) && boundedDecimal(close)
    && Number(low) > 0 && compareNonnegativeDecimals(low, open) <= 0 && compareNonnegativeDecimals(low, close) <= 0
    && compareNonnegativeDecimals(high, open) >= 0 && compareNonnegativeDecimals(high, close) >= 0;
}

function validDeskValue(input: unknown, positive: boolean) {
  if (input === null) return true;
  const row = asRecord(input);
  return Boolean(row && row.schema_version === '1.0.0'
    && isExactDecimalString(row.value) && row.value.length <= 64 && Number.isFinite(Number(row.value))
    && (positive ? Number(row.value) > 0 : Number(row.value) > -100)
    && isExactDigits(row.fresh_until_utc) && row.fresh_until_utc.length <= 19
    && BigInt(row.fresh_until_utc) <= 9223372036854775807n);
}

function isOhlcvBarV2(value: unknown): value is OhlcvBarV2 {
  const row = asRecord(value);
  if (!row || row.schema_version !== '2.0.0') return false;
  if (!isNonBlankString(row.bar_id) || !isNonBlankString(row.source)) return false;
  if (
    !isExactDigits(row.start_time_utc) ||
    !isExactDigits(row.end_time_utc) ||
    !isExactDigits(row.available_time_utc)
  ) {
    return false;
  }
  const values = [row.open, row.high, row.low, row.close, row.volume];
  if (!values.every(isExactDecimalString)) return false;
  const [open, high, low, close, volume] = values as string[];
  if (!open || !high || !low || !close || !volume ||
      values.some(value => value.length > 64 || value.startsWith('-') || !Number.isFinite(Number(value)))) return false;
  return compareNonnegativeDecimals(low, open) <= 0 &&
    compareNonnegativeDecimals(low, close) <= 0 &&
    compareNonnegativeDecimals(high, open) >= 0 &&
    compareNonnegativeDecimals(high, close) >= 0 &&
    compareNonnegativeDecimals(low, high) <= 0;

}

export function parseSpxBarsResponse(body: unknown): SpxBarsResponseV2 | null {
  const row = asRecord(body);
  if (!row || row.schema_version !== '2.0.0') return null;
  if (
    !isNonBlankString(row.epoch) ||
    !isExactDigits(row.revision) ||
    !isExactDigits(row.market_generation) ||
    !isExactDigits(row.as_of_utc)
  ) {
    return null;
  }
  if (!isSectionStatus(row.status) || !isOptionalExactDigits(row.bar_duration_ns)) return null;
  const auth = asRecord(row.authorization);
  const prov = asRecord(row.provenance);
  if (!auth || !prov || !Array.isArray(row.sources) || !Array.isArray(row.bars)) return null;
  if (!row.bars.every((bar) => isOhlcvBarV2(bar))) return null;
  if (row.status === 'ok') {
    if (row.reason != null || row.bars.length === 0) return null;
    if (auth.status !== 'authorized' || prov.status !== 'committed-storage') return null;
    // The current desk supports only completed five-minute bars. Keep exact
    // nanoseconds for ordering and reject malformed or future evidence.
    if (row.bar_duration_ns !== '300000000000' || row.as_of_utc.length > 19) return null;
    const maxNs = 9223372036854775807n;
    const asOf = BigInt(row.as_of_utc);
    if (asOf > maxNs) return null;
    if (row.sources.length === 0 || !row.sources.every(isNonBlankString)) return null;
    const sources = new Set(row.sources as string[]);
    if (sources.size !== row.sources.length) return null;
    const ids = new Set<string>();
    let previousEnd: bigint | null = null;
    for (const bar of row.bars as OhlcvBarV2[]) {
      if (!sources.has(bar.source) || ids.has(bar.bar_id)) return null;
      ids.add(bar.bar_id);
      if ([bar.start_time_utc, bar.end_time_utc, bar.available_time_utc].some(value => value.length > 19)) return null;
      const start = BigInt(bar.start_time_utc);
      const end = BigInt(bar.end_time_utc);
      const available = BigInt(bar.available_time_utc);
      if (start > maxNs || end > maxNs || available > maxNs || end - start !== 300000000000n ||
          (previousEnd != null && start < previousEnd) || available < end || available > asOf) return null;
      previousEnd = end;
    }
  } else {
    if (row.bars.length > 0 || !isNonBlankString(row.reason)) return null;
  }
  return body as SpxBarsResponseV2;
}

export function parseViewEnvelope(body: unknown): ViewEnvelopeV2 | null {
  const row = asRecord(body);
  if (!row || row.schema_version !== '2.0.0') return null;
  if (!isNonBlankString(row.epoch) || !isExactDigits(row.revision) || !isExactDigits(row.as_of_utc)) return null;
  if (!isOptionalExactDigits(row.base_revision) || !isOptionalExactDigits(row.expires_at_utc)) return null;

  const kind = row.kind;
  if (kind === 'snapshot') {
    const snap = asRecord(row.snapshot);
    if (!snap || row.delta != null) return null;
    if (snap.schema_version !== '2.0.0' || snap.epoch !== row.epoch) return null;
    if (!isExactDigits(snap.revision) || snap.revision !== row.revision) return null;
    if (!isExactDigits(snap.market_generation) || !isExactDigits(snap.as_of_utc)) return null;
    if (snap.as_of_utc !== row.as_of_utc || (snap.expires_at_utc ?? null) !== (row.expires_at_utc ?? null)) {
      return null;
    }
    if (!isHealthV2(snap.health)) return null;
    if (!isSectionBase(snap.spx_state) || !isSectionBase(snap.spxw_ladder) || !isSectionBase(snap.spxw_plan)) {
      return null;
    }
    if (!validDeskProjection(snap.spx_state.payload, snap.as_of_utc)) return null;
    const evidence = asRecord(snap.evidence);
    if (!evidence || !Array.isArray(evidence.sources)) return null;
    return body as ViewEnvelopeV2;
  }

  if (kind === 'invalidation') {
    const delta = asRecord(row.delta);
    if (!delta || row.snapshot != null || !isNonBlankString(row.reason)) return null;
    if (delta.schema_version !== '2.0.0' || delta.epoch !== row.epoch) return null;
    if (!isExactDigits(delta.revision) || delta.revision !== row.revision) return null;
    if (!isExactDigits(delta.base_revision) || delta.base_revision !== row.base_revision) return null;
    if (!isExactDigits(delta.as_of_utc) || delta.as_of_utc !== row.as_of_utc) return null;
    if (!Array.isArray(delta.changed_sections) || typeof delta.invalidate_all !== 'boolean') return null;
    if (delta.health != null && !isHealthV2(delta.health)) return null;
    if (delta.reason !== row.reason) return null;
    return body as ViewEnvelopeV2;
  }

  if (kind === 'expired') {
    if (row.snapshot != null || row.delta != null) return null;
    if (!isNonBlankString(row.reason) || !isExactDigits(row.expires_at_utc)) return null;
    return body as ViewEnvelopeV2;
  }

  if (kind === 'resnapshot_required') {
    if (row.snapshot != null || row.delta != null || !isNonBlankString(row.reason)) return null;
    return body as ViewEnvelopeV2;
  }

  return null;
}

function isSyntheticSnapshot(snap: ViewSnapshotV2 | null, state: SpxStateFrame | null): boolean {
  const evidenceSources = snap?.evidence?.sources ?? [];
  return (
    evidenceSources.some((src) => src.toLowerCase().includes('synthetic')) ||
    state?.flow?.synthetic_cvd_only === true ||
    (state?.correlation_id?.toLowerCase().includes('synthetic') ?? false) ||
    (state?.correlation_id?.toLowerCase().includes('demo') ?? false)
  );
}

/** Reference read-only receiver mirroring ceres_bridge.protocol_v2.V2StreamReceiver. */
export class V2StreamReceiver {
  epoch: string | null = null;
  lastRevision = -1n;
  invalidatedRevision: bigint | null = null;
  snapshot: ViewSnapshotV2 | null = null;
  health: HealthV2 | null = null;
  spxState: SpxStateSectionV2 | null = null;
  spxwLadder: SpxwLadderSectionV2 | null = null;
  spxwPlan: SpxwPlanSectionV2 | null = null;
  invalidationReason: string | null = null;
  invalidationReasons: string[] = [];
  expiredReason: string | null = null;
  resnapshotRequiredReason: string | null = null;
  resnapshotMinRevision: bigint | null = null;
  needsResnapshot = false;
  isSynthetic = false;
  chartPurgeSeq = 0;

  private clearMarketView(): void {
    this.snapshot = null;
    this.spxState = null;
    this.spxwLadder = null;
    this.spxwPlan = null;
    this.chartPurgeSeq += 1;
  }

  reset(): void {
    this.epoch = null;
    this.lastRevision = -1n;
    this.invalidatedRevision = null;
    this.clearMarketView();
    this.health = null;
    this.invalidationReason = null;
    this.invalidationReasons = [];
    this.expiredReason = null;
    this.resnapshotRequiredReason = null;
    this.resnapshotMinRevision = null;
    this.needsResnapshot = false;
    this.isSynthetic = false;
  }

  private resetEpoch(epoch: string): void {
    this.epoch = epoch;
    this.lastRevision = -1n;
    this.invalidatedRevision = null;
    this.clearMarketView();
    this.health = null;
    this.invalidationReason = null;
    this.invalidationReasons = [];
    this.expiredReason = null;
    this.resnapshotRequiredReason = null;
    this.resnapshotMinRevision = null;
    this.needsResnapshot = false;
    this.isSynthetic = false;
  }

  apply(envelope: ViewEnvelopeV2): boolean {
    const rev = BigInt(envelope.revision);
    if (envelope.kind === 'snapshot') {
      if (!envelope.snapshot) return false;
      if (envelope.epoch !== this.epoch) {
        this.resetEpoch(envelope.epoch);
      } else {
        if (this.invalidatedRevision !== null && rev <= this.invalidatedRevision) {
          return false;
        }
        if (this.resnapshotMinRevision !== null && rev < this.resnapshotMinRevision) {
          return false;
        }
        if (!this.needsResnapshot && rev <= this.lastRevision) {
          return false;
        }
        if (this.needsResnapshot && rev < this.lastRevision) {
          return false;
        }
      }
      const snap = envelope.snapshot;
      this.snapshot = snap;
      this.health = snap.health;
      this.spxState = snap.spx_state;
      this.spxwLadder = snap.spxw_ladder;
      this.spxwPlan = snap.spxw_plan;
      this.lastRevision = rev;
      this.invalidatedRevision = null;
      this.invalidationReason = null;
      this.invalidationReasons = [];
      this.expiredReason = null;
      this.resnapshotRequiredReason = null;
      this.resnapshotMinRevision = null;
      this.needsResnapshot = false;
      const snapState =
        snap.spx_state.status === 'ok' && snap.spx_state.payload ? snap.spx_state.payload : null;
      const nextSynthetic = isSyntheticSnapshot(snap, snapState);
      if (
        this.isSynthetic !== nextSynthetic ||
        snap.health.sentinel !== 'GREEN' ||
        snapState == null ||
        snapState.ood_novelty === true
      ) {
        this.chartPurgeSeq += 1;
      }
      if (nextSynthetic) {
        this.isSynthetic = true;
      }
      return true;
    }

    if (envelope.kind === 'invalidation') {
      if (!envelope.delta || !envelope.reason) return false;
      if (this.epoch !== null && envelope.epoch !== this.epoch) {
        this.resetEpoch(envelope.epoch);
      } else if (this.epoch === null) {
        this.resetEpoch(envelope.epoch);
      } else if (rev < this.lastRevision) {
        return false;
      }
      const delta = envelope.delta;
      this.snapshot = null;
      if (delta.invalidate_all) {
        this.clearMarketView();
      } else {
        if (delta.changed_sections.includes('spx_state')) this.spxState = null;
        if (delta.changed_sections.includes('spxw_ladder')) this.spxwLadder = null;
        if (delta.changed_sections.includes('spxw_plan')) this.spxwPlan = null;
      }
      if (delta.health != null) {
        this.health = delta.health;
      }
      const reason = envelope.reason;
      if (rev > this.lastRevision || this.invalidationReason === null) {
        this.invalidationReason = reason;
        this.invalidationReasons = [reason];
        this.expiredReason = null;
      } else {
        if (!this.invalidationReasons.includes(reason)) {
          this.invalidationReasons = [...this.invalidationReasons, reason];
        }
        if (!(STORAGE_FAILURE_REASONS.has(this.invalidationReason) && !STORAGE_FAILURE_REASONS.has(reason))) {
          this.invalidationReason = reason;
        }
      }
      this.lastRevision = rev;
      this.invalidatedRevision =
        this.invalidatedRevision === null ? rev : rev > this.invalidatedRevision ? rev : this.invalidatedRevision;
      return true;
    }

    if (envelope.kind === 'expired') {
      if (this.epoch !== null && envelope.epoch !== this.epoch) {
        this.resetEpoch(envelope.epoch);
      } else if (this.epoch === null) {
        this.resetEpoch(envelope.epoch);
      } else if (rev < this.lastRevision) {
        return false;
      }
      this.clearMarketView();
      this.lastRevision = rev;
      this.invalidatedRevision =
        this.invalidatedRevision === null ? rev : rev > this.invalidatedRevision ? rev : this.invalidatedRevision;
      this.expiredReason = envelope.reason ?? null;
      return true;
    }

    // resnapshot_required
    if (envelope.epoch !== this.epoch) {
      this.resetEpoch(envelope.epoch);
      this.needsResnapshot = true;
      this.resnapshotMinRevision = rev;
      this.resnapshotRequiredReason = envelope.reason ?? null;
      return true;
    }
    if (rev < this.lastRevision) {
      return false;
    }
    if (this.resnapshotMinRevision !== null && rev < this.resnapshotMinRevision) {
      return false;
    }
    this.clearMarketView();
    this.needsResnapshot = true;
    this.resnapshotMinRevision =
      this.resnapshotMinRevision === null ? rev : rev > this.resnapshotMinRevision ? rev : this.resnapshotMinRevision;
    this.resnapshotRequiredReason = envelope.reason ?? null;
    return true;
  }
}

export interface ProjectedV2View {
  health: HealthResponse | null;
  state: SpxStateFrame | null;
  ladder: SpxwLadderResponse | null;
  plan: SpxwPlanResponse | null;
  epoch: string | null;
  revision: string | null;
  marketGeneration: string | null;
  asOfUtc: string | null;
  expiresAtUtc: string | null;
  invalidationReason: string | null;
  invalidationReasons: string[];
  expiredReason: string | null;
  resnapshotReason: string | null;
  resnapshotMinRevision: string | null;
  isSynthetic: boolean;
  evidenceSources: string[];
  chartPurgeSeq: number;
}

export function projectV2ReceiverState(rx: V2StreamReceiver): ProjectedV2View {
  const sentinel: SentinelName = rx.health?.sentinel ?? 'UNKNOWN';
  const health: HealthResponse | null = rx.health
    ? {
        schema_version: '2.0.0',
        live: true,
        sentinel: rx.health.sentinel,
        watchdog: rx.health.watchdog,
      }
    : null;

  const state: SpxStateFrame | null =
    rx.spxState && rx.spxState.status === 'ok' && rx.spxState.payload ? rx.spxState.payload : null;

  const ladder: SpxwLadderResponse | null = rx.spxwLadder && rx.spxwLadder.status !== 'unavailable'
    ? rx.spxwLadder.status === 'ok' && rx.spxwLadder.payload
      ? {
          schema_version: '2.0.0',
          status: 'ok',
          reason: null,
          sentinel,
          expiration: rx.spxwLadder.payload.expiration,
          rungs: rx.spxwLadder.payload.rungs,
        }
      : {
          schema_version: '2.0.0',
          status: 'abstain',
          reason: rx.spxwLadder.reason ?? 'abstain',
          sentinel,
          expiration: null,
          rungs: [],
        }
    : null;

  const plan: SpxwPlanResponse | null = rx.spxwPlan && rx.spxwPlan.status !== 'unavailable'
    ? rx.spxwPlan.status === 'ok' && rx.spxwPlan.payload
      ? {
          schema_version: '2.0.0',
          status: 'ok',
          reason: null,
          sentinel,
          correlation_id: state?.correlation_id ?? '',
          plan: rx.spxwPlan.payload,
        }
      : {
          schema_version: '2.0.0',
          status: 'refused',
          reason: rx.spxwPlan.reason ?? 'refused',
          sentinel,
          correlation_id: state?.correlation_id ?? '',
          plan: null,
        }
    : null;

  const evidenceSources = rx.snapshot?.evidence?.sources ?? [];
  const isSynthetic = rx.isSynthetic || isSyntheticSnapshot(rx.snapshot, state);

  return {
    health,
    state,
    ladder,
    plan,
    epoch: rx.epoch,
    revision: rx.lastRevision >= 0n ? rx.lastRevision.toString() : null,
    marketGeneration: rx.snapshot?.market_generation ?? null,
    asOfUtc: rx.snapshot?.as_of_utc ?? null,
    expiresAtUtc: rx.snapshot?.expires_at_utc ?? null,
    invalidationReason: rx.invalidationReason,
    invalidationReasons: [...rx.invalidationReasons],
    expiredReason: rx.expiredReason,
    resnapshotReason: rx.resnapshotRequiredReason,
    resnapshotMinRevision: rx.resnapshotMinRevision === null ? null : rx.resnapshotMinRevision.toString(),
    isSynthetic,
    evidenceSources: [...evidenceSources],
    chartPurgeSeq: rx.chartPurgeSeq,
  };
}
