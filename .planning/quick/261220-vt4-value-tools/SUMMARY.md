---
status: complete
---

# Value tools

Done on branch `feat/value-tools`: CSV export (journal, production forecasts), suspicious-edge warning, "Why this forecast", quick odds entry on the scanner page.

Note: the scanner page now ships one client component (from `app/quick-odds`), which relaxes the Phase 15 "server-rendered, read-only" intent at the user's request. The scanner list itself is unchanged.

Verification: unit 2174 and web tests passed, typecheck and lint passed, browser check on a throwaway database copy. `verify:scanner`: 28 passed, 3 navigation-row tests fail the same way on `main` (8a604a9).
