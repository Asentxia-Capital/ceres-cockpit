import {
  BarStore,
  CachingDataFeed,
  MultiProviderFeed,
  type MarketDataFeed,
  type OHLCV,
} from '@luxalgo/vela';

/**
 * Constructs the same feed classes Vela 0.11.2 uses internally.
 * The chart itself keeps the default feed: `chart.data.registerProvider`
 * is a no-op when a custom `deps.dataFeed` is injected, so registration
 * stays on the chart's own MultiProviderFeed (which delegates closed-bar
 * caching to CachingDataFeed). This probe keeps those constructors in the
 * typecheck and in the boot path.
 */
class EmptyFeed implements MarketDataFeed {
  load(): Promise<OHLCV[]> {
    return Promise.resolve([]);
  }
  loadRange(): Promise<OHLCV[]> {
    return Promise.resolve([]);
  }
  subscribe(): () => void {
    return () => {};
  }
}

export function probeFeedStack(): string {
  const store = new BarStore();
  const cache = new CachingDataFeed(new EmptyFeed(), store);
  const router = new MultiProviderFeed(store);
  const label = `${router.constructor.name} → ${cache.constructor.name}`;
  router.destroy();
  return label;
}

export const FEED_STACK = probeFeedStack();
