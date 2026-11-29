---
phase: 16-paper-trading-journal
plan: 11
subsystem: testing
tags: [vitest, integration-gate, docker, calibration, bullmq, race-condition, gap-closure]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-10: исправление WR-01 (сохранённое время начала и история расписания)"
provides:
  - явный тайм-аут 120 000 мс у четырёх тестов калибровки
  - результаты гейта фазы на a52ee3e, включая красный интеграционный набор
  - найденная причина падения calibration-runtime (гонка в самом тесте)
affects: [проверка фазы 16, задание integration в CI]

# Actuals (#2632): chars/4 over the diff 5b14f7e..138eddd (14 812 символов).
actuals:
  tokens: 3703
  tasks: 1
  commits: 2

commits: 2
plan_head_before: 5b14f7ebf919434330ae8e152ffbd10165ace3d5
plan_head_after: 138eddd0473f74b29e612f83ccc406901f8c04f4

tech-stack:
  added: []
  patterns: []

key-files:
  created: []
  modified:
    - tests/integration/calibration-full-loop.test.ts
    - tests/integration/calibration-schema.test.ts
    - tests/integration/forecast-calibration-api.test.ts
    - tests/integration/calibration-fit-data-parity.test.ts
    - .planning/phases/16-paper-trading-journal/deferred-items.md

key-decisions:
  - "Интеграционный гейт 16-11 записан красным: calibration-runtime вне объёма плана не менялся, повторный полный прогон не делался, потому что это падение не числилось известной нестабильностью"

patterns-established: []

requirements-completed: []  # намеренно пусто: план заблокирован; JRN-01..JRN-04 из frontmatter плана не отмечаются

coverage:
  - id: D1
    description: "Четыре теста калибровки имеют явный тайм-аут 120 000 мс; проверки, остальные тесты и vitest.config.ts не изменены"
    verification:
      - kind: integration
        ref: "pnpm exec vitest run --project integration (четыре файла калибровки): 4 файла, 28 из 28"
        status: pass
    human_judgment: false
  - id: D2
    description: "Полный гейт фазы зелёный на коде после плана 16-10"
    verification:
      - kind: integration
        ref: "pnpm test:integration:docker на a52ee3e: 895 прошли, 1 упал (calibration-runtime.test.ts)"
        status: fail
    human_judgment: true
    rationale: "Гейт красный; нужно решение пользователя: исправить тест отдельной задачей, разрешить повторный прогон или записать override"

# Metrics
duration: 32min
completed: 2026-11-29
status: blocked
---

# Phase 16 Plan 11: тайм-ауты калибровки заданы, полный гейт красный по другому тесту Summary

**Четыре унаследованных падения по тайм-ауту устранены, но `pnpm test:integration:docker` на `a52ee3e` завершился кодом 1: 895 тестов прошли, 1 упал из-за гонки внутри `calibration-runtime.test.ts`, поэтому план заблокирован и пробел 2 (truth 07-6) не закрыт.**

## Статус

| Задача | Статус |
|--------|--------|
| 1. Явные тайм-ауты четырёх тестов калибровки | выполнена, `a52ee3e` |
| 2. Полный гейт фазы | **не выполнена**: гейт красный; результаты записаны, `138eddd` |

## Performance

- **Duration:** около 32 мин
- **Started:** 2026-11-29T10:07:47Z
- **Completed:** 2026-11-29T10:40:00Z
- **Tasks:** 1 из 2
- **Files modified:** 5

## Task Commits

1. **Task 1** - `a52ee3e` (test)
2. **Task 2, только запись результата** - `138eddd` (docs)

## Гейт фазы

Все команды таблицы запускались на коммите `a52ee3e420838119e30591f9caa97b5c58a04d95`.

| Команда | Код | Числа | Длительность | Свободно C: / D: до и после |
|---------|-----|-------|--------------|------------------------------|
| `pnpm typecheck` | 0 | 7/7 задач (из кэша Turbo) | 1 с | 14 ГБ / 19 ГБ, без изменений |
| `pnpm lint` | 0 | 7/7, 0 errors, 9 warnings (web) | 21 с | 14 / 19 |
| `pnpm test` | 0 | unit 1881/1881 (99 файлов), web 565/565 (16 файлов) | 49 с | 14 / 19 |
| `pnpm build` | 0 | 7/7 (из кэша Turbo) | 2 с | 14 / 19 |
| `TURBO_FORCE=true pnpm typecheck` | 0 | 7/7, из кэша 0 | 14 с | 14 / 19 |
| `TURBO_FORCE=true pnpm lint` | 0 | 7/7, из кэша 0, 0 errors, 9 warnings | 20 с | 14 / 19 |
| `TURBO_FORCE=true pnpm build` | 0 | 7/7, из кэша 0 | 28 с | 14 / 19 |
| `pnpm test:integration:docker` | **1** | Test Files 1 failed, 89 passed (90); Tests 1 failed, 895 passed (896); `Test timed out` нет | 1230 с (Vitest 1198,06 с) | 14 / 19 |

Task 1: отдельный прогон четырёх файлов дал `Test Files 4 passed (4)`, `Tests 28 passed (28)` за 93 с. Проверки diff: по одной добавленной и удалённой строке в каждом из четырёх файлов относительно `7f03839`, `vitest.config.ts` не изменён, число `expect(` прежнее (16, 53, 59, 12), число `}, 120_000);` равно 1, 1, 2, 1.

