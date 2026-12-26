import { useLayoutEffect, useRef } from 'react';
import { createTabs, ensureUIHost } from '@luxalgo/vela/ui';
import type { SpxStateFrame } from '../bridge/types';
import type { Sample } from '../marketDesk/protocol';
import { OWNER_DESK_THEME } from '../marketDesk/ownerTheme';
import { AssistantContent } from './LeftRail';
import { LevelList, StructureContext } from './RightRail';
import './ownerDesk.css';

const CONTEXT_TABS = [
  { value: 'structure', label: 'Structure' },
  { value: 'assistant', label: 'Assistant' },
  { value: 'feed', label: 'Feed' },
];

export function OwnerDeskContext({ open, sample, frame, needsSignIn, levelsVisible, onToggleLevels }: {
  open: boolean;
  sample?: Sample;
  frame: SpxStateFrame | null;
  needsSignIn: boolean;
  levelsVisible: boolean;
  onToggleLevels: () => void;
}) {
  const host = useRef<HTMLElement>(null);
  const tabStrip = useRef<HTMLDivElement>(null);
  const panels = useRef<Record<string, HTMLElement | null>>({});
  useLayoutEffect(() => {
    if (!host.current || !tabStrip.current) return;
    ensureUIHost(host.current, OWNER_DESK_THEME);
    const tabs = createTabs({ items: CONTEXT_TABS, variant: 'line' });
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

  return <aside ref={host} id="owner-context" className="owner-context" aria-label="Desk context" hidden={!open}>
    <div ref={tabStrip} className="owner-context__tabs" />
    <section ref={el => { panels.current.structure = el; }} className="owner-context__panel">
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
  </aside>;
}
