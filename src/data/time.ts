export const ET = 'America/New_York';
export const MST = 'America/Denver';

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: string;
}

const partFormatters = new Map<string, Intl.DateTimeFormat>();
const clockFormatters = new Map<string, Intl.DateTimeFormat>();

function partFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = partFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    partFormatters.set(timeZone, fmt);
  }
  return fmt;
}

export function zonedParts(ms: number, timeZone: string): ZonedParts {
  const bag: Record<string, string> = {};
  for (const part of partFormatter(timeZone).formatToParts(new Date(ms))) bag[part.type] = part.value;
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    second: Number(bag.second),
    weekday: bag.weekday ?? '',
  };
}

function zoneOffset(ms: number, timeZone: string): number {
  const p = zonedParts(ms, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
}

export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const guess = utc - zoneOffset(utc, timeZone);
  return utc - zoneOffset(guess, timeZone);
}

export function etDateKey(ms: number): string {
  const p = zonedParts(ms, ET);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** UTC ms of midnight in America/New_York for the ET date that contains `ms`. */
export function etDayStart(ms: number): number {
  const p = zonedParts(ms, ET);
  return zonedToUtc(p.year, p.month, p.day, 0, 0, ET);
}

export function inRegular(ms: number): boolean {
  const p = zonedParts(ms, ET);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const mins = p.hour * 60 + p.minute;
  return mins >= 9 * 60 + 30 && mins < 16 * 60;
}

export function inExtended(ms: number): boolean {
  const p = zonedParts(ms, ET);
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const mins = p.hour * 60 + p.minute;
  return mins >= 4 * 60 && mins < 20 * 60;
}

export function formatMst(ms: number): string {
  let fmt = clockFormatters.get(MST);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: MST,
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    clockFormatters.set(MST, fmt);
  }
  return fmt.format(ms);
}

export interface MstSession {
  phase: 'pre' | 'open' | 'closed';
  clock: string;
  window: string;
  countdown: string;
}

function minsOf(ms: number): { weekday: string; mins: number } {
  const p = zonedParts(ms, MST);
  return { weekday: p.weekday, mins: p.hour * 60 + p.minute };
}

function span(mins: number): string {
  const sign = mins < 0 ? -1 : 1;
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const body = h > 0 ? `${h}h ${m}m` : `${m}m`;
  return sign < 0 ? body : body;
}

export function mstSession(ms: number): MstSession {
  const clock = formatMst(ms);
  const window = 'Cash 7:30 AM – 2:00 PM MST';
  const { weekday, mins } = minsOf(ms);
  const open = 7 * 60 + 30;
  const close = 14 * 60;
  if (weekday === 'Sat' || weekday === 'Sun') {
    return { phase: 'closed', clock, window, countdown: 'Weekend · advisory clock only' };
  }
  if (mins < open) {
    return { phase: 'pre', clock, window, countdown: `Opens in ${span(open - mins)}` };
  }
  if (mins < close) {
    return { phase: 'open', clock, window, countdown: `Closeout in ${span(close - mins)}` };
  }
  return {
    phase: 'closed',
    clock,
    window,
    countdown: `Closeout passed ${span(mins - close)} ago`,
  };
}

export function expiryLabel(ms: number): string {
  const p = zonedParts(ms, ET);
  return `${p.month}/${p.day}`;
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}
