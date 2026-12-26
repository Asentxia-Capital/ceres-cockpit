import type { VelaWorkspace } from '@luxalgo/vela/workspace';
import { chartInterval, VELA_INTERVAL, type Instrument } from './protocol';

export type DeskIntent = { kind: 'open' | 'compare'; ticker: string };

type DeskGrid = Pick<VelaWorkspace, 'active' | 'cells' | 'setLayout' | 'setActiveCell'>;

function ticker(symbol?: string) {
  return symbol?.split(':').at(-1);
}

/** Leave symbol and timeframe syncing off. Only the chosen cell changes markets. */
export function applyDeskIntent(grid: DeskGrid, instrument: Instrument, kind: DeskIntent['kind'], narrow: boolean) {
  const anchor = grid.active;
  if (ticker(anchor.chart.market.symbol) === instrument.ticker) return Promise.resolve();
  let target = anchor;
  if (kind === 'compare') {
    const existing = grid.cells();
    if (existing.length < 2) grid.setLayout(narrow ? '2v' : '2h');
    const others = grid.cells().filter(cell => cell.id !== anchor.id);
    const secondary = others.find(cell => ticker(cell.chart.market.symbol) === instrument.ticker) ?? others[0];
    if (!secondary) return Promise.resolve();
    if (existing.length > 1 && ticker(secondary.chart.market.symbol) === instrument.ticker) {
      grid.setActiveCell(secondary.id);
      return Promise.resolve();
    }
    grid.setActiveCell(anchor.id);
    target = secondary;
  }
  const interval = chartInterval(anchor.chart.market.timeframe ?? '');
  const supported = interval && instrument.intervals.includes(interval) ? interval : instrument.defaultInterval;
  return target.chart.setMarket({ symbol: instrument.ticker, timeframe: VELA_INTERVAL[supported] });
}
