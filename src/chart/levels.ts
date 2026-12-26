import { pointDistance } from './structure';
import type { SpxStateFrame } from '../bridge/types';

export interface OverlayToggles {
  swings: boolean;
  orb: boolean;
  noise: boolean;
  prior: boolean;
  drawings: boolean;
}

export const OVERLAYS_ON: OverlayToggles = {
  swings: true,
  orb: true,
  noise: true,
  prior: true,
  drawings: true,
};

export interface LevelLine {
  key: string;
  price: string;
  label: string;
  color: string;
  solid?: boolean;
}

/** Prices copied off the frame. A toggle that is off contributes no line. */
export function selectedLevels(frame: SpxStateFrame | null, flags: OverlayToggles): LevelLine[] {
  if (!frame) return [];
  const lines: LevelLine[] = [];
  const levels = frame.levels;
  if (flags.swings) {
    for (const swing of levels.swings) {
      lines.push({
        key: `swing-${swing.side}-${swing.value}`,
        price: swing.value,
        label: swing.side === 'high' ? 'Swing high' : 'Swing low',
        color: swing.side === 'high' ? '#ff5c74' : '#3ddc97',
      });
    }
  }
  if (flags.orb) {
    if (levels.orb_high) lines.push({ key: 'orb-high', price: levels.orb_high, label: 'ORB high', color: '#79d2ff' });
    if (levels.orb_low) lines.push({ key: 'orb-low', price: levels.orb_low, label: 'ORB low', color: '#79d2ff' });
  }
  if (flags.noise) {
    if (levels.noise_upper) lines.push({ key: 'noise-upper', price: levels.noise_upper, label: 'Noise upper', color: '#e4b15a' });
    if (levels.noise_lower) lines.push({ key: 'noise-lower', price: levels.noise_lower, label: 'Noise lower', color: '#e4b15a' });
  }
  if (flags.prior && levels.prior_day) {
    const prior = levels.prior_day;
    lines.push({ key: 'prior-open', price: prior.open, label: 'Prior open', color: '#8b97ab' });
    lines.push({ key: 'prior-high', price: prior.high, label: 'Prior high', color: '#8b97ab' });
    lines.push({ key: 'prior-low', price: prior.low, label: 'Prior low', color: '#8b97ab' });
    lines.push({ key: 'prior-close', price: prior.close, label: 'Prior close', color: '#d5deea' });
  }
  const grouped = new Map<string, LevelLine>();
  for (const line of lines) {
    const key = pointDistance(line.price, '0');
    if (key === null) continue;
    const existing = grouped.get(key);
    if (existing) {
      if (!existing.label.split(' / ').includes(line.label)) existing.label += ` / ${line.label}`;
    } else grouped.set(key, { ...line });
  }
  return [...grouped.values()];
}

export function displayPrice(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const price = Number(value);
  return Number.isFinite(price) ? price : null;
}
