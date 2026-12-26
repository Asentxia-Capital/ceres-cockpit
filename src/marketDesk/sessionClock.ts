import { SESSION_ZONE } from './protocol';

// NYSE cash calendar and Cboe US options RTH holiday calendar, checked 2026-12-26.
// https://www.nyse.com/trade/hours-calendars
// https://www.cboe.com/about/hours/us-options/
// https://www.cboe.com/tradable-products/sp-500/spx-options/spx-specifications/
const COVERAGE_START = '2026-12-21';
const COVERAGE_END = '2027-12-31';
const CASH_AND_OPTIONS_CLOSED = new Set([
  '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26',
  '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
const CASH_AND_EXPIRING_SPXW_EARLY = new Set(['2026-12-24', '2027-11-26']);

const NY_CLOCK = new Intl.DateTimeFormat('en-CA', {
  timeZone: SESSION_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const NY_LABEL = new Intl.DateTimeFormat('en-US', {
  timeZone: SESSION_ZONE, hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const NY_DAY = new Intl.DateTimeFormat('en-US', { timeZone: SESSION_ZONE, weekday: 'short', month: 'short', day: 'numeric' });
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function localParts(ms: number) {
  const parts = Object.fromEntries(NY_CLOCK.formatToParts(ms).map(part => [part.type, Number(part.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second };
}

function fromLocal(day: number, hour: number, minute: number) {
  const wanted = day + (hour * 60 + minute) * MINUTE_MS;
  // These published daytime boundaries never fall inside a DST gap or fold.
  const actual = localParts(wanted);
  const clockAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
  return wanted + (wanted - clockAsUtc);
}

function schedule(day: number) {
  const date = new Date(day).toISOString().slice(0, 10);
  if (date < COVERAGE_START || date > COVERAGE_END) return null;
  const weekday = new Date(day).getUTCDay();
  if (weekday === 0 || weekday === 6 || CASH_AND_OPTIONS_CLOSED.has(date)) return { closed: true } as const;
  const early = CASH_AND_EXPIRING_SPXW_EARLY.has(date);
  return {
    closed: false,
    early,
    cashOpen: fromLocal(day, 9, 30),
    cashClose: fromLocal(day, early ? 13 : 16, 0),
    spxwCutoff: fromLocal(day, early ? 13 : 16, 0),
  } as const;
}

export function sessionClock(now: number) {
  const stamp = localParts(now);
  const day = Date.UTC(stamp.year, stamp.month - 1, stamp.day);
  const today = schedule(day);
  if (!today) return { phase: 'Calendar unavailable', next: null, today: null };
  if (!today.closed && now < today.cashOpen) {
    return { phase: 'Market Closed', next: { label: 'Cash open', at: today.cashOpen }, today };
  }
  if (!today.closed && now < today.cashClose) {
    return { phase: today.early ? 'Cash RTH · Half-day' : 'Cash RTH',
      next: { label: 'Cash close', at: today.cashClose }, today };
  }
  for (let offset = 1; offset <= 7; offset++) {
    const dayAhead = schedule(day + offset * DAY_MS);
    if (dayAhead && !dayAhead.closed) {
      return { phase: 'Market Closed', next: { label: 'Cash open', at: dayAhead.cashOpen }, today };
    }
  }
  return { phase: 'Market Closed', next: null, today };
}

export function clockLabel(at: number) { return NY_LABEL.format(at); }
export function deadlineDate(at: number) { return NY_DAY.format(at); }

export function timeUntil(now: number, at: number) {
  const minutes = Math.max(0, Math.ceil((at - now) / MINUTE_MS));
  if (minutes >= 24 * 60) return `${Math.floor(minutes / (24 * 60))}d ${Math.floor(minutes / 60) % 24}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}
