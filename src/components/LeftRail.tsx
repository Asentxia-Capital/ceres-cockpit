import { useState } from 'react';
import { assistantReply } from '../chart/assistant';
import { dispatchChartCommand } from '../chart/commands';
import { structureLabel } from '../chart/structure';
import type { SpxStateFrame } from '../bridge/types';

export function answerQuestion(question: string, frame: SpxStateFrame | null): string { return assistantReply(question, frame).text; }

export function LeftRail({ open, onToggle, frame, drawingsOn, annotationReady = false }: { open: boolean; onToggle: () => void; frame: SpxStateFrame | null; drawingsOn: boolean; annotationReady?: boolean }) {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState('');
  const reply = assistantReply(question, frame);
  function submit(event: React.FormEvent) { event.preventDefault(); const value = draft.trim(); if (!value) return; setQuestion(value); setDraft(''); }
  return <aside className={`live-rail ${open ? 'open' : 'shut'}`}>
    <button type="button" className="rail-toggle" onClick={onToggle} aria-expanded={open}>{open ? 'Hide assistant' : 'Assistant'}</button>
    <div className="rail-body assistant-body" hidden={!open}>
      <div><h2>Quant Assistant</h2><p className="hint">SPX · read-only evidence</p></div>
      <div className="assistant-context"><span className="k">SESSION CONTEXT</span><dl className="readout">
        <div><dt>Price</dt><dd className="num">{frame?.spx_price ?? 'Unavailable'}</dd></div>
        <div><dt>Session</dt><dd>{frame?.market_state?.session ?? 'Unavailable'}</dd></div>
        <div><dt>Structure</dt><dd>{structureLabel(frame?.breakout_state ?? null)}</dd></div>
      </dl></div>
      <div className="assistant-answer" aria-live="polite"><span className="k">OBSERVE</span><p>{question ? reply.text : 'Ask about structure, opening range or supported tools. Try “Draw ORB high” to propose an evidence-bound annotation.'}</p>{question && reply.action && <button type="button" disabled={!frame || (reply.action.command !== 'clear_drawings' && (!drawingsOn || !annotationReady))} onClick={() => { if (reply.action) dispatchChartCommand(reply.action); }}>{reply.action.command === 'clear_drawings' ? 'Clear assistant annotation' : 'Draw admitted level'}</button>}{question && reply.action?.command === 'draw_admitted_level' && !annotationReady && <p className="hint">Open the Desk and wait for current verified history before applying an annotation.</p>}{question && reply.action?.command === 'draw_admitted_level' && !drawingsOn && <p className="hint">Enable AI Drawings above the chart to apply this annotation.</p>}<p className="hint">{frame ? `Evidence: ${frame.frame_id}` : 'Market evidence unavailable'}</p></div>
      <div className="assistant-prompts" aria-label="Suggested questions">{['Explain structure', 'What is the opening range?', 'Draw ORB high', 'Which indicators are supported?'].map(text => <button type="button" key={text} onClick={() => setQuestion(text)}>{text}</button>)}</div><form className="assistant-form" onSubmit={submit}><label htmlFor="assistant-question">Ask about the current view</label><textarea id="assistant-question" rows={3} value={draft} onChange={e => setDraft(e.target.value)} placeholder="What are the confirmed levels?" /><button type="submit">Ask</button></form>
      <p className="hint">Local, read-only answers · no order execution</p>
    </div>
  </aside>;
}
