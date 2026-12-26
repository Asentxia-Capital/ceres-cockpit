import { useEffect, useLayoutEffect, useState } from 'react';
import type { BridgeSnapshot } from '../bridge/useBridge';
import { nsLabel, reviewWindow, workspaceEvidence } from '../workspaces/model';
import { WorkspaceEvidence } from './WorkspaceEvidence';
export function OwnerResearchPanel() {
  return <section className="owner-research" aria-label="Historical research">
    <h3>SPX · 5m replay</h3>
    <p role="status">No admitted historical bars</p>
    <p className="hint">Replay requires verified completed bars with receipt timestamps. Moomoo display candles remain available on the Desk.</p>
  </section>;
}

export function ResearchWorkspace({ snap, demo, onOpenDesk }: { snap: BridgeSnapshot; demo: boolean; onOpenDesk: () => void }) {
  const { frame, bars, scope } = workspaceEvidence(snap, demo);
  const [review, setReview] = useState({ bars, scope, cursor: 0, playing: false });
  const [speed, setSpeed] = useState(1);
  const bound = review.bars === bars && review.scope === scope;
  const ready = frame !== null && bars.length > 0;
  const cursor = bound ? Math.min(review.cursor, Math.max(0,bars.length-1)) : 0;
  const playing = bound && ready && review.playing;
  const selected = ready ? bars[cursor] : undefined;
  const visible = ready ? reviewWindow(bars,cursor) : [];
  // Replacement/correction/revocation never reuses a paused or playing old view.
  useLayoutEffect(() => { setReview({bars,scope,cursor:0,playing:false}); }, [bars,scope]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setReview(current => {
      if (current.bars !== bars || current.scope !== scope) return current;
      const next = Math.min(current.cursor+1,bars.length-1);
      return {...current,cursor:next,playing:next<bars.length-1};
    }),1000/speed);
    return () => clearInterval(timer);
  }, [playing,bars,scope,speed]);
  const seek = (value: number) => { if (ready && Number.isInteger(value) && value>=0 && value<bars.length) setReview({bars,scope,cursor:value,playing:false}); };
  return <section className="secondary-workspace research-workspace" aria-labelledby="research-title"><header className="workspace-heading"><div><p className="eyebrow">EVIDENCE BEFORE RESULTS</p><h1 id="research-title">Research workbench</h1><p className="hint">Review currently admitted completed bars. This is not a strategy backtest or a historical signals engine.</p></div><button type="button" disabled={!frame} onClick={onOpenDesk}>Open SPX on desk</button></header>
    <WorkspaceEvidence snap={snap} frame={frame} />
    <div className="research-boundary"><strong>Bar review · SPX / 5m</strong><p>Only bar values through the cursor are revealed. Current price and structure are not projected backward. Receipt availability can be later than the bar timestamp; this is not an as-known-at-the-time simulation.</p></div>
    <section className="review-panel" aria-label="Admitted history review"><div className="review-controls"><button type="button" disabled={!ready||cursor===0} onClick={()=>seek(0)}>First bar</button><button type="button" disabled={!ready||cursor===0} onClick={()=>seek(cursor-1)}>Previous bar</button><button type="button" disabled={!ready||bars.length<2} aria-pressed={playing} onClick={()=>setReview({bars,scope,cursor:cursor===bars.length-1?0:cursor,playing:!playing})}>{playing?'Pause review':'Play review'}</button><button type="button" disabled={!ready||cursor>=bars.length-1} onClick={()=>seek(cursor+1)}>Next bar</button><button type="button" disabled={!ready||cursor>=bars.length-1} onClick={()=>seek(bars.length-1)}>Last bar</button><label>Review speed<select value={speed} disabled={!ready} onChange={event=>{ const next=Number(event.target.value);if([1,2,4].includes(next))setSpeed(next); }}><option value="1">1 bar / second</option><option value="2">2 bars / second</option><option value="4">4 bars / second</option></select></label></div>
    <label className="cursor-label">Review cursor <span className="num">{ready?`Bar ${cursor+1} of ${bars.length}`:'No admitted history'}</span><input type="range" min="0" max={Math.max(0,bars.length-1)} value={cursor} disabled={!ready} aria-label="Historical bar cursor" aria-valuetext={selected?`Bar ${cursor+1}: ${nsLabel(selected.end_time_utc)}`:'Unavailable'} onChange={event=>seek(Number(event.target.value))} /></label>
    {selected ? <><div className="review-summary" aria-label="Selected historical candle"><div><span className="k">BAR END · UTC</span><strong>{nsLabel(selected.end_time_utc)}</strong></div>{(['open','high','low','close'] as const).map(key=><div key={key}><span className="k">{key.toUpperCase()}</span><strong className="num">{selected[key]}</strong></div>)}</div><details className="bar-lineage"><summary>Selected bar provenance</summary><dl className="workspace-facts"><div><dt>Bar ID</dt><dd>{selected.bar_id}</dd></div><div><dt>Source</dt><dd>{selected.source}</dd></div><div><dt>Start · UTC</dt><dd>{nsLabel(selected.start_time_utc)}</dd></div><div><dt>End · UTC</dt><dd>{nsLabel(selected.end_time_utc)}</dd></div><div><dt>Available to CERES · UTC</dt><dd>{nsLabel(selected.available_time_utc)}</dd></div></dl><p className="hint">Bar-level revision and provider publication time are not supplied by this frontend projection. View revision appears above; it is not a substitute.</p></details><div className="workspace-table-scroll" role="region" aria-label="Revealed historical bars" tabIndex={0}><table><caption>Revealed history · at most 20 rows around the cursor</caption><thead><tr><th scope="col">Bar end · UTC</th><th scope="col">Open</th><th scope="col">High</th><th scope="col">Low</th><th scope="col">Close</th></tr></thead><tbody>{visible.map(bar=><tr key={bar.bar_id} className={bar.bar_id===selected.bar_id?'selected-scanner-row':''}><th scope="row">{nsLabel(bar.end_time_utc)}</th><td className="num">{bar.open}</td><td className="num">{bar.high}</td><td className="num">{bar.low}</td><td className="num">{bar.close}</td></tr>)}</tbody></table></div></>:<div className="workspace-empty" role="status"><h2>No admitted historical bars</h2><p>{frame?'The verified history projection is unavailable or still loading. Review controls stay disabled.':'An authorized GREEN view and committed history are required. Prior review data is withheld.'}</p></div>}</section>
    <section className="research-unavailable" aria-labelledby="research-capabilities"><h2 id="research-capabilities">Research capability boundaries</h2><div>{[['Trial registry','No trial/result service is exposed by this connection.'],['Strategy and costs','Rules, fills, fees and baseline comparisons are unavailable.'],['Walk-forward evidence','Splits, drawdown, uncertainty and rejected trials are unavailable.'],['Export and monitoring','Source-rights-approved exports and automated watches are not enabled.']].map(([name,detail])=><article key={name}><h3>{name}</h3><span className="availability-badge">Unavailable</span><p>{detail}</p></article>)}</div></section>
  </section>;
}
