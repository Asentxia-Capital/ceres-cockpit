import { useState } from 'react';
import type { SpxStateFrame } from '../bridge/types';

export function answerQuestion(question: string, frame: SpxStateFrame | null): string {
  if (!frame) return 'No admitted market evidence is available. Reconnect or wait for an authorized view.';
  const q = question.toLowerCase();
  if (/price|spot|trading at/.test(q)) return `The admitted SPX price is ${frame.spx_price ?? 'unavailable'}. Source state: ${frame.price_origin}.`;
  if (/opening range|orb/.test(q)) return `Opening range: ${frame.levels.orb_low ?? 'unavailable'} to ${frame.levels.orb_high ?? 'unavailable'}.`;
  if (/prior|previous|yesterday/.test(q)) {
    const v = frame.levels.prior_day;
    return v ? `Prior session open ${v.open}, high ${v.high}, low ${v.low}, close ${v.close}.` : 'Prior-session OHLC is unavailable in this view.';
  }
  if (/level|support|resistance|swing/.test(q)) {
    const items = [...new Set(frame.levels.swings.map(s => `${s.side} ${s.value}`))];
    return items.length ? `Confirmed swings: ${items.join(', ')}.` : 'No confirmed swings are available in this view.';
  }
  if (/break|structure/.test(q)) return `Breakout state: ${frame.breakout_state == null ? 'unavailable' : String(frame.breakout_state)}.`;
  if (/session|market/.test(q)) return `Session: ${frame.market_state?.session ?? 'unavailable'}. Tradability: ${frame.market_state?.tradability ?? 'unavailable'}.`;
  return 'I can explain the admitted price, opening range, prior session, confirmed swings, breakout state, or session. Other capabilities are unavailable.';
}

export function LeftRail({ open, onToggle, frame }: { open: boolean; onToggle: () => void; frame: SpxStateFrame | null; drawingsOn: boolean }) {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState('');
  function submit(event: React.FormEvent) { event.preventDefault(); const value = draft.trim(); if (!value) return; setQuestion(value); setDraft(''); }
  return <aside className={`live-rail ${open ? 'open' : 'shut'}`}>
    <button type="button" className="rail-toggle" onClick={onToggle} aria-expanded={open}>{open ? 'Hide assistant' : 'Assistant'}</button>
    <div className="rail-body assistant-body" hidden={!open}>
      <div><h2>Quant Assistant</h2><p className="hint">SPX · read-only evidence</p></div>
      <div className="assistant-context"><span className="k">SESSION CONTEXT</span><dl className="readout">
        <div><dt>Price</dt><dd className="num">{frame?.spx_price ?? 'Unavailable'}</dd></div>
        <div><dt>Session</dt><dd>{frame?.market_state?.session ?? 'Unavailable'}</dd></div>
        <div><dt>Structure</dt><dd>{frame?.breakout_state == null ? 'Unavailable' : String(frame.breakout_state)}</dd></div>
      </dl></div>
      <div className="assistant-answer" aria-live="polite"><span className="k">OBSERVE</span><p>{question ? answerQuestion(question, frame) : 'Ask about the current price, opening range, session, prior OHLC, or confirmed swings.'}</p><p className="hint">{frame ? `Evidence: ${frame.frame_id}` : 'Market evidence unavailable'}</p></div>
      <form className="assistant-form" onSubmit={submit}><label htmlFor="assistant-question">Ask about the current view</label><textarea id="assistant-question" rows={3} value={draft} onChange={e => setDraft(e.target.value)} placeholder="What are the confirmed levels?" /><button type="submit">Ask</button></form>
      <p className="hint">Local, read-only answers · no order execution</p>
    </div>
  </aside>;
}
