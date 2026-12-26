import type { SpxStateFrame } from '../bridge/types';
import { macroContext, readMarketContext } from '../marketDesk/marketContext';
import { SESSION_ZONE } from '../marketDesk/protocol';
import { clockLabel, deadlineDate } from '../marketDesk/sessionClock';

const ratio = (value: number | null) => value === null ? 'Unavailable' : `${value.toFixed(3)}×`;
const percent = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const observedDate = new Intl.DateTimeFormat('en-US', { timeZone: SESSION_ZONE, dateStyle: 'medium' });

export function OwnerMarketContext({ frame, gapFrame, now }: { frame: SpxStateFrame | null; gapFrame: SpxStateFrame | null; now: number }) {
  const inputs = readMarketContext(frame, gapFrame, now);
  const calendar = macroContext(now);
  const events = calendar ? [...calendar.today, ...(calendar.next ? [calendar.next] : [])] : [];
  return <details className="owner-market-context">
    <summary>Regime &amp; calendar</summary>
    <section className="owner-session-disclosure owner-market-disclosure" aria-label="Regime inputs and macro calendar">
      <dl className="readout" aria-label="Verified market inputs">
        <div><dt>VIX1D / VIX</dt><dd className="num">{ratio(inputs.vix1d)}</dd></div>
        <div><dt>VIX9D / VIX</dt><dd className="num">{ratio(inputs.vix9d)}</dd></div>
        <div><dt>Cash SPX opening gap</dt><dd className="num">{inputs.gap === null ? 'Unavailable' : `${percent.format(inputs.gap)}%`}</dd></div>
      </dl>
      {(inputs.vix1d === null || inputs.vix9d === null) && <p>VIX ratios need fresh, synchronized, verified index levels.</p>}
      {inputs.gap === null && <p>The gap needs the matched SPX 5m tape, including the first completed cash bar and prior cash close.</p>}
      <strong>U.S. macro calendar</strong>
      {!calendar ? <p>Calendar evidence unavailable at this time.</p> : <>
        {!calendar.covered ? <p>Today is outside this calendar’s coverage.</p> : calendar.today.length === 0 && <p>No FOMC, CPI or NFP release scheduled today.</p>}
        {events.map(event => <div className="owner-macro-event" key={event.id}>
          <span>{calendar.today.includes(event) ? 'Today' : 'Next'} · {event.kind}</span>
          <a href={event.sourceUrl} target="_blank" rel="noreferrer" aria-label={`${event.kind} official schedule`}>
            {deadlineDate(event.scheduledMs)} · {clockLabel(event.scheduledMs)}
          </a>
        </div>)}
        <small>Schedule snapshot observed {observedDate.format(calendar.observedMs)}. Strategy eligibility is withheld.</small>
      </>}
    </section>
  </details>;
}
