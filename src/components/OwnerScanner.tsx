import { useId, useState } from 'react';
import type { MarketCatalogState } from '../marketDesk/useMarketCatalog';
import { SESSION_ZONE, type Sample } from '../marketDesk/protocol';
import { OWNER_STATE, useOwnerWatchlist } from '../marketDesk/watchlist';

const PRICE = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CLOCK = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: SESSION_ZONE, timeZoneName: 'short' });
const PERCENT = new Intl.NumberFormat('en-US', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2 });

function quoteLabel(sample?: Sample) {
  if (!sample?.owner || sample.owner.state === 'unavailable') return 'No current read';
  const { quoteMs, asOfMs, priceBasis } = sample.owner;
  return priceBasis === 'quote' && quoteMs !== null
    ? `Quote · ${CLOCK.format(quoteMs)}`
    : `${priceBasis === 'quote' ? 'Snapshot' : 'Last candle'} · Read ${CLOCK.format(asOfMs)}`;
}

export interface OwnerScannerProps {
  market: MarketCatalogState;
  watch: readonly string[];
  onToggleWatch: (ticker: string) => void;
  onOpenDesk: (ticker: string) => void;
  onCompare?: (ticker: string) => void;
  activeTicker?: string;
  view?: 'watchlist' | 'scanner';
}

export function OwnerScanner({ market, watch, onToggleWatch, onOpenDesk, onCompare, activeTicker, view = 'watchlist' }: OwnerScannerProps) {
  const { catalog, connection, failure } = market;
  const title = useId();
  const isScanner = view === 'scanner';
  const [query, setQuery] = useState('');
  const [paused, setPaused] = useState(false);
  const [watchOnly, setWatchOnly] = useState(false);
  const [selected, setSelected] = useState('');
  const samples = useOwnerWatchlist(catalog, !paused, failure);
  const search = query.trim().toLowerCase();
  const instruments = catalog?.instruments.filter(item =>
    `${item.ticker} ${item.name}`.toLowerCase().includes(search) && (!watchOnly || watch.includes(item.ticker)),
  ) ?? [];
  const detail = !paused ? instruments.find(item => item.ticker === selected)
    ?? instruments.find(item => item.ticker === activeTicker) ?? instruments[0] : undefined;
  const selectedSample = detail ? samples.get(detail.ticker) : undefined;
  const [pauseLabel, pauseState] = paused ? ['Resume display', 'Scanner display paused.'] : ['Pause display', ''];
  const empty = paused ? pauseState : catalog
    ? 'No matching symbols.'
    : connection === 'auth-required' ? 'Waiting for the private owner session.' : 'Waiting for the owner catalog.';

  return <section className="owner-watchlist" aria-labelledby={title}>
    <header className="owner-context__heading">
      {isScanner ? <p id={title} className="hint">Authorized symbols</p> : <h2 id={title}>Watchlist</h2>}
      <button type="button" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{pauseLabel}</button>
    </header>
    <form className="workspace-filters" onSubmit={event => event.preventDefault()}>
      <label>Search symbols<input type="search" maxLength={50} value={query} onChange={event => setQuery(event.target.value)} placeholder="SPX, AAPL, SPY" /></label>
      <label className="checkbox-label"><input type="checkbox" checked={watchOnly} onChange={event => setWatchOnly(event.target.checked)} />Watch only</label>
    </form>
    <div>
      <div className="workspace-table-scroll" role="region" aria-label={isScanner ? 'Scanner results' : 'Watchlist results'} tabIndex={0}>
        <table className="owner-watchlist__table">
          <thead><tr><th scope="col">Symbol</th><th scope="col">Last</th><th scope="col">Chg %</th></tr></thead>
          <tbody>{!paused && instruments.map(item => {
            const sample = samples.get(item.ticker);
            const owner = sample?.owner;
            const available = Boolean(owner && owner.state !== 'unavailable');
            const prior = owner?.previousClose;
            const change = available && sample && prior != null && prior > 0 ? (sample.price - prior) / prior : null;
            return <tr key={item.ticker} className={item.ticker === detail?.ticker ? 'selected-scanner-row' : undefined}>
              <th scope="row">
                <button type="button" className="symbol-selection" aria-pressed={item.ticker === detail?.ticker} onClick={() => setSelected(item.ticker)}>{item.ticker}</button>
                <small data-state={owner?.state}>{owner ? OWNER_STATE[owner.state] : 'Awaiting read'}</small>
              </th>
              <td className="num">{available && sample ? PRICE.format(sample.price) : '—'}</td>
              <td className="num" data-direction={change === null || change === 0 ? undefined : change > 0 ? 'up' : 'down'}>{change === null ? '—' : PERCENT.format(change)}</td>
            </tr>;
          })}</tbody>
        </table>
        {(paused || !instruments.length) && <p className="hint owner-watchlist__empty" role="status">{empty}</p>}
      </div>
      {detail && <section className="owner-watchlist__detail" aria-label="Selected instrument">
        <div>
          <strong>{detail.ticker}</strong><p className="hint">{detail.name} · {detail.venue}</p>
        </div>
        <p className="hint">{quoteLabel(selectedSample)}</p>
        <label className="checkbox-label"><input type="checkbox" checked={watch.includes(detail.ticker)} onChange={() => onToggleWatch(detail.ticker)} />Watch {detail.ticker}</label>
        <div className="owner-watchlist__actions">
          <button type="button" onClick={() => onOpenDesk(detail.ticker)}>Open on chart</button>
          {onCompare && <button type="button" disabled={activeTicker === detail.ticker || (catalog?.instruments.length ?? 0) < 2}
            onClick={() => onCompare(detail.ticker)}>Compare in split</button>}
        </div>
      </section>}
    </div>
  </section>;
}
