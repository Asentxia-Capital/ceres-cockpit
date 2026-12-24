import { describe, expect, it } from 'vitest';
import { frame } from '../bridge/fixtures';
import { selectedLevels, OVERLAYS_ON } from './levels';
import { nearestLevels, pointDistance, structureLabel } from './structure';

describe('evidence-bound structural presentation', () => {
  it('preserves exact point distances beyond floating precision', () => {
    expect(pointDistance('5000.000000000000001', '5000.000000000000000')).toBe('+0.000000000000001');
    expect(pointDistance('4999.95', '5000.00')).toBe('-0.05');
    expect(pointDistance('5000.000', '5000')).toBe('0');
    expect(pointDistance('+1E+3', '999.999')).toBe('+0.001');
    expect(pointDistance('1e-20', '0')).toBe('+0.00000000000000000001');
    expect(pointDistance('1e1000', '5000')).toBeNull();
    expect(pointDistance('NaN', '5000')).toBeNull();
    expect(pointDistance('5000', 'Infinity')).toBeNull();
  });
  it('groups overlapping references and retains hidden barriers', () => {
    const f = frame({ spx_price: '5000' });
    f.levels.swings = Array.from({ length: 10 }, (_, i) => ({ side: i % 2 ? 'high' : 'low', value: String(4995 + i), pivot_index: i, confirmed_index: i + 2, available_time_utc: '10' }));
    f.levels.orb_high = '5001.00'; f.levels.orb_low = null; f.levels.prior_day = null;
    const result = nearestLevels(f);
    expect(result.all.find(l => l.price === '5001')?.sources).toContain('Opening range high');
    expect(result.all).toHaveLength(10);
    expect(result.all.find(l => l.distance === '0')?.side).toBe('at level');
    expect(result.visible.filter(l => l.side === 'resistance').map(l => l.price)).toEqual(['5001','5002','5003']);
    expect(result.visible.filter(l => l.side === 'support').map(l => l.price)).toEqual(['4999','4998','4997']);
    expect(result.hidden + result.visible.length).toBe(result.all.length);
    f.levels.swings.push({ side:'high', value:'1e999', pivot_index:20, confirmed_index:22, available_time_utc:'10' });
    expect(nearestLevels(f).unavailable).toBe(1);
    expect(nearestLevels(null).all).toEqual([]);
    expect(nearestLevels(frame({ spx_price: null })).all).toEqual([]);
  });
  it('combines coincident chart labels without losing source labels', () => {
    const f = frame(); f.levels.swings = [{ side:'low', value:'5000', pivot_index:1, confirmed_index:3, available_time_utc:'10' }];
    f.levels.orb_low = '5E+3';
    const merged = selectedLevels(f, { ...OVERLAYS_ON, prior:false, noise:false }).filter(l => pointDistance(l.price, '5000') === '0');
    expect(merged).toHaveLength(1);
    expect(merged[0]?.label).toBe('Swing low / ORB low');
  });
  it('does not label a reclaimed level as a verified retest', () => {
    expect(structureLabel(3)).toBe('Reclaimed level');
    expect(structureLabel(null)).toBe('Structure unavailable');
  });
});
