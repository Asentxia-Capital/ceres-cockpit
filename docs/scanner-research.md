# Scanner and research milestone

## Implemented

The scanner uses the existing admitted SPX / 5m projection. It supports search,
structure filters, configurable columns, a page-local watch marker, display pause,
selected-instrument details, and navigation to the Desk or history review.
Change uses an admitted prior close; missing fields remain unavailable.
Pause withholds displayed market values rather than retaining a frozen quote.
The local watch marker creates no backend monitoring or saved market data.

Research provides a cursor and finite playback over admitted completed bars.
It reveals only the prefix through the cursor, with at most 20 table rows.
Selected-bar provenance includes the supplied source, ID, start, end and available
UTC times. A replacement view or history array resets and stops review.
Current structure and spot price are never projected backward onto that cursor.

The secondary-window link contains only allowlisted workspace UI parameters.
It uses `noopener noreferrer`; no market values, credentials, endpoints or
instrument identifiers pass through its URL or cross-window messages.
Each window creates its own bridge receiver and admission state. Same-origin
session cookies remain shared by normal browser behavior; a separate browser
context without authentication withholds evidence. Opening the secondary window
does not change the primary Desk viewport. Workspace navigation resets scroll.

## Admission and recovery

Scanner and Research require an authorized connected GREEN view, matching
transport/view connection generations and an unexpired local lease. An observed
socket close advances the transport generation before React can batch events.
Opening a socket or receiving a duplicate old HTTP view cannot acknowledge it;
an accepted new view must do so. Server admission and provenance checks remain.

Real views require valid UTC deadlines and a non-future view clock, bounded by
both wall and monotonic clocks. Explicit synthetic fixtures use a bounded lease
from first receipt of the immutable view key. Re-rendering, changing workspaces
or polling the same view cannot renew it. Expiry, disconnection or invalidation
withholds market values and history and stops playback. Recovery resets review.
Focus and visibility wake checks handle suspended browser timers.

These additional local lease guards apply to Scanner and Research. Existing
Desk retained-state behavior and the chart engine are unchanged.

## Unavailable and gated

This is SPX / 5m review, not a full-market scanner, backtest, strategy trial
registry or as-known-at-the-time simulation. Bar availability can follow the bar
timestamp. Bar revisions and provider publication clocks are absent from the
frontend projection; the view revision does not replace them.

There is no trial/result service in the inspected backend routes. Strategy
rules, fills, costs, walk-forward splits, calibration, exports and automated
watches remain explicitly unavailable. No predictive edge is claimed.
No dependencies, backend ingestion, real rights, credentials, live activation,
order execution or provider feeds are changed.

## Verification

The candidate passes 93 frontend tests, TypeScript, ESLint and production build.
Actual Chromium checks use only the offline backend fixture: scanner controls,
keyboard focus, history prefix/playback, independent windows, missing history,
disconnect/reconnect fencing, silent expiry with an open socket, RED invalidation,
recovery and absent-cookie authorization. Layout checks cover 390, 1024, 1280 and
1440 pixel widths. Page errors are empty. Deadline fault injection only shortens
matching snapshot/envelope metadata in the test browser.

The original 58 tests remain; 35 tests cover workspace projection, lease and
transport regression cases. The independent reviewer checks code and automated
tests; browser verification is performed by the primary session. Large-history
performance and cross-browser accessibility are not certified by these checks.
CI and PR publication require owner approval after the local review package.
