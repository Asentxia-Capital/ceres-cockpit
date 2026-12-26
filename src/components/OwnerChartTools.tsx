import type { Vela } from '@luxalgo/vela';

export function OwnerChartTools({ chart, ready }: { chart?: Vela; ready: boolean }) {
  return <select aria-label="Frame loaded candles" defaultValue="" disabled={!chart || !ready} onChange={event => {
    const range = event.currentTarget.value;
    if (range === '1D' || range === '1W' || range === 'ALL') chart?.setVisibleRangePreset(range);
    event.currentTarget.value = '';
  }}>
    <option value="" disabled>Range</option>
    <option value="1D">1 day</option>
    <option value="1W">7 days</option>
    <option value="ALL">Fit loaded bars</option>
  </select>;
}
