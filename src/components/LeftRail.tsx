import { useState } from 'react';
import { assistantReply } from '../chart/assistant';
import { dispatchChartCommand } from '../chart/commands';
import { structureLabel } from '../chart/structure';
import type { SpxStateFrame } from '../bridge/types';
import type { Sample } from '../marketDesk/protocol';

export function answerQuestion(question: string, frame: SpxStateFrame | null): string { return assistantReply(question, frame).text; }

function ownerAnswer(question: string, sample?: Sample, frame?: SpxStateFrame | null): string {
  if (/indicator|\bema\b|\bsma\b|drawing|vwap|\brsi\b|\bmacd\b/i.test(question)) return 'Open Indicators in the Vela toolbar for available native studies, or the chart’s drawing toolbar for manual tools. This feed supplies price history. Volume and order flow are unavailable.';
  if (/structure|opening range|breakout|retest|level|swing|support|resistance|trend/i.test(question)) {
    return frame ? assistantReply(question, frame).text : 'Verified SPX 5m structure is unavailable for this chart.';
  }
  if (!sample?.owner || sample.owner.state === 'unavailable') return 'No current Moomoo market sample is available.';
  if (/prior close|previous close/i.test(question)) return sample.owner.previousClose === null ? 'Previous close is unavailable.' : `${sample.ticker} previous close was ${sample.owner.previousClose.toFixed(2)}.`;
  if (/session|market open|market closed|market status/i.test(question)) return `${sample.ticker} · ${sample.owner.session} · ${sample.owner.state === 'closed' ? 'Market Closed' : sample.owner.state === 'awaiting' ? 'Waiting for fresh quotes' : sample.owner.state}.`;
  if (/price|last/i.test(question)) return `${sample.ticker} ${sample.owner.priceBasis === 'quote' ? 'Moomoo snapshot' : 'last candle close'} was ${sample.price.toFixed(2)}.`;
  return 'I can answer questions about the current chart price, previous close, session and chart tools.';
}

type AssistantProps = {
  frame: SpxStateFrame | null; drawingsOn: boolean; annotationReady?: boolean; owner?: boolean; sample?: Sample;
};

export function LeftRail({ open, onToggle, ...assistant }: AssistantProps & { open: boolean; onToggle: () => void }) {
  return <aside className={`live-rail ${open ? 'open' : 'shut'}`}>
    <button type="button" className="rail-toggle" onClick={onToggle} aria-expanded={open}>{open ? 'Hide assistant' : 'Assistant'}</button>
    <AssistantContent {...assistant} hidden={!open} />
  </aside>;
}

export function AssistantContent({ frame, drawingsOn, annotationReady = false, owner = false, sample, hidden }: AssistantProps & { hidden?: boolean }) {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState('');
  const reply = owner ? { text: ownerAnswer(question, sample, frame), action: null } : assistantReply(question, frame);
  const prompts = owner ? ['What is the last price?', 'What was the previous close?', 'What is the market status?', 'Which indicators are supported?'] : ['Explain structure', 'What is the opening range?', 'Draw ORB high', 'Which indicators are supported?'];
  function submit(event: React.FormEvent) { event.preventDefault(); const value = draft.trim(); if (!value) return; setQuestion(value); setDraft(''); }
  return <div className="rail-body assistant-body" hidden={hidden}>
      <div><h2>Quant Assistant</h2><p className="hint">{owner ? `${sample?.ticker ?? 'Owner Desk'} · Moomoo display` : 'SPX · read-only evidence'}</p></div>
      {!owner && <div className="assistant-context"><span className="k">SESSION CONTEXT</span><dl className="readout">
        <div><dt>Price</dt><dd className="num">{owner ? sample?.owner?.state !== 'unavailable' && sample ? sample.price.toFixed(2) : 'Unavailable' : frame?.spx_price ?? 'Unavailable'}</dd></div>
        <div><dt>Session</dt><dd>{owner ? sample?.owner?.session ?? 'Unavailable' : frame?.market_state?.session ?? 'Unavailable'}</dd></div>
        <div><dt>Structure</dt><dd>{structureLabel(frame?.breakout_state ?? null)}</dd></div>
      </dl></div>}
      <div className="assistant-answer" aria-live="polite"><span className="k">OBSERVE</span><p>{question ? reply.text : owner ? 'Ask about the current price, previous close, session or chart tools.' : 'Ask about structure, opening range or supported tools. Try “Draw ORB high” to propose an evidence-bound annotation.'}</p>{question && reply.action && <button type="button" disabled={!frame || (reply.action.command !== 'clear_drawings' && (!drawingsOn || !annotationReady))} onClick={() => { if (reply.action) dispatchChartCommand(reply.action); }}>{reply.action.command === 'clear_drawings' ? 'Clear assistant annotation' : 'Draw admitted level'}</button>}{question && reply.action?.command === 'draw_admitted_level' && !annotationReady && <p className="hint">Open the Desk and wait for current verified history before applying an annotation.</p>}{question && reply.action?.command === 'draw_admitted_level' && !drawingsOn && <p className="hint">Enable AI Drawings above the chart to apply this annotation.</p>}<p className="hint">{owner ? 'Source: private Moomoo chart' : frame ? `Evidence: ${frame.frame_id}` : 'Market evidence unavailable'}</p></div>
      <div className="assistant-prompts" aria-label="Suggested questions">{prompts.map(text => <button type="button" key={text} onClick={() => setQuestion(text)}>{text}</button>)}</div><form className="assistant-form" onSubmit={submit}><label htmlFor="assistant-question">Ask about the current view</label><textarea id="assistant-question" rows={3} value={draft} onChange={e => setDraft(e.target.value)} placeholder={owner ? 'What was the previous close?' : 'What are the confirmed levels?'} /><button type="submit">Ask</button></form>
      <p className="hint">Local, read-only answers · no order execution</p>
  </div>;
}
