---
quick_id: 261205-bov
slug: fixture-status-stays-stale-after-results
date: 2026-12-05
status: complete
commit: 3485894
---

# Summary

## Change (variant C)

- `persistResultsInTransaction` locks the fixture row and sets `FINISHED`, also when the observation is repeated.
- `resolveScheduleStatusInTransaction` is used by both schedule writers: `FINISHED` stays while the latest result is `FINISHED`; the kickoff still follows the provider.
- `listComparisonFixtures` selects fixtures that have a result; eligibility stays with the result graph at `evaluationAsOf`.

## Verification

- Before the fix: 6 of 7 new integration tests and 1 new unit test failed.
- After: `pnpm build`, `pnpm typecheck`, `pnpm lint` (0 errors, 9 existing web warnings), `pnpm test` (111 + 17 files) pass.
- `pnpm test:integration:docker`: 96 files, 1018 tests pass.
- No strength model metrics were computed.

## Known limits

- Result persistence now row-locks fixtures. A replay fixture publish and a result publish over the same fixtures in opposite order could deadlock; PostgreSQL would abort one transaction. Not observed in tests.
- A comparison re-run over an old window can now include more matches than before.

## Existing rows (not applied)

Read-only count on the working database, 2026-12-05: 218 rows would change (175 top-five, 43 Champions League; 191 `SCHEDULED`, 27 `IN_PLAY`).
Applying this needs the user's separate approval, preferably after the new code is running:

```sql
UPDATE "Fixture" f SET status = 'FINISHED', "updatedAt" = (now() AT TIME ZONE 'UTC')
WHERE f.status <> 'FINISHED'
  AND (SELECT r.status FROM "ResultVersion" r WHERE r."fixtureId" = f.id ORDER BY r.revision DESC LIMIT 1) = 'FINISHED';
```
