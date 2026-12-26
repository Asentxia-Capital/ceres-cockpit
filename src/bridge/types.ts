/** Wire types for ceres_bridge @ ee48737. Decimals arrive as JSON strings. */

export const BRIDGE_SCHEMA = '1.0.0' as const;

export type SentinelName = 'GREEN' | 'AMBER' | 'RED' | 'UNKNOWN';

export type AbstainReason =
  | 'sentinel-not-green'
  | 'stale-feed'
  | 'feed-unavailable'
  | 'calendar-unavailable'
  | 'not-zero-dte'
  | 'session-closed'
  | 'quant-rejected'
  | 'clock-skew'
  | 'purpose-unauthorized'
  | 'provenance-unverified'
  | 'evidence-superseded'
  | 'evidence-not-admissible'
  | 'generation-mismatch'
  | 'view-expired'
  | 'storage-probe-delayed'
  | 'v2-auth-required';

export type PriceOrigin = 'completed-bar' | 'live-alerting-only' | 'unavailable';

export type ConnectionPill = 'Live Bridge' | 'Reconnecting' | 'Auth Required' | 'Bridge Offline';

export interface WatchdogAlert {
  alert_id: string;
  as_of_ts: string | number;
  code_version: string;
  state: 'LIVE' | 'STALE' | 'DEAD' | 'MONITORING_UNAVAILABLE';
  process_state: 'live' | 'stale' | 'dead' | 'unavailable';
  feed_state: 'live' | 'stale' | 'dead' | 'unavailable';
  automated_monitoring_available: boolean;
  owner_must_check_broker_directly: boolean;
  side_effects: 'none';
  read_only: true;
  order_placed: false;
  stop_modified: false;
  exit_claimed: false;
  detail: string;
}

export interface HealthResponse {
  schema_version: '1.0.0' | '2.0.0';
  live: true;
  sentinel: SentinelName;
  watchdog: WatchdogAlert;
}

export interface SwingPivot {
  schema_version?: '1.0.0' | '2.0.0';
  side: 'high' | 'low';
  pivot_index: number;
  confirmed_index: number;
  available_time_utc: string | number;
  value: string;
}

export interface SessionOHLC {
  schema_version?: '1.0.0' | '2.0.0';
  open: string;
  high: string;
  low: string;
  close: string;
  previous_close: string;
}

export type LevelLifecycle = 'untested' | 'testing' | 'broken' | 'retest-held' | 'invalidated';

export interface CommittedOpeningRange {
  minutes: 30 | 60;
  high: string;
  low: string;
  width_pct: string;
  meets_min_width: boolean;
  high_state: LevelLifecycle | null;
  low_state: LevelLifecycle | null;
}

export interface CommittedDeskStructure {
  schema_version: '1.0.0';
  session_date: string;
  bar_end_utc: string | null;
  or30: CommittedOpeningRange | null;
  or60: CommittedOpeningRange | null;
  prior_day: { session_date: string; open: string; high: string; low: string; close: string } | null;
  daily_sma5: string | null;
  rsi14: string | null;
  opening_gap?: DeskFreshValue | null;
}

export interface DeskFreshValue {
  schema_version: '1.0.0';
  value: string;
  fresh_until_utc: string;
}

export interface DeskVolatility {
  schema_version: '1.0.0';
  evidence_cutoff_utc: string;
  records_sha256: string;
  sources: string[];
  vix1d_vix: DeskFreshValue | null;
  vix9d_vix: DeskFreshValue | null;
}

export interface SpxLevels {
  schema_version?: '1.0.0' | '2.0.0';
  swings: SwingPivot[];
  orb_high: string | null;
  orb_low: string | null;
  orb_width: string | null;
  noise_upper: string | null;
  noise_lower: string | null;
  prior_day: SessionOHLC | null;
  desk?: CommittedDeskStructure | null;
}

export interface FeatureValue {
  name: string;
  status: string;
  value: string | number | null;
  reason_codes?: string[];
}

