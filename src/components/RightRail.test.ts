import { describe, expect, it } from 'vitest';
import { groupConfirmedSwings } from './RightRail';

describe('confirmed swing grouping', () => {
  it('groups repeated confirmed prices without combining different sides or discarding evidence', () => {
    const points = [
      { side: 'high' as const, value: '5009', pivot_index: 1, confirmed_index: 3, available_time_utc: '10' },
      { side: 'low' as const, value: '5009', pivot_index: 2, confirmed_index: 4, available_time_utc: '11' },
      { side: 'high' as const, value: '5009', pivot_index: 5, confirmed_index: 7, available_time_utc: '12' },
    ];
    const grouped = groupConfirmedSwings(points);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]?.pivots).toEqual([points[0], points[2]]);
    expect(grouped[1]?.pivots).toEqual([points[1]]);
    expect(groupConfirmedSwings([])).toEqual([]);
  });
});
