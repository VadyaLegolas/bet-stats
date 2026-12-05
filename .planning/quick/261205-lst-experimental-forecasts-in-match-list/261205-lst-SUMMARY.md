---
quick_id: 261205-lst
slug: experimental-forecasts-in-match-list
date: 2026-12-05
status: complete
commit: 05dae8f
---

# Experimental forecasts in the match list

- `GET /experimental-forecasts` serves 1X2 for the fixtures named in the worker's file; one file read, one fixture
  query, the same rules as the match page block.
- The list row shows a second, muted, captioned bar; one warning stands above the list.

## Verification

- New tests failed before the change.
- `pnpm build`, `pnpm typecheck`, `pnpm lint` (0 errors, 9 earlier web warnings), `pnpm test` (2117 + 619) pass.
- The page was looked at against a stub API with synthetic data, wide and narrow.
- Not run: integration and E2E tests; the working database; the user's running application.
- No strength model metric was computed.
