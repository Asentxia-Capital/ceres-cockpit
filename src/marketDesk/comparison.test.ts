import { describe, expect, it, vi } from 'vitest';
import { applyDeskIntent } from './comparison';
import type { Instrument } from './protocol';

const spy: Instrument = { ticker: 'SPY', name: 'SPDR S&P 500 ETF', venue: 'NYSE Arca', kind: 'etf', intervals: ['1m', '5m', '1D'], defaultInterval: '5m' };
const spx: Instrument = { ticker: 'SPX', name: 'S&P 500 Index', venue: 'Cboe', kind: 'index', intervals: ['5m'], defaultInterval: '5m' };

function fixture(symbol = 'SPX', timeframe = '5') {
  const primary = { id: 'c0', chart: { market: { symbol, timeframe }, setMarket: vi.fn().mockResolvedValue(undefined) } };
  const secondary = { id: 'c1', chart: { market: { symbol: 'AAPL', timeframe: '1' }, setMarket: vi.fn().mockResolvedValue(undefined) } };
  let split = false;
  const workspace = {
    active: primary,
    cells: () => split ? [primary, secondary] : [primary],
    setLayout: vi.fn(() => { split = true; }),
    setActiveCell: vi.fn(),
  };
  return { primary, secondary, workspace, grid: workspace as unknown as Parameters<typeof applyDeskIntent>[0] };
}

describe('owner desk selection and comparison', () => {
  it('opens the selected symbol in place and retains a supported interval', async () => {
    const { grid, workspace, primary } = fixture('AAPL', '1D');
    await applyDeskIntent(grid, spy, 'open', false);
    expect(workspace.setLayout).not.toHaveBeenCalled();
    expect(primary.chart.setMarket).toHaveBeenCalledExactlyOnceWith({ symbol: 'SPY', timeframe: '1D' });
  });

  it.each([[false, '2h'], [true, '2v']] as const)('creates a native split and leaves the anchor untouched', async (mobile, layout) => {
    const { grid, workspace, primary, secondary } = fixture('AAPL', '1');
    await applyDeskIntent(grid, spx, 'compare', mobile);
    expect(workspace.setLayout).toHaveBeenCalledExactlyOnceWith(layout);
    expect(workspace.setActiveCell).toHaveBeenCalledExactlyOnceWith(primary.id);
    expect(primary.chart.setMarket).not.toHaveBeenCalled();
    expect(secondary.chart.setMarket).toHaveBeenCalledExactlyOnceWith({ symbol: 'SPX', timeframe: '5' });
  });

  it('keeps the chart and the layout when the same comparison is already open', async () => {
    const { grid, workspace, secondary } = fixture('ceres:SPX');
    await applyDeskIntent(grid, spx, 'compare', false);
    expect(workspace.setLayout).not.toHaveBeenCalled();
    workspace.setLayout();
    secondary.chart.market.symbol = 'ceres:SPY';
    await applyDeskIntent(grid, spy, 'compare', false);
    expect(workspace.setLayout).toHaveBeenCalledTimes(1);
    expect(secondary.chart.setMarket).not.toHaveBeenCalled();
    expect(workspace.setActiveCell).toHaveBeenCalledExactlyOnceWith(secondary.id);
  });
});
