import { useCallback, useEffect, useState } from 'react';
import { decodeCatalog, MARKET_URL, OWNER_URL, MarketAccessError, marketJson, signInOwner, type Catalog } from './protocol';

type Connection = 'loading' | 'auth-required' | 'unavailable';

export function useMarketCatalog(owner: boolean, enabled = true) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [connection, setConnection] = useState<Connection>('loading');
  const failure = useCallback((error: unknown) => {
    setCatalog(null);
    setConnection(error instanceof MarketAccessError ? 'auth-required' : 'unavailable');
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let signedIn = false;
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      if (pending || !alive) return;
      const request = new AbortController();
      pending = request;
      try {
        if (owner && !signedIn) {
          await signInOwner(request.signal);
          signedIn = true;
        }
        const path = owner ? OWNER_URL + '/market' : MARKET_URL;
        const next = decodeCatalog(await marketJson(path + '/catalog', request.signal), owner);
        if (alive && !request.signal.aborted) {
          setCatalog(current => current && current.defaultTicker === next.defaultTicker
            && (owner || current.asOfMs === next.asOfMs)
            && JSON.stringify(current.instruments) === JSON.stringify(next.instruments) ? current : next);
        }
      } catch (error) {
        if (error instanceof MarketAccessError) signedIn = false;
        if (alive && !request.signal.aborted) failure(error);
      } finally {
        if (pending === request) {
          pending = undefined;
          if (alive) timer = setTimeout(() => void check(), 2000);
        }
      }
    };
    const disconnect = () => {
      pending?.abort();
      pending = undefined;
      clearTimeout(timer);
      failure(new Error('Offline'));
    };
    const reconnect = () => {
      clearTimeout(timer);
      void check();
    };
    void check();
    window.addEventListener('offline', disconnect);
    window.addEventListener('online', reconnect);
    return () => {
      alive = false;
      clearTimeout(timer);
      pending?.abort();
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('online', reconnect);
    };
  }, [enabled, failure, owner]);
  return { catalog, connection, failure };
}

export type MarketCatalogState = ReturnType<typeof useMarketCatalog>;
