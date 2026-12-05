---
quick_id: 261205-bov
slug: fixture-status-stays-stale-after-results
date: 2026-12-05
---

# Fixture status stays stale after results sync

## Root cause

`Fixture.status` mirrors the last schedule sync (default window today..+7 days), so past matches are not re-read. `persistResultsInTransaction` stored `ResultVersion` rows without touching the status. The model comparison cohort filtered on `status: "FINISHED"` and lost played matches.

## Decision (user, 2026-12-05)

Variant C: read "played" from results in the backtest, and keep the status correct on write.

## Task

- files: `packages/database/src/results-persistence.ts`, `packages/database/src/index.ts`, `workers/data-sync/src/jobs/fixtures.ts`, `workers/data-sync/src/jobs/model-comparison.ts`, `apps/api/src/modules/fixtures/fixtures-sync.service.ts`, `tests/integration/fixture-status-after-results.test.ts`, `tests/unit/fixtures-sync.test.ts`
- action:
  - result persistence locks the fixture row and sets `FINISHED`, also for a repeated observation
  - both schedule writers keep `FINISHED` while the latest result is `FINISHED`, under the same row lock
  - the comparison cohort selects fixtures that have any result; eligibility stays with the result graph at `evaluationAsOf`
- verify: failing tests first, then `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm test:integration:docker`
- done: all pass; the working database is not modified; no strength model metrics are computed
