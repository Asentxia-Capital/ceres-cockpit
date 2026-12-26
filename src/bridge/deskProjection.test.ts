import { describe, expect, it } from 'vitest';
import { validDeskProjection } from './v2';

const asOf = '1805122800000000000';
const range = { minutes: 60, high: '5010', low: '5000', width_pct: '0.2', meets_min_width: true,
  high_state: 'retest-held', low_state: 'untested' };
const desk = {
  schema_version: '1.0.0', session_date: '2027-03-15', bar_end_utc: asOf,
  or30: null, or60: range, prior_day: { session_date: '2027-03-12', open: '5000', high: '5003', low: '4999', close: '5001' },
  daily_sma5: '4995.5', rsi14: '50',
};

describe('committed desk projection transport boundary', () => {
  it('accepts the additive fields and older snapshots without them', () => {
    expect(validDeskProjection({ levels: { desk } }, asOf)).toBe(true);
    expect(validDeskProjection({ levels: {} }, asOf)).toBe(true);
  });

  it.each([
    { ...desk, bar_end_utc: null },
    { ...desk, bar_end_utc: '1805122800000000001' },
    { ...desk, or60: { ...range, minutes: 30 } },
    { ...desk, or60: { ...range, high: '4999' } },
    { ...desk, or60: { ...range, high_state: 'forming' } },
    { ...desk, rsi14: '100.0001' },
    { ...desk, prior_day: { ...desk.prior_day, session_date: desk.session_date } },
  ])('rejects malformed or future committed structure', payload => {
    expect(validDeskProjection({ levels: { desk: payload } }, asOf)).toBe(false);
  });
});
