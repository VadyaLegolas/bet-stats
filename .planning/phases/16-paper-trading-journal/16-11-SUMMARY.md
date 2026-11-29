---
phase: 16-paper-trading-journal
plan: 11
subsystem: testing
tags: [vitest, integration-gate, docker, calibration, bullmq, race-condition, gap-closure]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-10: исправление WR-01 (сохранённое время начала и история расписания)"
  - phase: quick-261129-gee
    provides: "исправление гонки в calibration-runtime.test.ts (263a785)"
provides:
  - явный тайм-аут 120 000 мс у четырёх тестов калибровки
  - зелёный полный гейт фазы на 3d6a60c
  - закрытые пункты deferred-items и записи 33 и 34 в WINDOWS.md
affects: [проверка фазы 16, задание integration в CI]

# Actuals (#2632): chars/4 over the diff 5b14f7e..98446eb of the five plan files (15 894 символа).
actuals:
  tokens: 3974
  tasks: 2
  commits: 6

# Measured from the plan ledger; 4 commits belong to this plan, 2 (263a785, 3d6a60c) to quick task 261129-gee.
commits: 6
plan_head_before: 5b14f7ebf919434330ae8e152ffbd10165ace3d5
plan_head_after: 98446eb8058b3889b3b69c41509b3b08fc74a793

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
  - "Первый интеграционный гейт 16-11 записан красным без изменения тестов вне плана; повторный гейт выполнен после quick-задачи 261129-gee по выбору пользователя (вариант 1, передан вызывающим агентом)"

patterns-established: []

requirements-completed: [JRN-01, JRN-02, JRN-03, JRN-04]  # скопировано из frontmatter плана

coverage:
  - id: D1
    description: "Четыре теста калибровки имеют явный тайм-аут 120 000 мс; проверки, остальные тесты и vitest.config.ts этим планом не изменены"
    verification:
      - kind: integration
        ref: "pnpm exec vitest run --project integration (четыре файла калибровки): 4 файла, 28 из 28"
        status: pass
    human_judgment: false
  - id: D2
    description: "Полный гейт фазы зелёный на коде после плана 16-10"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "pnpm test на 3d6a60c: unit 1881 из 1881, web 565 из 565"
        status: pass
      - kind: integration
        ref: "pnpm test:integration:docker на 3d6a60c: 90 файлов, 896 из 896"
        status: pass
      - kind: other
        ref: "pnpm typecheck, pnpm lint, pnpm build на 3d6a60c с TURBO_FORCE=true"
        status: pass
    human_judgment: false

# Metrics
duration: 64min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 11: тайм-ауты калибровки заданы, полный гейт зелёный Summary

**Четырём тестам калибровки задан явный тайм-аут 120 000 мс, и после исправления отдельной гонки в `calibration-runtime.test.ts` полный гейт на `3d6a60c` прошёл целиком: unit 1881, web 565, интеграционные 896 из 896.**

## Performance

- **Duration:** около 64 мин активной работы в двух сессиях
- **Первая сессия:** 2026-11-29T10:07:47Z - 10:40Z (гейт красный, план заблокирован)
- **Вторая сессия:** 2026-11-29T10:52:38Z - 11:25Z (повтор гейта, завершение)
- **Tasks:** 2 из 2
- **Files modified:** 5

## Accomplishments

- Четыре унаследованных падения `Test timed out in 5000ms` устранены точечно.
- Полный гейт снова является доказательством, в том числе для кода 16-10 и слитых после планирования `16d0547` и `fa8d12d`.
- Пробел 2 из 16-VERIFICATION.md (truth 07-6) закрыт по результатам прогона; статус в самом отчёте меняет только повторная проверка фазы.

## Task Commits

1. **Task 1: явные тайм-ауты** - `a52ee3e` (test)
2. **Task 2, первый прогон (красный)** - `138eddd` (docs), метаданные блокировки `5b9e519` (docs)
3. **Вне плана, quick 261129-gee** - `263a785` (test), `3d6a60c` (docs)
4. **Task 2, повторный прогон (зелёный)** - `98446eb` (docs)

## Гейт фазы: повторный прогон (зелёный)

Все команды запускались на коммите `3d6a60c5cc19ca07a995e14c004c6fbdee8004fa`; HEAD до и после совпадает. Typecheck, lint, unit и сборка шли с `TURBO_FORCE=true` (из кэша Turbo 0 задач).

| Команда | Код | Числа | Длительность |
|---------|-----|-------|--------------|
| `pnpm typecheck` | 0 | 7/7 | 29 с |
| `pnpm lint` | 0 | 7/7, 0 errors, 9 warnings (web) | 32 с |
| `pnpm test` | 0 | unit 1881/1881 (99 файлов), web 565/565 (16 файлов) | 48 с |
| `pnpm build` | 0 | 7/7 | 59 с |
| `pnpm test:integration:docker` | 0 | Test Files 90 passed (90); Tests 896 passed (896) | 1655 с (Vitest 1623,13 с) |

| Свободное место | До интеграционного набора | После | Минимум во время прогона (53 замера) |
|-----------------|---------------------------|-------|---------------------------------------|
| C: | 13 963 668 КиБ | 13 960 808 КиБ | 11 831 468 КиБ |
| D: | 19 828 140 КиБ | 19 827 228 КиБ | 19 827 228 КиБ |

## История: первый прогон (красный)

Коммит `a52ee3e420838119e30591f9caa97b5c58a04d95`.

