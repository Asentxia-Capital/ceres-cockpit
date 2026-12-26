import { describe, expect, it } from 'vitest';
import { sessionClock, timeUntil } from './sessionClock';

describe('reviewed Eastern session calendar', () => {
  it.each([
    ['2027-03-12T14:29:59Z', '2027-03-12T14:30:00Z'],
    ['2027-03-15T13:29:59Z', '2027-03-15T13:30:00Z'],
    ['2027-11-05T13:29:59Z', '2027-11-05T13:30:00Z'],
    ['2027-11-08T14:29:59Z', '2027-11-08T14:30:00Z'],
  ])('uses DST-aware boundaries for %s', (before, open) => {
    const state = sessionClock(Date.parse(before));
    expect(state).toMatchObject({ phase: 'Market Closed', next: { label: 'Cash open', at: Date.parse(open) } });
    expect(sessionClock(Date.parse(open)).phase).toBe('Cash RTH');
  });

  it.each(['2026-12-24', '2027-11-26'])('uses the SPXW expiration cutoff on the %s half-day', day => {
    const cutoff = Date.parse(`${day}T18:00:00Z`);
    expect(sessionClock(cutoff - 1)).toMatchObject({
      phase: 'Cash RTH · Half-day',
      today: { early: true, cashClose: cutoff, spxwCutoff: cutoff },
      next: { label: 'Cash close', at: cutoff },
    });
    expect(sessionClock(cutoff).phase).toBe('Market Closed');
  });

  it('skips the holiday and weekend and never extrapolates an unpublished calendar', () => {
    expect(sessionClock(Date.parse('2026-12-25T16:00:00Z'))).toMatchObject({
      phase: 'Market Closed', today: { closed: true }, next: { at: Date.parse('2026-12-28T14:30:00Z') },
    });
    expect(sessionClock(Date.parse('2027-12-24T16:00:00Z')).today).toEqual({ closed: true });
    expect(sessionClock(Date.parse('2028-01-04T16:00:00Z'))).toEqual({
      phase: 'Calendar unavailable', next: null, today: null,
    });
    expect(timeUntil(100, 60_101)).toBe('2m');
  });
});
