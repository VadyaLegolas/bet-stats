# Quick Task: live-match-badge + odds comma/dot normalization + timezone-aware live window

## Goal
1. Keep in-progress (LIVE) matches on the fixtures page with a red LIVE badge; remove them only after FINISHED. LIVE matches older than 4h (user local time) removed.
2. Allow bookmaker odds entry with both dot (.) and comma (,) as decimal separator, auto-normalizing to dot.
3. 4-hour LIVE window calculated by user's local timezone, not server UTC.

## Changes

### 1. Backend (`apps/api/src/modules/fixtures/fixtures.service.ts`):
   - `LIVE_STATUSES = ["LIVE", "IN_PLAY", "PAUSED"]`, `TERMINAL_STATUSES = ["FINISHED", "CANCELLED", "POSTPONED"]`
   - `LIVE_MAX_AGE_MS = 4h`: LIVE match older than 4h removed from list
   - WHERE: `kickoffUtc` in range OR (`status IN LIVE_STATUSES` AND `updatedAt >= now - 4h`), excluding terminal
   - `nowInTimezone(timezone?)`: computes current moment in user's timezone as UTC-Date for correct comparison with `updatedAt` in DB

### 2. Backend controller (`apps/api/src/modules/fixtures/fixtures.controller.ts`):
   - Accepts `@Query("timezone") timezone?: string` and passes to service

### 3. Frontend — fixtures list (`apps/web/app/fixtures/page.tsx` + `status-labels.ts`):
   - Passes `Intl.DateTimeFormat().resolvedOptions().timeZone` as `timezone` query param
   - `isLiveStatus()` helper, red LIVE pill badge

### 4. Frontend — odds entry (`apps/web/app/fixtures/[fixtureId]/forecast-workbench.tsx`):
   - `CLIENT_DECIMAL_ODDS_PATTERN` accepts both `.` and `,`: `/^(?:0|[1-9]\d*)(?:[.,]\d+)?$/`
   - `canonicalizeClientOdds` normalizes `,` → `.` before validation/splitting
   - Input `onChange` auto-replaces `,` with `.` as the user types

## Verification
- `pnpm typecheck` passes for `@bet-stats/web` and `@bet-stats/api`
- `pnpm test` (web): 82/82 passed

## Status
complete