Полный прогон включает код слитых после планирования коммитов `16d0547` и `fa8d12d`; их тесты не падали.

### Упавший тест, дословно

```text
FAIL  |integration| tests/integration/calibration-runtime.test.ts > startCalibrationRuntime without injected dependencies > a tick queues the identities, the created worker runs runCalibrationJob for each and the calibrators are written
TypeError: Cannot read properties of null (reading 'identity')
 ❯ tests/integration/calibration-runtime.test.ts:106:24
```

### Разбор

- Функция `finished` (строки 95-100) читает снимок задания (`getJob`), затем отдельно состояние (`getState`). Если задание завершилось между чтениями, возвращается старый снимок, у которого `returnvalue` равен `null`.
- Пять отдельных прогонов файла на `a52ee3e` прошли (5 из 5).
- Временная копия файла с паузой 5 с между `getJob` и `getState` упала с той же ошибкой. Копия удалена и не коммитилась.
- От изменений плана падение не зависит: `git diff 5b14f7e HEAD` по `workers`, `packages`, `tests/helpers`, этому файлу, `vitest.config.ts`, `package.json` и lock-файлу пуст. Тест, его помощники и `workers/data-sync` не менялись с `d5939dd`. Полный набор на `5b14f7e` не запускался.
- Тест добавлен в `1c68f92` (фаза 12). По чтению кода это дефект теста, а не рабочего кода.

## Окружение прогона

- До прогона `git status --short` содержал чужие изменения: `.gsd/dispatch-isolation-sentinel.json`, `.planning/state.json` и неотслеживаемые `.planning/estimation-calibration.json`, `.planning/quick/20261107-live-badge/`, семь файлов `.planning/research/.cache/`, `bet-stats-main.zip`. Они не добавлялись в коммиты.
- Диски во время полного гейта (40 замеров примерно раз в 30 с): минимум на C: 14 012 420 КиБ, на D: 19 829 068 КиБ. Пороги не нарушались.
- Контейнеры прогона удалены самими тестами и раннером (процесс раннера 18036); после прогонов остались только два compose-контейнера разработчика в состоянии healthy. Они не останавливались и не менялись.
- Томов Docker было 60, после полного гейта 84: **24 новых тома** (созданы с 10:14:08Z по 10:32:40Z). Отдельный прогон Task 1 и диагностика томов не добавили. Тома, образы и чужие ресурсы Docker не удалялись.
- Dev-сервер не был запущен (нет `apps/web/.next/dev/lock`, порты 3000, 3001, 4000, 8080 не слушались), поэтому `pnpm build` собирал в обычные каталоги. `apps/web/next-env.d.ts` не изменился.
- E2e на release-стеке не запускался (по плану).

## Deviations from Plan

**1. Дополнительные принудительные прогоны.** Typecheck и сборка по плану полностью взялись из кэша Turbo, поэтому typecheck, lint и build повторены с `TURBO_FORCE=true`. Файлы не менялись.

**2. Диагностика падения.** Пять отдельных прогонов упавшего файла и один прогон временной копии с паузой. Это не повтор гейта: полный набор запускался один раз.

**3. Журнал дефектов.** В `.planning/WINDOWS.md` добавлена запись 34 (`unmet-truth`). Запись 33 о тайм-аутах оставлена открытой: гейт не зелёный.

**4. Frontmatter.** `status: blocked`, `requirements-completed` пуст; ROADMAP.md и REQUIREMENTS.md не обновлялись, счётчик планов не продвигался.

**5. deferred-items.md.** Пункт о гейте 16-07 не отмечен закрытым (фраза из критерия приёмки отсутствует, как и требуется при красном гейте). Добавлен пункт о гонке; пункт о cookie шлюза отмечен исправленным в `fa8d12d` после проверки кода.

## Issues Encountered

- Полный гейт красный (см. выше).
- Строка «Шлюз перестал отвечать» в `docs/journal-operator.md` (строка 125) устарела после `fa8d12d`; файл вне плана и не менялся.
- Задание `integration` в CI запускает тот же набор, поэтому эта гонка может сделать красным и его; на раннере CI это не проверялось.

## Known Stubs

Нет.

## User Setup Required

Новых действий нет.

## Next Phase Readiness

План заблокирован. Нужно решение пользователя:

1. (рекомендуется) Отдельной quick-задачей исправить `finished` в `calibration-runtime.test.ts` (перечитывать задание после состояния `completed`), затем повторить Task 2 этого плана.
2. Разрешить повторный полный прогон как известную нестабильность (теперь записана в `deferred-items.md`) с сохранением обоих результатов; гонка при этом останется.
3. Записать override для truth 07-6 в 16-VERIFICATION.md.

Решения P-01..P-04 из 16-10 по-прежнему ждут подтверждения.

## Self-Check: PASSED

Проверены записанные утверждения: коммиты `a52ee3e` и `138eddd` есть в ветке, перечисленные файлы существуют, временной копии теста нет, фразы о закрытии пункта тайм-аутов в `deferred-items.md` нет. Это проверка достоверности записи, а не гейта: гейт красный.
