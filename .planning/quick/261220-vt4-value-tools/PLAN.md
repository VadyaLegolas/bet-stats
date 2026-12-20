# Quick task: value tools (2026-12-20)

Four features agreed in chat. "My bets" stays untouched; the "My statistics" page was dropped by the user.

1. CSV export of the paper journal and of issued production forecasts with results. Operator only, under `internal/journal/export/*`. Separator `;`, UTF-8 BOM, formula cells escaped.
2. Suspicious-edge warning: model probability minus no-vig bookmaker probability >= 0.10. Display only (scanner and fixture page); stored receipts and value policy do not change.
3. "Why this forecast" on the fixture page: stored V1/V2 adjustments (goal rates, Elo, form, venue, rest, H2H) per team.
4. Bulk odds entry in the scanner for matches of the next 7 days with an issued forecast: 1X2, optional total 2.5 and BTTS; per-row result.

Verification: unit tests per feature, typecheck, lint, browser check.
