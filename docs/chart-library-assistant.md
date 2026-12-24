# Staged chart library and evidence-bound assistant

This milestone completes the next frontend slice of the approved cockpit plan.
It reuses the installed Vela 0.11.2 engine and the admitted bridge view. No
provider, backend, authorization, schema, dependency or execution path changes.

## Implemented

- Searchable indicator catalog with native-support and verified-history gates.
  EMA and SMA remain price-only visual previews, including any assembled tail;
  neither is presented as a verified signal. Periods are whole numbers 2–250,
  with enough completed verified bars and an eight-preview limit.
- Existing previews support period edits, hide/show and removal. Native legend
  visibility, removal and input changes synchronize with the library. Safety
  pauses do not overwrite the user's visibility choice.
- Searchable native manual tools: horizontal level, trend line, rectangle zone
  and text. Text uses Vela's inline editor: Ctrl+Enter finishes. Manual objects
  have bounded color, width, label and lock settings, plus removal and native
  undo/redo. Nothing is serialized to browser storage.
- Local plain-language answers cover current price, opening range, prior OHLC,
  confirmed swings, breakout state, session and available capabilities. This is
  local intent routing, not a general language model, predictive model or MCP
  connection. Unsupported tasks are stated explicitly.
- Requests such as "Draw ORB high" produce an explicit action proposal. Drawing
  requires a second button click and current verified history. The chart checks
  the frame ID and as-of identity, then resolves the level from the current frame;
  a supplied arbitrary price cannot become an admitted annotation.
- Assistant annotations use the evidence overlay layer, outside native drawing
  undo. Invalidation and chart replacement purge them; recovery cannot revive
  the old annotation. Clearing assistant annotations preserves manual objects.
- Library Escape/Close returns focus to its trigger. Removal restores trigger
  focus; settings remain mounted through application so keyboard focus survives.

## Explicitly unavailable

RSI remains staged until verified in this chart path. VWAP and volume require
verified volume/session contracts. Other indicators, arbitrary assistant drawing
coordinates, retest/trend classification, predictions, calibrated probabilities,
orders and live activation are not supplied by this milestone. The staged catalog
is intentionally narrower than everything the rendering engine can discover.

Existing SPX/5m data support is unchanged. No new instruments, synthetic
aggregations, provider activation or inferred real-market entitlement is added.
Manual drawing preferences do not authorize data or bypass admission.

## Verification

- 58 frontend regression tests pass, including 19 added capability and assistant
  regressions. TypeScript, ESLint and production build pass. Installed top-level
  package versions match the unchanged lockfile.
- Actual Chromium/software WebGL, using only synthetic backend fixtures, passed
  initial empty history, an actually received injected HTTP 503, recovery, native
  indicator preference retention, settings and removal, assistant annotation
  identity, manual style/label/lock edits and native undo/redo.
- Every advertised drawing tool passed placement, label editing and removal.
  Text entry used the real native editor. Trigger focus after removal passed.
- RED invalidation removed assistant evidence, and recovery plus native undo did
  not revive it. Crosshair OHLC, pan and price-axis stretching passed.
- Library bounds and page overflow passed at widths 1440, 1280, 1024 and 390.
  No uncaught page errors occurred. The injected 503 was intentional fault input.
- Independent review found no blocking defect and independently passed all 58
  tests, TypeScript and ESLint. The reviewer inspected browser results; browser
  execution and screenshot inspection were performed by the primary session.
- Backend code is unchanged. Its merged main 3efa56421607b7a0204f345786fc22a411ae6a7c
  has successful push CI and CodeQL; its full suite was not rerun for this
  frontend-only slice. New frontend GitHub CI awaits approved publication.

## Limits

This verifies a small synthetic scene in Chromium/software WebGL. It does not
certify production p95 latency, large histories, memory limits, other browser
engines or complete WCAG compliance. Native gesture tests exercise performance
at fixture scale only. Manual objects are session-local and are discarded when
admission purges/replaces the chart. No drawing persistence is claimed.

Live market-data admission remains gated by the separately reviewed session,
usage-rights, cash-calendar, timestamp, provenance, Sentinel and Final Verifier
requirements. The frontend cannot grant those rights.

## Review artifacts and publication gate

The owner-facing approval package, exact patch, preservation receipt, browser
JSON and a 1280px screenshot are in the CERES/work directory outside this repo.
The isolated candidate uses per-package links to installed dependencies with
local caches; direct Node tool entrypoints were used. Published CI installs
locked dependencies normally with npm ci. No package or lockfile is changed.

No commit, push, PR or merge is part of this approval candidate. Owner approval
is required before publishing it; require green CI and verify its merge before
starting another milestone.