| Команда | Код | Числа | Длительность |
|---------|-----|-------|--------------|
| `pnpm typecheck` | 0 | 7/7 (из кэша); повтор без кэша: 0 | 1 с; 14 с |
| `pnpm lint` | 0 | 7/7, 0 errors, 9 warnings; повтор без кэша: 0 | 21 с; 20 с |
| `pnpm test` | 0 | unit 1881/1881, web 565/565 | 49 с |
| `pnpm build` | 0 | 7/7 (из кэша); повтор без кэша: 0 | 2 с; 28 с |
| `pnpm test:integration:docker` | **1** | Test Files 1 failed, 89 passed (90); Tests 1 failed, 895 passed (896); `Test timed out` нет | 1230 с (Vitest 1198,06 с) |

Свободно было 14 ГБ на C: и 19 ГБ на D: до и после; минимум на C: 14 012 420 КиБ, на D: 19 829 068 КиБ.

```text
FAIL  |integration| tests/integration/calibration-runtime.test.ts > startCalibrationRuntime without injected dependencies > a tick queues the identities, the created worker runs runCalibrationJob for each and the calibrators are written
TypeError: Cannot read properties of null (reading 'identity')
 ❯ tests/integration/calibration-runtime.test.ts:106:24
```

- Причина в самом тесте: `finished` читала снимок задания (`getJob`), затем отдельно состояние (`getState`); при завершении между чтениями возвращался снимок с `returnvalue === null`.
- Пять отдельных прогонов файла прошли; временная копия с паузой 5 с между чтениями дала ту же ошибку (копия удалена, не коммитилась).
- От изменений плана падение не зависело: код теста, `workers`, `packages` и помощников не менялся относительно `5b14f7e`.
- Тест добавлен в `1c68f92` (фаза 12).

План был помечен `status: blocked`. Пользователь выбрал отдельную quick-задачу (выбор передан вызывающим агентом). Исправление `263a785` перечитывает задание после состояния `completed`; проверки и тайм-ауты в нём не менялись. По записи 261129-gee принудительная гонка до исправления давала ту же ошибку, а после него тест проходит.

## Task 1

Отдельный прогон четырёх файлов: `Test Files 4 passed (4)`, `Tests 28 passed (28)`, 93 с. Критерии перепроверены перед завершением: по одной добавленной и удалённой строке в каждом из четырёх файлов относительно `7f03839`, `vitest.config.ts` не изменён, число `expect(` прежнее (16, 53, 59, 12), число `}, 120_000);` равно 1, 1, 2, 1.

## Окружение прогонов

- Перед обоими гейтами `git status --short` содержал только чужие изменения: `.gsd/dispatch-isolation-sentinel.json`, `.planning/state.json` и неотслеживаемые `.planning/estimation-calibration.json`, `.planning/quick/20261107-live-badge/`, семь файлов `.planning/research/.cache/`, `bet-stats-main.zip`. Они не добавлялись в коммиты.
- Контейнеры прогонов удалены самими тестами и раннером (процессы раннера 18036 и 872). Остались только два compose-контейнера разработчика в состоянии healthy; они не останавливались и не менялись.
- Томов Docker было 60 до плана и 108 после: **48 новых томов** (по 24 за каждый полный гейт; во втором созданы с 10:55:51Z по 11:21:45Z). Тома, образы и чужие ресурсы Docker не удалялись.
- Пороги дисков не нарушались ни в одном прогоне.
- Перед первым гейтом dev-сервер не был запущен (нет `apps/web/.next/dev/lock`, порты 3000, 3001, 4000, 8080 не слушались); перед вторым проверка тоже ничего не нашла. `apps/web/next-env.d.ts` не изменился.
- E2e на release-стеке не запускался (по плану); это остаётся в человеческой проверке 16-VERIFICATION.md.

## Decisions Made

Красный первый гейт записан без правки тестов вне плана и без повторного полного прогона до исправления причины.

## Deviations from Plan

**1. Принудительные прогоны без кэша.** В первой сессии typecheck и сборка взялись из кэша Turbo и были повторены с `TURBO_FORCE=true`; во второй сессии все четыре команды сразу шли без кэша.

**2. Диагностика падения.** Пять отдельных прогонов упавшего файла и один прогон временной копии с паузой.

**3. Исправление вне плана.** Гонка исправлена quick-задачей 261129-gee, не этим исполнителем.

**4. Журналы.** Записи 33 и 34 в `.planning/WINDOWS.md` отмечены `fixed`. В `deferred-items.md` закрыты пункт о тайм-аутах и пункт о гонке; пункт о cookie шлюза отмечен исправленным в `fa8d12d` после проверки кода. Прежний текст сохранён.

**Total deviations:** 4. **Impact:** проверки не ослаблены; объём изменений плана не расширен.

## Issues Encountered

- Интеграционный набор идёт 27 минут на этой машине: больше `timeout-minutes: 25` задания `integration` в `.github/workflows/ci.yml`. На раннере CI длительность не проверялась; файл вне плана и не менялся.
- Строка «Шлюз перестал отвечать» в `docs/journal-operator.md` (строка 125) устарела после `fa8d12d`; файл вне плана и не менялся.
- Раннер оставляет анонимные тома Docker (давний пункт `deferred-items.md`).

## Known Stubs

Нет.

## User Setup Required

Новых действий нет. Прежнее остаётся: свежая резервная копия до первого запуска постоянного стека с миграцией фазы 16.

## Next Phase Readiness

Все 11 планов фазы имеют SUMMARY; готово к повторной проверке фазы. До закрытия фазы остаются решения пользователя по P-01..P-04 из 16-10, часть truth 08-3 о триггере базы и пункты человеческой проверки из 16-VERIFICATION.md.

## Self-Check: PASSED

Коммиты `a52ee3e`, `138eddd`, `5b9e519`, `263a785`, `3d6a60c`, `98446eb` есть в ветке; изменённые файлы существуют; фраза «тайм-аутами калибровки закрыт» встречается в `deferred-items.md` один раз; все пять команд гейта вернули 0 на `3d6a60c`.
