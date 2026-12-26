# Chart-first Owner Desk handoff

- Owner mode opens on the Vela chart. Scanner and Research open in the context dock and keep the chart mounted.
- The dock reuses the existing local watchlist and comparison work. Transport and market status display independently.
- Chromium verified synthetic closed startup, split charts, keyboard focus, feed loss and session recovery, and two mobile sizes.
- All 141 frontend tests and four Owner backend tests passed. Typecheck, lint, both build modes, and the existing launcher's PowerShell syntax passed.
- Milestone 2 follows the verified merge. The existing launcher and activation gates are intact, and the live Moomoo session was outside this test.

# SPX-only projection handoff

- Scope: unavailable optional options stay absent; real refusals stay closed.
- Files: bridge/v2.ts and bridge/v2.test.ts; Desk behavior otherwise unchanged.
- Verified: 99 tests, typecheck, lint and build; synthetic browser evidence.
- Safety: no provider, rights, execution or production quality changes.
- Next: gated owner review with the matching backend; no push or activation.

## Owner Desk glance card handoff

- The card prioritizes the committed setup, last completed 5m move, invalidation, and next structural level in normal and Focus Mode.
- Hover, keyboard focus, or tap the level buttons to see the reason, evidence time, and rule. Clicking or tapping pins the detail.
- The default chart uses setup levels. More levels adds verified references. Stale, failed, or refused setups clear their actionable lines.
- A current quote can preview an edge test. A held retest or failed breakout uses committed bars.
- Review the synthetic Chromium screenshots before approving the paired Milestone 1 PRs. Live activation is gated and orders are disabled.

## Milestone 2 Desk context handoff

- Open **Regime & calendar** in the Owner Desk or Focus Mode for VIX ratios, the cash-SPX opening gap, and U.S. macro releases.
- Ratios clear on expiry or verified-view invalidation. The gap also requires matched SPX 5m evidence from the current cash session.
- `src/marketDesk/macroSchedule.json` mirrors the observed public Fed/BLS schedule in epoch milliseconds. The revision and observation date are visible.
- Missing or unverified market inputs read **Unavailable**. The public calendar stays visible independently of the market feed.
- The staged UI is ready for review. Live activation, strategy eligibility, and order execution are gated.
