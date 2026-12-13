# Quick: «Мои ставки» (2026-12-13)

Сделано напрямую, без агентов GSD. Дизайн: `docs/superpowers/specs/2026-12-13-bet-history-design.md`.

- Таблица `Bet` (миграция `20261213_bet_history`), API `/internal/bets`, прокси, страница `/internal/bets`, защита в шлюзе, пункт меню.
- Проверено: build, typecheck, lint (0 ошибок), `pnpm test`, `tests/integration/bets-api.test.ts`, прогон в браузере на временной базе.
- Не запускалось: Playwright e2e (в `release-accessibility.spec.ts` обновлён список меню).
