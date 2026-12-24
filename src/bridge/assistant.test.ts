import { describe, expect, it } from 'vitest';
import { answerQuestion } from '../components/LeftRail';
import { frame } from './fixtures';

describe('evidence-bound assistant', () => {
  it('withholds answers without an admitted frame', () => {
    expect(answerQuestion('What is the price?', null)).toMatch(/No admitted market evidence/);
  });
  it('answers only from the supplied current frame', () => {
    expect(answerQuestion('What is the price?', frame())).toContain(frame().spx_price);
    expect(answerQuestion('What is the price?', frame({ spx_price: '5123.50' }))).toContain('5123.50');
    expect(answerQuestion('What is the price?', null)).not.toContain('5123.50');
  });
  it('states unsupported requests rather than inventing an answer', () => {
    expect(answerQuestion('Predict the next trade', frame())).toMatch(/unavailable/);
  });
});
