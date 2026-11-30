# Phase 17: Context

Канонический дизайн, одобренный пользователем 2026-11-30:
`docs/superpowers/specs/2026-11-30-strength-model-design.md`. Все его разделы — зафиксированные решения. Здесь только то, что уточнено при планировании.

## Факты из кода, которые обязан повторить прогон базовых моделей

- `workers/data-sync/src/jobs/evidence-rebuild.ts` вызывает `buildTeamEvidence` без `opponentId`, поэтому в продукте `h2h` пуст. Прогон V1/V2 тоже не передаёт `opponentId`.
- ρ в V2 (`packages/database/src/dixon-coles-repository.ts`): окно 730 дней; оценка по лиге от 150 строк, иначе общая от 300, иначе 0. Строки — λ уже выданных прогнозов и фактические счета.
- `buildScoreMatrix`, `scoreCategoricalForecast`, `estimateDixonColesRho` переиспользуются без изменений.

## Данные openfootball

- Закреплённый коммит `e6744429ee395bc86f247348c6184bb08d4eb361`.
- Формы счёта: `{"ft":[h,a]}`; массив `[0,0]` (ничьи 0:0 в 2025-26); `{}` и отменённые матчи без счёта.
- Названия клубов меняются между сезонами (en.1: 42 названия за 2018-19…2025-26).

## Структура

- Подгонка и прогноз: `packages/domain/src/strength/`, доступ только через подпуть `@bet-stats/domain/strength`; из `src/index.ts` не экспортируется.
- Опыт: `scripts/strength-experiment/*.ts`, запуск `node` (Node 24 исполняет TypeScript без сборки: без `enum`, импорты с расширением `.ts`).
- Тесты: `tests/unit/strength-*.test.ts`.
