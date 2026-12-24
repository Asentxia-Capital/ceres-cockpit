import { useState } from 'react';
import type { SpxStateFrame } from '../bridge/types';

export function ScannerWorkspace({ frame, synthetic, onOpenDesk }: { frame: SpxStateFrame | null; synthetic: boolean; onOpenDesk: () => void }) {
  const [search, setSearch] = useState('');
  const matches = 'SPX'.toLowerCase().includes(search.trim().toLowerCase());
  return <section className="secondary-workspace"><header className="scanner-header"><div><h2>Market scanner</h2><p className="hint">Only admitted instruments and fields are shown.</p></div><label>Search instruments<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search" /></label></header>
    <table><thead><tr><th scope="col">Instrument</th><th scope="col">Last</th><th scope="col">Session</th><th scope="col">Structure</th><th scope="col">State</th></tr></thead><tbody>{matches && <tr><th scope="row">SPX</th><td>{frame?.spx_price ?? '—'}</td><td>{frame?.market_state?.session ?? 'Unavailable'}</td><td>{frame?.breakout_state == null ? 'Unavailable' : String(frame.breakout_state)}</td><td>{frame ? (synthetic ? 'Synthetic' : 'Admitted') : 'Unavailable'}</td></tr>}</tbody></table>
    {!matches && <p>No available instruments match your search.</p>}<button type="button" onClick={onOpenDesk}>Open SPX on desk</button>
    <p className="hint">Additional instruments require authorized data and a supported bridge projection.</p>
  </section>;
}
