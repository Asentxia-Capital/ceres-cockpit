import { describe, expect, it } from 'vitest';
import type { Sample } from './protocol';
import { presentSetup } from './setupPresentation';
import type { TradeSetup } from './tradeSetup';

type Watch = Extract<TradeSetup, { kind: 'watch' }>;
const now = 1798137905000;
const up: Watch['scenarios'][number] = {
  side: 'upside', edge: '6013.00', beyondEdge: true, state: 'broken',
  targets: [{ price: '6052.00', distance: '+36', side: 'resistance', sources: ['Prior session high'] }],
};
const watch: Watch = {
  kind: 'watch', direction: 'upside', basis: 'opening range', minutes: 60,
  close: '6016', barEnd: '1798137900000000000', expiresAtMs: now + 10000, scenarios: [up],
};
const sample: Sample = {
  ticker: 'SPX', interval: '5m', date: '2026-12-24', price: 6012,
  forming: false, bars: [], owner: { state: 'live', asOfMs: now, quoteMs: now - 1000,
    session: 'regular', previousClose: 5990, priceBasis: 'quote' },
};

describe('glance setup projection', () => {
  it('treats a quote revisiting a broken edge as a preview only', () => {
    expect(presentSetup(watch, sample, undefined, now)).toMatchObject({ phase: 'preview', title: 'Retest in progress', detail: expect.stringContaining('Quote preview') });
    expect(presentSetup(watch, { ...sample, price: 6014 }, undefined, now).phase).toBe('retest');
    expect(presentSetup(watch, { ...sample, owner: { ...sample.owner!, priceBasis: 'bar' } }, undefined, now).phase).toBe('retest');
  });

  it('keeps a committed retest and its invalidation level distinct from an open quote', () => {
    const state: Watch = { ...watch, scenarios: [{ ...up, state: 'retest-held' }] };
    const held = presentSetup(state, { ...sample, price: 6014 }, undefined, now);
    expect(held).toMatchObject({ phase: 'held', title: 'OR60 retest confirmed', detail: 'Invalidates on a 5m close ≤ 6013.00.' });
    expect(held.levels.map(level => [level.label, level.price])).toEqual([['Invalidation', '6013.00'], ['Next level', '6052.00']]);
    expect(presentSetup(state, sample, undefined, now)).toMatchObject({ phase: 'risk', title: 'Invalidation under test', detail: expect.stringContaining('Quote preview') });
  });

  it('clears actionable levels when the committed close invalidates a break back inside the range', () => {
    const failure = presentSetup({ ...watch, direction: 'range', close: '6012', scenarios: [
      { ...up, state: 'invalidated', beyondEdge: false },
      { side: 'downside', edge: '5998', beyondEdge: false, state: 'untested', targets: [] },
    ] }, sample, undefined, now);
    expect(failure).toMatchObject({ phase: 'failed', title: 'Failed breakout', levels: [] });
  });

  it('keeps an ATR-unconfirmed test at the trigger stage even when a quote is across the edge', () => {
    const testing = presentSetup({ ...watch, scenarios: [{ ...up, state: 'testing' }] }, sample, undefined, now);
    expect(testing).toMatchObject({ phase: 'watch', detail: expect.stringContaining('ATR buffer') });
  });

  it('withholds all levels with stale data', () => {
    expect(presentSetup({ kind: 'withheld', reason: 'Waiting for a fresh quote.' }, sample, undefined, now + 20000))
      .toMatchObject({ phase: 'stale', levels: [] });
  });
});
