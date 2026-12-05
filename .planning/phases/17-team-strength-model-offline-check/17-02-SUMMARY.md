---
phase: 17-team-strength-model-offline-check
plan: 02
status: complete
requirements-completed: [STRENGTH-02]
---

# 17-02: модель сил команд

- `packages/domain/src/strength/`: `fitStrength` (демпфированный Ньютон с разложением Холецкого), `newcomerPrior`, `predictGoals`.
- Доступ только через подпуть `@bet-stats/domain/strength`; `src/index.ts` не менялся.
- `strength-isolation` проверяет, что продуктовый код модуль не импортирует и версий модели по-прежнему две.
- Проверки: тесты `strength-*` (29), typecheck и lint домена. Тесты модели до реализации падали (модуля не было).
