import type {
  AdvisoryPlan,
  HealthResponse,
  SentinelName,
  SpxStateFrame,
  SpxwLadderResponse,
  SpxwLadderRung,
  SpxwPlanResponse,
} from './types';

export function health(sentinel: SentinelName = 'GREEN'): HealthResponse {
  return {
    schema_version: '1.0.0',
    live: true,
    sentinel,
    watchdog: {
      alert_id: 'watchdog:1',
      as_of_ts: '1760000000000000000',
      code_version: 'ceres-guardian:1',
      state: sentinel === 'GREEN' ? 'LIVE' : 'STALE',
      process_state: 'live',
      feed_state: sentinel === 'GREEN' ? 'live' : 'stale',
      automated_monitoring_available: true,
      owner_must_check_broker_directly: true,
      side_effects: 'none',
      read_only: true,
      order_placed: false,
      stop_modified: false,
      exit_claimed: false,
      detail: sentinel === 'GREEN' ? 'watchdog live' : 'watchdog not live',
    },
  };
}

export function frame(patch: Partial<SpxStateFrame> = {}): SpxStateFrame {
  return {
    schema_version: '1.0.0',
    frame_id: 'spx-frame:' + 'a'.repeat(64),
    as_of_utc: '1760000000000000000',
    source_time_utc: '1760000000000000000',
    correlation_id: 'corr-1',
    spx_price: '6012.25',
    price_origin: 'completed-bar',
    levels: {
      swings: [
        { side: 'high', pivot_index: 4, confirmed_index: 6, available_time_utc: '1760000000000000000', value: '6020.00' },
        { side: 'low', pivot_index: 2, confirmed_index: 4, available_time_utc: '1760000000000000000', value: '6004.50' },
      ],
      orb_high: '6018.00',
      orb_low: '6008.00',
      orb_width: '10.00',
      noise_upper: '6022.00',
      noise_lower: '6001.00',
      prior_day: { open: '5990.00', high: '6030.00', low: '5984.00', close: '6011.00', previous_close: '5988.00' },
    },
    market_state: {
      as_of_utc: '1760000000000000000',
      primary_symbol: 'SPX',
      session: 'rth',
      sentinel_status: 'GREEN',
      tradability: 'active',
      abstain_reasons: [],
    },
    breakout_state: 1,
    flow: {
      features: [{ name: 'flow.cvd', status: 'OK', value: '1250' }],
    },
    novelty: { status: 'OK', reason_codes: [] },
    ood_novelty: false,
    sentinel: 'GREEN',
    ...patch,
  };
}

function rung(right: 'call' | 'put', strike: string): SpxwLadderRung {
  return {
    right,
    strike,
    expiration: '2026-12-17',
    market_price: '3.40',
    implied_volatility: {
      origin: 'internal',
      source: 'ceres-quant',
      option_right: right,
      strike,
      implied_volatility: '0.184',
      market_price: '3.40',
    },
    greeks: {
      origin: 'internal',
      source: 'ceres-quant',
      option_right: right,
      strike,
      delta: right === 'call' ? '0.42' : '-0.42',
      gamma: '0.011',
      theta: '-0.21',
      vega: '0.08',
      price: '3.40',
      volatility_input: '0.184',
    },
  };
}

export function ladder(patch: Partial<SpxwLadderResponse> = {}): SpxwLadderResponse {
  return {
    schema_version: '1.0.0',
    status: 'ok',
    reason: null,
    sentinel: 'GREEN',
    expiration: '2026-12-17',
    rungs: [rung('call', '6010'), rung('put', '6010')],
    ...patch,
  };
}

export function plan(patch: Partial<SpxwPlanResponse> = {}): SpxwPlanResponse {
  const body: AdvisoryPlan = {
    horizon: 'intraday',
    right: 'call',
    contract: { root: 'SPXW', expiry: '2026-12-17', strike: '6010' },
    dte: 0,
    entry_band_underlying: { low: '6008.00', high: '6012.00' },
    stop_underlying: '6001.00',
    target_ladder_underlying: ['6020.00', '6028.00'],
    premium_stop_pct: '0.35',
    quant_values: {
      source: 'ceres-quant',
      premium: '3.40',
      implied_volatility: '0.184',
      delta: '0.42',
      spot: '6012.25',
      strike: '6010',
    },
    liquidity_note: 'two-sided market copied from the bridge',
    size_state: 'not-sized',
    target_session: '2026-12-17',
    actionability: 'suggestion-owner-manual',
    manual_execution_note: 'Owner enters the ticket by hand.',
  };
  return {
    schema_version: '1.0.0',
    status: 'ok',
    reason: null,
    sentinel: 'GREEN',
    correlation_id: 'plan-1',
    plan: body,
    ...patch,
  };
}
