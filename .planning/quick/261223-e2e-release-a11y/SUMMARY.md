# Release e2e: methodology history count and scrollable tables

- `tests/e2e/methodology.spec.ts`: dropped the hard-coded 8. The page is compared with `MODEL_CARD.changeHistory`; the exact version list (10 entries) is pinned in `tests/unit/model-card.test.ts`.
- `estimates-section.tsx`: the scrollable table is a named region reachable by keyboard (axe `scrollable-region-focusable` at 320 px).
- `forecast-why.tsx`: same change; axe did not flag it because the table still fits at 320 px.
