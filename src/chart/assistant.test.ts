import { describe, expect, it } from 'vitest';
import { frame } from '../bridge/fixtures';
import { assistantReply, resolveAdmittedLevel } from './assistant';

describe('assistant proposals use the current admitted evidence', () => {
  it('proposes a level without performing a drawing or inventing coordinates', () => {
    const current = frame();
    const reply = assistantReply('Please draw ORB high', current);
    expect(reply.text).toContain(current.levels.orb_high);
    expect(reply.action?.command).toBe('draw_admitted_level');
    expect(resolveAdmittedLevel(reply.action!, current)?.price).toBe(current.levels.orb_high);
  });
  it('refuses a proposal after invalidation or evidence identity changes', () => {
    const current = frame(), action = assistantReply('Draw ORB low', current).action!;
    expect(resolveAdmittedLevel(action, null)).toBeNull();
    expect(resolveAdmittedLevel(action, frame({ frame_id: 'new-frame' }))).toBeNull();
    expect(resolveAdmittedLevel(action, frame({ as_of_utc: '9999999999999999999' }))).toBeNull();
    expect(assistantReply('Draw ORB high', null).action).toBeUndefined();
  });
  it('does not take a price from the question or legacy JSON command', () => {
    expect(assistantReply('Draw ORB high at 999999', frame()).action).toBeUndefined();
    expect(resolveAdmittedLevel({command:'draw_level',price:'999999'}, frame())).toBeNull();
  });
  it('cannot propose missing values or execution alongside a supported task', () => {
    const current = frame();
    expect(assistantReply('Draw prior high', frame({ levels: { ...current.levels, prior_day: null } })).action).toBeUndefined();
    expect(assistantReply('Draw ORB high and buy now', current).text).toMatch(/unavailable/);
    expect(assistantReply('What is the trend or retest?', current).text).toMatch(/unavailable/);
  });
  it('answers recompute from the supplied view rather than retaining an earlier price', () => {
    const old = assistantReply('What is the price?', frame({spx_price:'100'}));
    expect(old.text).toContain('100');
    expect(assistantReply('What is the price?', null).text).not.toContain('100');
    expect(assistantReply('What is the price?', frame({spx_price:'200'})).text).toContain('200');
  });
});
