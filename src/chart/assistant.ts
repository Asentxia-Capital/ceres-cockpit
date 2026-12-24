import type { SpxStateFrame } from '../bridge/types';
import type { ChartCommand } from './commands';
import { structureLabel } from './structure';
export interface AssistantReply { text: string; action?: ChartCommand }

/** Local intent routing only. No external model, provider or execution path. */
export function assistantReply(question: string, frame: SpxStateFrame | null): AssistantReply {
  if (!frame) return { text: 'No admitted market evidence is available. Reconnect or wait for an authorized view.' };
  const q = question.trim().toLowerCase().slice(0, 500);
  if (/\b(buy|sell|order|execute|execution|predict|forecast|probability)\b/.test(q)) return { text: 'Execution and predictions are unavailable. I can explain implemented evidence or propose an admitted annotation.' };
  const draw = /^(?:please )?(?:draw|mark|plot) (?:the )?(opening range high|orb high|opening range low|orb low|prior high|prior low)[?.!]?$/.exec(q);
  if (draw) {
    const name = draw[1]!;
    const levelKey = name.includes('high') ? (name.startsWith('prior') ? 'prior-high' : 'orb-high') : (name.startsWith('prior') ? 'prior-low' : 'orb-low');
    const price = levelKey === 'orb-high' ? frame.levels.orb_high : levelKey === 'orb-low' ? frame.levels.orb_low : levelKey === 'prior-high' ? frame.levels.prior_day?.high : frame.levels.prior_day?.low;
    return price ? { text: `Proposed annotation: ${name} at ${price}. Apply it to this admitted view using the button below.`, action: { command: 'draw_admitted_level', frameId: frame.frame_id, asOfUtc: frame.as_of_utc, levelKey } } : { text: 'That level is unavailable in the admitted evidence.' };
  }
  if (/^(?:please )?clear (?:assistant )?(?:drawings|annotations)[?.!]?$/.test(q)) return { text: 'Clear the assistant annotation. Your manual drawings are preserved.', action: { command: 'clear_drawings' } };
  if (/\b(draw|mark|plot)\b/.test(q)) return { text: 'Name one admitted level: draw ORB high, ORB low, prior high, or prior low. Arbitrary prices and other drawing intents are unavailable.' };
  if (/indicator|capabilit|help/.test(q)) return { text: 'EMA and SMA are configurable visual previews in the chart library. RSI is awaiting verification; VWAP and volume require verified input contracts. Use Drawings for manual levels, trend lines, zones and text. These are not predictive signals.' };
  if (/price|spot|trading at/.test(q)) return { text: `The admitted SPX price is ${frame.spx_price ?? 'unavailable'}. Source state: ${frame.price_origin}.` };
  if (/opening range|orb/.test(q)) return { text: `Opening range: ${frame.levels.orb_low ?? 'unavailable'} to ${frame.levels.orb_high ?? 'unavailable'}.` };
  if (/prior|previous|yesterday/.test(q)) {
    const v = frame.levels.prior_day;
    return { text: v ? `Prior session open ${v.open}, high ${v.high}, low ${v.low}, close ${v.close}.` : 'Prior-session OHLC is unavailable in this view.' };
  }
  if (/level|support|resistance|swing/.test(q)) {
    const items = [...new Set(frame.levels.swings.map(s => `${s.side} ${s.value}`))];
    return { text: items.length ? `Confirmed swings: ${items.join(', ')}.` : 'No confirmed swings are available in this view.' };
  }
  if (/retest|trend|atr|noise/.test(q)) return { text: 'A verified retest, trend classification, numeric ATR or complete noise history is unavailable in this connection. No value is inferred.' };
  if (/break|structure/.test(q)) return { text: `Breakout state: ${structureLabel(frame.breakout_state)}.` };
  if (/session|market/.test(q)) return { text: `Session: ${frame.market_state?.session ?? 'unavailable'}. Tradability: ${frame.market_state?.tradability ?? 'unavailable'}.` };
  return { text: 'I can explain the admitted price, opening range, prior session, swings, breakout state, session, and supported capabilities. Other tasks are unavailable.' };
}

/** Resolve the price again from current evidence; never trust a command price. */
export function resolveAdmittedLevel(command: ChartCommand, frame: SpxStateFrame | null): { key: string; price: string; label: string; color: string } | null {
  if (command.command !== 'draw_admitted_level' || !frame || command.frameId !== frame.frame_id || command.asOfUtc !== frame.as_of_utc) return null;
  const values = { 'orb-high': frame.levels.orb_high, 'orb-low': frame.levels.orb_low, 'prior-high': frame.levels.prior_day?.high, 'prior-low': frame.levels.prior_day?.low };
  const price = values[command.levelKey];
  return price ? { key: `assistant-${command.levelKey}`, price, label: `Assistant · ${command.levelKey.replace('-', ' ')}`, color: '#79d2ff' } : null;
}
