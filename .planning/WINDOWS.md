---
schema_version: 1
open_count: 28
waived_count: 0
fixed_count: 6
total_count: 34
last_updated: 2026-11-29T11:24:38.298Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 02 | unrun-verify | tests/integration/replay.test.ts |  | Plan 02-04 replay verification depends on previewReplay and queueReplay owned by Plan 02-07 | open |  | 2026-08-29T15:20:08.498Z |  |
| 2 | 02 | unrun-verify | tests/integration/temporal-provenance.test.ts |  | Plan 02-06 temporal provenance verification could not start because Docker Desktop was not running | open |  | 2026-08-30T05:42:22.684Z |  |
| 3 | 2 | unrun-verify | tests/integration/temporal-provenance.test.ts |  | Docker-backed temporal provenance verification could not run because Docker Desktop was unavailable and startup was cancelled | open |  | 2026-08-30T06:10:47.471Z |  |
| 4 | 02 | deviation | tests/integration/phase-01-security.test.ts | 48 | Phase 1 deny-list was narrowed because Phase 2 intentionally added results and standings ingestion | open |  | 2026-08-30T06:20:26.411Z |  |
| 5 | 03 | deviation | .planning/STATE.md |  | state.advance-plan could not parse the initial Not started plan position; state was recorded directly | open |  | 2026-09-05T19:04:48.253Z |  |
| 6 | 03 | deviation | packages/domain/src/index.ts |  | Exposed existing odds and value contracts through the domain package barrel | open |  | 2026-09-06T03:05:12.209Z |  |
| 7 | 03 | deviation | packages/domain/src/value/decision.ts |  | Narrowed value calculation input to fields retained by immutable forecast snapshots | open |  | 2026-09-06T03:05:12.636Z |  |
| 8 | 03 | deviation | tests/integration/phase-03-security.test.ts |  | Phase 3 boundary verification required correctness and concurrency repairs | open |  | 2026-09-06T08:21:44.523Z |  |
| 9 | 03 | deviation | tests/e2e/forecast-workbench.spec.ts |  | Live workbench verification required exact-pair, responsive, and production-build repairs | open |  | 2026-09-06T08:21:44.998Z |  |
| 10 | 03 | deviation | tests/integration/replay-boundary.test.ts |  | Repository-wide verification required cross-phase harness isolation repairs | open |  | 2026-09-06T08:21:45.463Z |  |
| 11 | 03 | unrun-verify | tests/integration/forecast-snapshots.test.ts |  | PostgreSQL migration and concurrent forecast revision gate unrun because Docker daemon and DATABASE_URL were unavailable | open |  | 2026-09-08T07:06:41.815Z |  |
| 12 | 03 | unrun-verify | tests/integration/manual-odds.test.ts |  | PostgreSQL manual-odds verification was not run because DATABASE_URL is unset and Docker Engine is unavailable | open |  | 2026-09-08T07:07:43.665Z |  |
| 13 | 03 | deviation | apps/web/app/fixtures/[fixtureId]/forecast-workbench.tsx |  | Kept client odds validation self-contained so direct web tests do not consume stale package build output | open |  | 2026-09-08T07:07:44.088Z |  |
| 14 | 03 | unrun-verify | tests/integration/value-receipt.test.ts |  | PostgreSQL receipt lifecycle, membership, and derived-field integration suite was not run because DATABASE_URL was unavailable | open |  | 2026-09-08T07:18:47.219Z |  |
| 15 | 03 | unrun-verify | tests/integration/phase-03-security.test.ts |  | PostgreSQL security matrix not run: DATABASE_URL unset and Docker Engine unavailable | open |  | 2026-09-08T11:15:02.661Z |  |
| 16 | 03 | unrun-verify | tests/e2e/forecast-workbench.spec.ts |  | Production-backed Chromium workbench not run: PostgreSQL environment unavailable | open |  | 2026-09-08T11:15:03.119Z |  |
| 17 | 04 | unrun-verify | tests/integration |  | Repository-wide integration command requires external shared database state; plan-owned PostgreSQL acceptance passed | open |  | 2026-09-09T03:34:56.324Z |  |
| 18 | 05 | deviation | packages/database/src/provider-routing/repository.ts |  | Canonical route hash initially included repository identity fields and was corrected during tracer verification | open |  | 2026-09-12T16:32:58.637Z |  |
| 19 | 05 | deviation | .planning/STATE.md |  | state.advance-plan could not parse the initial Not started position; plan 02 state was recorded directly | open |  | 2026-09-12T16:33:46.954Z |  |
| 20 | 06 | deviation | tests/e2e/release-journey.spec.ts |  | Aligned tracer assertions with canonical hash, fail-closed value outcome, and three retained market score facts | open |  | 2026-09-20T05:24:02.284Z |  |
| 21 | 06 | deviation | package.json |  | Used explicit pnpm workspace-root flag for the approved accessibility dependency | open |  | 2026-09-20T05:24:02.774Z |  |
| 22 | 261016-d9t | deviation | packages/database/src/results-persistence.ts |  | Plan said NormalizedResult from @bet-stats/domain; domain does not export it - imported from @bet-stats/football-data (matches provider-fixture-resolver.ts) | open |  | 2026-10-16T08:23:16.713Z |  |
| 23 | 261016-d9t | deviation | apps/api/src/app.module.ts |  | ResultsSyncService registered in app.module.ts; plan-named fixtures.module.ts does not exist in repo | open |  | 2026-10-16T08:23:17.457Z |  |
| 24 | 261016-d9t | deviation | tests/integration/replay.test.ts |  | Plan verify suite replay.test.ts fails 6 tests from pre-existing fixed-clock time-bomb (policy clock 2026-09-30 vs DB now -> ReplayPreview_consumed_after_created); identical at HEAD baseline, protected file | open |  | 2026-10-16T08:23:18.281Z |  |
| 25 | 261016-ooi | deviation | tests/unit/fixtures-sync.test.ts |  | vi.mock raw @bet-stats/* keys from plan fact 11 never intercepted the service; mock keys retargeted to package dist entry points (harness-only, documented in 261016-ooi-SUMMARY.md) | open |  | 2026-10-17T00:44:20.640Z |  |
| 26 | 261017-pyp | deviation | tests/unit/results-sync-button-ui.test.tsx |  | Plan Task 3 case (2) expected 'опубликовано 3 результатов' but must-have truth 2 requires correct Russian plural via the existing plural helper (3 -> 'результата'); delivered helper-correct string (documented in 261017-pyp-SUMMARY.md) | open |  | 2026-10-17T17:16:41.630Z |  |
| 27 | 07 | deviation | .planning/phases/07-ci-pipeline-quality-gates/deferred-items.md |  | Integration harness exits 1 from 12 pre-existing failures (replay clock-skew, stale English label tests after d44f65f, privacy RETENTION_DENIED masking) — A/B-baselined, deferred to a repair plan | open |  | 2026-10-20T17:03:38.625Z |  |
| 28 | 07 | deviation | .gitattributes |  | Line-ending renormalization deferred by 07-02: 887 tracked files (390 under .planning/) would change under the new LF rule; zero staged, full list at TEMP/gsd-0702-renormalize.txt; separate follow-up decision | open |  | 2026-10-20T21:16:28.599Z |  |
| 29 | 16 | stub | apps/api/src/modules/journal/journal.repository.ts |  | Journal read returns every row as a separate PENDING chain without settlement or corrections; resolved by plan 16-04 | fixed |  | 2026-11-28T23:08:21.924Z | 2026-11-29T01:02:55.093Z |
| 30 | 16 | stub | apps/api/src/modules/journal/journal.service.ts |  | Only a flat record is accepted and admission (supersession, fixture status, forecast kind and kickoff codes) is incomplete; resolved by plan 16-04 | fixed |  | 2026-11-28T23:08:22.992Z | 2026-11-29T01:02:56.234Z |
| 31 | 16 | stub | apps/web/app/internal/journal/journal-client.tsx |  | Minimal journal page body (chains and stake only); replaced by the full view in plan 16-05 | fixed |  | 2026-11-28T23:08:24.053Z | 2026-11-29T01:31:06.716Z |
| 32 | 16 | stub | apps/web/app/internal/journal/journal-view.tsx |  | Journal page does not render the two series or the trade history yet; plan 16-06 adds them after the entry form | fixed |  | 2026-11-29T01:31:08.003Z | 2026-11-29T03:20:21.995Z |
| 33 | 16 | unmet-truth | tests/integration/calibration-schema.test.ts | 220 | pnpm test:integration:docker is not green: 4 calibration tests time out at 5000 ms (reproduced on d5939dd) and the run exceeds the 20 minute limit | fixed |  | 2026-11-29T05:10:44.326Z | 2026-11-29T11:24:37.337Z |
| 34 | 16 | unmet-truth | tests/integration/calibration-runtime.test.ts | 106 | pnpm test:integration:docker is not green after plan 16-11: calibration-runtime reads a job snapshot before its state and gets a null returnvalue (1 failed, 895 passed) | fixed |  | 2026-11-29T10:39:56.453Z | 2026-11-29T11:24:38.298Z |

````json
[
  {
    "id": 1,
    "kind": "unrun-verify",
    "phase": "02",
    "file": "tests/integration/replay.test.ts",
    "line": null,
    "description": "Plan 02-04 replay verification depends on previewReplay and queueReplay owned by Plan 02-07",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-08-29T15:20:08.498Z",
    "resolved_at": null
  },
  {
    "id": 2,
    "kind": "unrun-verify",
    "phase": "02",
    "file": "tests/integration/temporal-provenance.test.ts",
    "line": null,
    "description": "Plan 02-06 temporal provenance verification could not start because Docker Desktop was not running",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-08-30T05:42:22.684Z",
    "resolved_at": null
  },
  {
    "id": 3,
    "kind": "unrun-verify",
    "phase": "2",
    "file": "tests/integration/temporal-provenance.test.ts",
    "line": null,
    "description": "Docker-backed temporal provenance verification could not run because Docker Desktop was unavailable and startup was cancelled",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-08-30T06:10:47.471Z",
    "resolved_at": null
  },
  {
    "id": 4,
    "kind": "deviation",
    "phase": "02",
    "file": "tests/integration/phase-01-security.test.ts",
    "line": 48,
    "description": "Phase 1 deny-list was narrowed because Phase 2 intentionally added results and standings ingestion",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-08-30T06:20:26.411Z",
    "resolved_at": null
  },
  {
    "id": 5,
    "kind": "deviation",
    "phase": "03",
    "file": ".planning/STATE.md",
    "line": null,
    "description": "state.advance-plan could not parse the initial Not started plan position; state was recorded directly",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-05T19:04:48.253Z",
    "resolved_at": null
  },
  {
    "id": 6,
    "kind": "deviation",
    "phase": "03",
    "file": "packages/domain/src/index.ts",
    "line": null,
    "description": "Exposed existing odds and value contracts through the domain package barrel",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-06T03:05:12.209Z",
    "resolved_at": null
  },
  {
    "id": 7,
    "kind": "deviation",
    "phase": "03",
    "file": "packages/domain/src/value/decision.ts",
    "line": null,
    "description": "Narrowed value calculation input to fields retained by immutable forecast snapshots",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-06T03:05:12.636Z",
    "resolved_at": null
  },
  {
    "id": 8,
    "kind": "deviation",
    "phase": "03",
    "file": "tests/integration/phase-03-security.test.ts",
    "line": null,
    "description": "Phase 3 boundary verification required correctness and concurrency repairs",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-06T08:21:44.523Z",
    "resolved_at": null
  },
  {
    "id": 9,
    "kind": "deviation",
    "phase": "03",
    "file": "tests/e2e/forecast-workbench.spec.ts",
    "line": null,
    "description": "Live workbench verification required exact-pair, responsive, and production-build repairs",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-06T08:21:44.998Z",
    "resolved_at": null
  },
  {
    "id": 10,
    "kind": "deviation",
    "phase": "03",
    "file": "tests/integration/replay-boundary.test.ts",
    "line": null,
    "description": "Repository-wide verification required cross-phase harness isolation repairs",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-06T08:21:45.463Z",
    "resolved_at": null
  },
  {
    "id": 11,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "tests/integration/forecast-snapshots.test.ts",
    "line": null,
    "description": "PostgreSQL migration and concurrent forecast revision gate unrun because Docker daemon and DATABASE_URL were unavailable",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-08T07:06:41.815Z",
    "resolved_at": null
  },
  {
    "id": 12,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "tests/integration/manual-odds.test.ts",
    "line": null,
    "description": "PostgreSQL manual-odds verification was not run because DATABASE_URL is unset and Docker Engine is unavailable",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-08T07:07:43.665Z",
    "resolved_at": null
  },
  {
    "id": 13,
    "kind": "deviation",
    "phase": "03",
    "file": "apps/web/app/fixtures/[fixtureId]/forecast-workbench.tsx",
    "line": null,
    "description": "Kept client odds validation self-contained so direct web tests do not consume stale package build output",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-08T07:07:44.088Z",
    "resolved_at": null
  },
  {
    "id": 14,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "tests/integration/value-receipt.test.ts",
    "line": null,
    "description": "PostgreSQL receipt lifecycle, membership, and derived-field integration suite was not run because DATABASE_URL was unavailable",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-08T07:18:47.219Z",
    "resolved_at": null
  },
  {
    "id": 15,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "tests/integration/phase-03-security.test.ts",
    "line": null,
    "description": "PostgreSQL security matrix not run: DATABASE_URL unset and Docker Engine unavailable",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-08T11:15:02.661Z",
    "resolved_at": null
  },
  {
    "id": 16,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "tests/e2e/forecast-workbench.spec.ts",
    "line": null,
    "description": "Production-backed Chromium workbench not run: PostgreSQL environment unavailable",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-08T11:15:03.119Z",
    "resolved_at": null
  },
  {
    "id": 17,
    "kind": "unrun-verify",
    "phase": "04",
    "file": "tests/integration",
    "line": null,
    "description": "Repository-wide integration command requires external shared database state; plan-owned PostgreSQL acceptance passed",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-09T03:34:56.324Z",
    "resolved_at": null
  },
  {
    "id": 18,
    "kind": "deviation",
    "phase": "05",
    "file": "packages/database/src/provider-routing/repository.ts",
    "line": null,
    "description": "Canonical route hash initially included repository identity fields and was corrected during tracer verification",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-12T16:32:58.637Z",
    "resolved_at": null
  },
  {
    "id": 19,
    "kind": "deviation",
    "phase": "05",
    "file": ".planning/STATE.md",
    "line": null,
    "description": "state.advance-plan could not parse the initial Not started position; plan 02 state was recorded directly",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-12T16:33:46.954Z",
    "resolved_at": null
  },
  {
    "id": 20,
    "kind": "deviation",
    "phase": "06",
    "file": "tests/e2e/release-journey.spec.ts",
    "line": null,
    "description": "Aligned tracer assertions with canonical hash, fail-closed value outcome, and three retained market score facts",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-20T05:24:02.284Z",
    "resolved_at": null
  },
  {
    "id": 21,
    "kind": "deviation",
    "phase": "06",
    "file": "package.json",
    "line": null,
    "description": "Used explicit pnpm workspace-root flag for the approved accessibility dependency",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-09-20T05:24:02.774Z",
    "resolved_at": null
  },
  {
    "id": 22,
    "kind": "deviation",
    "phase": "261016-d9t",
    "file": "packages/database/src/results-persistence.ts",
    "line": null,
    "description": "Plan said NormalizedResult from @bet-stats/domain; domain does not export it - imported from @bet-stats/football-data (matches provider-fixture-resolver.ts)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-16T08:23:16.713Z",
    "resolved_at": null
  },
  {
    "id": 23,
    "kind": "deviation",
    "phase": "261016-d9t",
    "file": "apps/api/src/app.module.ts",
    "line": null,
    "description": "ResultsSyncService registered in app.module.ts; plan-named fixtures.module.ts does not exist in repo",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-16T08:23:17.457Z",
    "resolved_at": null
  },
  {
    "id": 24,
    "kind": "deviation",
    "phase": "261016-d9t",
    "file": "tests/integration/replay.test.ts",
    "line": null,
    "description": "Plan verify suite replay.test.ts fails 6 tests from pre-existing fixed-clock time-bomb (policy clock 2026-09-30 vs DB now -> ReplayPreview_consumed_after_created); identical at HEAD baseline, protected file",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-16T08:23:18.281Z",
    "resolved_at": null
  },
  {
    "id": 25,
    "kind": "deviation",
    "phase": "261016-ooi",
    "file": "tests/unit/fixtures-sync.test.ts",
    "line": null,
    "description": "vi.mock raw @bet-stats/* keys from plan fact 11 never intercepted the service; mock keys retargeted to package dist entry points (harness-only, documented in 261016-ooi-SUMMARY.md)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-17T00:44:20.640Z",
    "resolved_at": null
  },
  {
    "id": 26,
    "kind": "deviation",
    "phase": "261017-pyp",
    "file": "tests/unit/results-sync-button-ui.test.tsx",
    "line": null,
    "description": "Plan Task 3 case (2) expected 'опубликовано 3 результатов' but must-have truth 2 requires correct Russian plural via the existing plural helper (3 -> 'результата'); delivered helper-correct string (documented in 261017-pyp-SUMMARY.md)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-17T17:16:41.630Z",
    "resolved_at": null
  },
  {
    "id": 27,
    "kind": "deviation",
    "phase": "07",
    "file": ".planning/phases/07-ci-pipeline-quality-gates/deferred-items.md",
    "line": null,
    "description": "Integration harness exits 1 from 12 pre-existing failures (replay clock-skew, stale English label tests after d44f65f, privacy RETENTION_DENIED masking) — A/B-baselined, deferred to a repair plan",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-20T17:03:38.625Z",
    "resolved_at": null,
    "milestone": "v1.1"
  },
  {
    "id": 28,
    "kind": "deviation",
    "phase": "07",
    "file": ".gitattributes",
    "line": null,
    "description": "Line-ending renormalization deferred by 07-02: 887 tracked files (390 under .planning/) would change under the new LF rule; zero staged, full list at TEMP/gsd-0702-renormalize.txt; separate follow-up decision",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-10-20T21:16:28.599Z",
    "resolved_at": null,
    "milestone": "v1.1"
  },
  {
    "id": 29,
    "kind": "stub",
    "phase": "16",
    "file": "apps/api/src/modules/journal/journal.repository.ts",
    "line": null,
    "description": "Journal read returns every row as a separate PENDING chain without settlement or corrections; resolved by plan 16-04",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-28T23:08:21.924Z",
    "resolved_at": "2026-11-29T01:02:55.093Z",
    "milestone": "v1.1"
  },
  {
    "id": 30,
    "kind": "stub",
    "phase": "16",
    "file": "apps/api/src/modules/journal/journal.service.ts",
    "line": null,
    "description": "Only a flat record is accepted and admission (supersession, fixture status, forecast kind and kickoff codes) is incomplete; resolved by plan 16-04",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-28T23:08:22.992Z",
    "resolved_at": "2026-11-29T01:02:56.234Z",
    "milestone": "v1.1"
  },
  {
    "id": 31,
    "kind": "stub",
    "phase": "16",
    "file": "apps/web/app/internal/journal/journal-client.tsx",
    "line": null,
    "description": "Minimal journal page body (chains and stake only); replaced by the full view in plan 16-05",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-28T23:08:24.053Z",
    "resolved_at": "2026-11-29T01:31:06.716Z",
    "milestone": "v1.1"
  },
  {
    "id": 32,
    "kind": "stub",
    "phase": "16",
    "file": "apps/web/app/internal/journal/journal-view.tsx",
    "line": null,
    "description": "Journal page does not render the two series or the trade history yet; plan 16-06 adds them after the entry form",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-29T01:31:08.003Z",
    "resolved_at": "2026-11-29T03:20:21.995Z",
    "milestone": "v1.1"
  },
  {
    "id": 33,
    "kind": "unmet-truth",
    "phase": "16",
    "file": "tests/integration/calibration-schema.test.ts",
    "line": 220,
    "description": "pnpm test:integration:docker is not green: 4 calibration tests time out at 5000 ms (reproduced on d5939dd) and the run exceeds the 20 minute limit",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-29T05:10:44.326Z",
    "resolved_at": "2026-11-29T11:24:37.337Z",
    "milestone": "v1.1"
  },
  {
    "id": 34,
    "kind": "unmet-truth",
    "phase": "16",
    "file": "tests/integration/calibration-runtime.test.ts",
    "line": 106,
    "description": "pnpm test:integration:docker is not green after plan 16-11: calibration-runtime reads a job snapshot before its state and gets a null returnvalue (1 failed, 895 passed)",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-29T10:39:56.453Z",
    "resolved_at": "2026-11-29T11:24:38.298Z",
    "milestone": "v1.1"
  }
]
````
