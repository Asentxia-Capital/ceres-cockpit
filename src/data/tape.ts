export type TapeKind = 'sweep' | 'golden' | 'block' | 'dark' | 'halt' | 'headline';

export interface TapeItem {
  id: string;
  ts: number;
  symbol: string;
  kind: TapeKind;
  text: string;
  side?: 'C' | 'P';
  premium?: number;
}

export const TAPE_KINDS: { id: TapeKind; label: string }[] = [
  { id: 'sweep', label: 'Sweeps' },
  { id: 'golden', label: 'Golden' },
  { id: 'block', label: 'Blocks' },
  { id: 'dark', label: 'Dark pool' },
  { id: 'halt', label: 'Halts' },
  { id: 'headline', label: 'Headlines' },
];
