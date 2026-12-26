import { useEffect, useState } from 'react';
import { decodeOwnerSeries, MarketAccessError, marketJson, OWNER_URL, type Catalog, type OwnerState, type Sample } from './protocol';

export const OWNER_STATE: Record<OwnerState, string> = {
  closed: 'Market Closed', live: 'Live', awaiting: 'Waiting for fresh quotes', delayed: 'Delayed', unavailable: 'Feed unavailable',
};

const EMPTY: ReadonlyMap<string, Sample> = new Map();
const REFRESH_MS = 15_000;
const EXPIRE_MS = 30_000;

/** The scanner and desk watchlist share the same bounded, read-only display poll. */
export function useOwnerWatchlist(catalog: Catalog | null, active: boolean, onFailure: (error: unknown) => void) {
  const [snapshot, setSnapshot] = useState<{ catalog: Catalog; samples: ReadonlyMap<string, Sample> } | null>(null);
  useEffect(() => {
    setSnapshot(null);
    if (!active || catalog?.mode !== 'owner') return;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const results = await Promise.allSettled(catalog.instruments.map(async ({ ticker, defaultInterval }) => {
        const payload = await marketJson(`${OWNER_URL}/market/${ticker}/${defaultInterval}`, request.signal, fetch, 12_000);
        return decodeOwnerSeries(payload, ticker, defaultInterval);
      }));
      if (request.signal.aborted) return;
      clearTimeout(expiry);
      if (results.some(result => result.status === 'rejected' && result.reason instanceof MarketAccessError)) {
        setSnapshot(null);
        onFailure(new MarketAccessError('Owner watchlist session expired'));
        return;
      }
      setSnapshot({ catalog, samples: new Map(results.flatMap(result =>
        result.status === 'fulfilled' ? [[result.value.ticker, result.value] as const] : [],
      )) });
      expiry = setTimeout(() => setSnapshot(null), EXPIRE_MS);
      timer = setTimeout(() => void refresh(), REFRESH_MS);
    };
    void refresh();
    return () => {
      request.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [active, catalog, onFailure]);
  return active && snapshot?.catalog === catalog ? snapshot.samples : EMPTY;
}
