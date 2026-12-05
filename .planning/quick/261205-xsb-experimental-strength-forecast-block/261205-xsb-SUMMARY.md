---
quick_id: 261205-xsb
slug: experimental-strength-forecast-block
date: 2026-12-05
status: complete
commit: 29570dd
---

# Summary

## Change

- `run.ts upcoming --out <file>` writes only the JSON report.
- The data-sync worker runs it as a child process (off unless `STRENGTH_FORECASTS_ENABLED=true`).
- `GET /fixtures/:fixtureId/experimental-forecast` reads the file and one fixture; it writes nothing.
- The match page shows a separate section with a failed-holdout disclaimer.
- Review fix: an invalid refresh interval no longer breaks the worker start.

## Verification

- `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration:docker`: see the pull request.
- Not done: a run against the working database and a look at a real match page (needs the user's consent).
- No strength model metric was computed; tests use synthetic data.

## Deferred review findings

- A postponed match whose old date has passed says "match started"; no numbers are shown.
- A killed run or failed rename can leave `latest.json.<pid>.tmp` behind.
- Child failures without a `STRENGTH_` code are logged as `UNKNOWN`.
- The match page loads the block sequentially.
- With the worker job off, every match page shows the section as unavailable.
