import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createTabs, ensureUIHost } from '@luxalgo/vela/ui';
import type { SpxStateFrame } from '../bridge/types';
import type { OhlcvBarV2 } from '../bridge/v2';
import type { Sample } from '../marketDesk/protocol';
import { OWNER_DESK_THEME } from '../marketDesk/ownerTheme';
import { AssistantContent } from './LeftRail';
import { LevelList, StructureContext } from './RightRail';
import { OwnerScanner, type OwnerScannerProps } from './OwnerScanner';
import { TradeSetupPanel } from './TradeSetupPanel';
import './ownerDesk.css';

const CONTEXT_TABS = [
  { value: 'structure', label: 'Structure' },
  { value: 'assistant', label: 'Assistant' },
  { value: 'feed', label: 'Feed' },
  { value: 'watchlist', label: 'Watchlist' },
];

export function OwnerDeskContext({ open, sample, frame, setupBar, needsSignIn, levelsVisible, onToggleLevels, watchlist, utility }: {
  open: boolean;
  sample?: Sample;
  frame: SpxStateFrame | null;
  setupBar?: OhlcvBarV2;
  needsSignIn: boolean;
  levelsVisible: boolean;
  onToggleLevels: () => void;
  watchlist: OwnerScannerProps;
  utility?: { label: 'Scanner' | 'Research'; content: ReactNode; onClose: () => void };
}) {
  const [watchlistVisible, setWatchlistVisible] = useState(false);
  const host = useRef<HTMLElement>(null);
  const tabStrip = useRef<HTMLDivElement>(null);
  const utilityTitle = useRef<HTMLHeadingElement>(null);
  const panels = useRef<Record<string, HTMLElement | null>>({});
  useLayoutEffect(() => {
    if (!host.current || !tabStrip.current) return;
    ensureUIHost(host.current, OWNER_DESK_THEME);
    const tabs = createTabs({
      items: CONTEXT_TABS, variant: 'line',
      onValueChange: value => setWatchlistVisible(value === 'watchlist'),
    });
    tabStrip.current.append(tabs.el);
    for (const item of CONTEXT_TABS) {
      const panel = panels.current[item.value];
      if (panel) tabs.panel(item.value, panel);
    }
    return () => {
      tabs.destroy();
      tabs.el.remove();
    };
  }, []);

  const utilityLabel = utility?.label;
  useLayoutEffect(() => {
    if (open && utilityLabel) {
      host.current?.scrollTo(0, 0);
      utilityTitle.current?.scrollIntoView({ block: 'nearest' });
      utilityTitle.current?.focus({ preventScroll: true });
    }
  }, [open, utilityLabel]);

  return <aside ref={host} id="owner-context" className="owner-context" aria-label={utilityLabel ? `${utilityLabel} panel` : 'Desk context'} hidden={!open}>
    {open && utility && <section aria-labelledby="owner-utility-title" className="owner-utility"
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        utility.onClose();
      }}>
      <header className="owner-utility__header">
        <h2 id="owner-utility-title" ref={utilityTitle} tabIndex={-1}>{utility.label}</h2>
        <button type="button" onClick={utility.onClose} aria-label={`Close ${utility.label}`}>Close</button>
      </header>
      <div className="owner-context__panel">{utility.content}</div>
    </section>}
    <div hidden={Boolean(utility)}>
    <div ref={tabStrip} className="owner-context__tabs" />
    <section ref={el => { panels.current.structure = el; }} className="owner-context__panel">
      <TradeSetupPanel frame={frame} bar={setupBar} sample={sample} needsSignIn={needsSignIn} />
      <div className="owner-context__heading">
        <h2>Structural levels</h2>
        <label className="owner-context__overlay">
          <input type="checkbox" checked={levelsVisible} disabled={!frame} onChange={onToggleLevels} />
          Show on chart
        </label>
      </div>
      {frame ? <><StructureContext frame={frame} /><LevelList frame={frame} /></>
        : <p className="hint">{needsSignIn
          ? 'Open the evidence bridge’s private launch link to see verified SPX 5m structure.'
          : 'Verified SPX 5m structure is unavailable for this chart.'}</p>}
      <dl className="readout owner-context__availability">
        <div><dt>Trend classification</dt><dd>Unavailable</dd></div>
        <div><dt>Confirmed retest</dt><dd>Unavailable</dd></div>
      </dl>
    </section>
    <section ref={el => { panels.current.assistant = el; }} className="owner-context__panel">
      <AssistantContent owner frame={frame} sample={sample} drawingsOn={false} />
    </section>
    <section ref={el => { panels.current.feed = el; }} className="owner-context__panel">
      <h2>Feed and evidence</h2>
      <dl className="readout owner-context__availability">
        <div><dt>Source</dt><dd>Moomoo Desktop</dd></div>
        <div><dt>Quote state</dt><dd>{sample?.owner?.state === 'closed' ? 'Market Closed' : sample?.owner?.state ?? 'Unavailable'}</dd></div>
        <div><dt>Last read</dt><dd className="num">{sample?.owner ? new Date(sample.owner.asOfMs).toISOString() : 'Unavailable'}</dd></div>
        <div><dt>Sentinel / Verifier</dt><dd>{frame ? 'Verified bridge evidence' : 'Canonical evidence unavailable'}</dd></div>
        <div><dt>Volume and order flow</dt><dd>Unavailable</dd></div>
      </dl>
    </section>
    <section ref={el => { panels.current.watchlist = el; }} className="owner-context__panel">
      {open && !utility && watchlistVisible && <OwnerScanner {...watchlist} />}
    </section>
    </div>
  </aside>;
}
