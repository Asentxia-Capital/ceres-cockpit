import { describe, expect, it } from 'vitest';
import { indicatorUnavailable, matchesCapability, parsePeriod } from './capabilities';

describe('staged capability admission', () => {
  it.each(['', '1', '251', '2.5', 'NaN', 'Infinity', '1e2', '-9', ' 9', '999999'])('refuses invalid period %s', value => expect(parsePeriod(value)).toBeNull());
  it('accepts bounded whole periods', () => { expect(parsePeriod('2')).toBe(2); expect(parsePeriod('250')).toBe(250); });
  it('never promotes unverified inputs merely because the engine supports them', () => {
    expect(indicatorUnavailable('vwap', ['vwap'], true, 1000, 9)).toMatch(/volume and session/);
    expect(indicatorUnavailable('rsi', ['rsi'], true, 1000, 9)).toMatch(/Not yet verified/);
  });
  it('requires current history, native support and warmup', () => {
    expect(indicatorUnavailable('ema', ['ema'], false, 20, 9)).toMatch(/current verified/);
    expect(indicatorUnavailable('ema', [], true, 20, 9)).toMatch(/renderer/);
    expect(indicatorUnavailable('ema', ['ema'], true, 3, 9)).toMatch(/Needs 9/);
    expect(indicatorUnavailable('ema', ['ema'], true, 20, 9)).toBeNull();
    expect(indicatorUnavailable('ema', ['ema'], true, 20, -1)).not.toBeNull();
  });
  it('searches names without granting support', () => {
    expect(matchesCapability(' MoVing ', 'Exponential moving average')).toBe(true);
    expect(matchesCapability('unknown', 'Simple moving average')).toBe(false);
  });
});