export interface FlowFeatures {
  schema_version?: '1.0.0' | '2.0.0';
  features: FeatureValue[];
  synthetic_cvd_only?: true;
}

export interface NoveltyDecision {
  schema_version?: '1.0.0' | '2.0.0';
  status: string;
  modified_z?: string | null;
  reason_codes?: string[];
  reference_count?: number;
  current_bar_index?: number | null;
  current_excluded?: boolean;
}

export interface MarketState {
  schema_version?: '1.0.0' | '2.0.0';
  as_of_utc: string | number;
  primary_symbol: string;
  session: string;
  sentinel_status: SentinelName;
  tradability: 'active' | 'degraded' | 'abstain';
  abstain_reasons: string[];
  features?: FeatureValue[];
  state_id?: string;
}

export interface SpxStateFrame {
  schema_version: '1.0.0' | '2.0.0';
  frame_id: string;
  as_of_utc: string | number;
  source_time_utc: string | number;
  correlation_id: string;
  spx_price: string | null;
  price_origin: PriceOrigin;
  levels: SpxLevels;
  market_state: MarketState | null;
  desk_volatility?: DeskVolatility | null;
  breakout_state: 0 | 1 | 2 | 3 | null;
  flow: FlowFeatures | null;
  novelty: NoveltyDecision;
  ood_novelty: boolean;
  sentinel: SentinelName;
}

export interface ImpliedVolatilityRecord {
  origin: 'internal';
  source: 'ceres-quant';
  option_right: 'call' | 'put';
  strike: string;
  implied_volatility: string;
  market_price: string;
  [key: string]: unknown;
}

export interface GreeksRecord {
  origin: 'internal';
  source: 'ceres-quant';
  option_right: 'call' | 'put';
  strike: string;
  delta: string;
  gamma: string;
  theta: string;
  vega: string;
  rho?: string;
  price: string;
  volatility_input: string;
  [key: string]: unknown;
}

export interface SpxwLadderRung {
  schema_version?: '1.0.0' | '2.0.0';
  right: 'call' | 'put';
  strike: string;
  expiration: string;
  market_price: string;
  implied_volatility: ImpliedVolatilityRecord;
  greeks: GreeksRecord;
}

export interface SpxwLadderResponse {
  schema_version: '1.0.0' | '2.0.0';
  status: 'ok' | 'abstain';
  reason: AbstainReason | string | null;
  sentinel: SentinelName;
  expiration: string | null;
  rungs: SpxwLadderRung[];
}

export interface OptionContract {
  schema_version?: '1.0.0' | '2.0.0';
  root: string;
  expiry: string;
  strike: string;
}

export interface QuantValues {
  schema_version?: '1.0.0' | '2.0.0';
  source: 'ceres-quant';
  premium: string;
  implied_volatility: string;
  delta: string;
  spot: string;
  strike: string;
  [key: string]: unknown;
}

export interface AdvisoryPlan {
  schema_version?: '1.0.0' | '2.0.0';
  horizon: 'intraday' | 'swing';
  right: 'call' | 'put';
  contract: OptionContract;
  dte: number;
  entry_band_underlying: { low: string; high: string };
  stop_underlying: string;
  target_ladder_underlying: [string, string];
  premium_stop_pct: string;
  quant_values: QuantValues;
  liquidity_note: string;
  size_state: 'not-sized';
  target_session: string;
  actionability: 'suggestion-owner-manual';
  manual_execution_note: string;
}

export interface SpxwPlanResponse {
  schema_version: '1.0.0' | '2.0.0';
  status: 'ok' | 'refused';
  reason: string | null;
  sentinel: SentinelName;
  correlation_id: string;
  plan: AdvisoryPlan | null;
}

export interface GateDecision {
  closed: boolean;
  reasons: string[];
  showLadder: boolean;
  showPlan: boolean;
}

export const SENTINELS: readonly SentinelName[] = ['GREEN', 'AMBER', 'RED', 'UNKNOWN'];

export function isSentinel(value: unknown): value is SentinelName {
  return typeof value === 'string' && (SENTINELS as readonly string[]).includes(value);
}
