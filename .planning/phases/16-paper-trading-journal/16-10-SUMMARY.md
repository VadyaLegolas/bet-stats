---
phase: 16-paper-trading-journal
plan: 10
subsystem: api
tags: [paper-trading, reschedule, fixture-provenance, postgres, prisma-raw-sql, domain-rules, gap-closure, vitest]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-01..16-08: PaperTrade и триггер guard_paper_trade, доменные правила отбора и исправления, репозиторий журнала с двумя запросами чтения"
provides:
  - "ключ kickoffAtRecord в PaperTrade.receipt каждой новой строки"
  - "isJournalTradeFrozen и journalKickoffReached в packages/domain/src/journal/admission.ts"
  - "тип JournalScheduleSighting и поля recordedKickoffAt, scheduleSightings"
  - "история расписания матча (FixtureProvenance и квитанции сделок) внутри двух запросов чтения"
  - "раздел «Перенос матча» в docs/journal-operator.md и отложенный пункт о триггере"
affects: [16-11, проверка фазы 16, следующая миграция PaperTrade]

# Actuals (#2632): chars/4 over the diff 3b9a7e7..9557eb2 (84 165 символов).
actuals:
  tokens: 21041
  tasks: 3
  commits: 5

commits: 5
plan_head_before: 3b9a7e70a7ed4eba0775d13b58dddb6cfee923fe
plan_head_after: 9557eb2999d831653417b1e3ac4701727c00dc11

tech-stack:
  added: []
  patterns:
    - "Время, по которому принято решение, хранится в квитанции строки: изменяемое поле матча не служит единственным свидетельством"
    - "Время из JSON провайдера читается в SQL как текст и разбирается строгим разбором в TypeScript; нечитаемое значение закрывает матч"

key-files:
  created: []
  modified:
    - packages/domain/src/journal/admission.ts
    - packages/domain/src/journal/statistics.ts
    - apps/api/src/modules/journal/journal.repository.ts
    - apps/web/app/internal/journal/journal-labels.ts
    - apps/web/app/internal/journal/journal-view.test.ts
    - tests/unit/journal-admission.test.ts
    - tests/unit/journal-statistics.test.ts
    - tests/integration/journal-api.test.ts
    - docs/journal-operator.md
    - .planning/phases/16-paper-trading-journal/16-UI-SPEC.md
    - .planning/phases/16-paper-trading-journal/deferred-items.md

key-decisions:
  - "P-01 (ожидает подтверждения пользователя): сделка неизменна, когда наступило сохранённое в ней время начала или текущее; отмена матча, честно перенесённого до начала, после прежнего времени запрещена"
  - "P-02 (ожидает подтверждения пользователя): матч закрыт для записи, когда наступило любое известное системе время начала, если только последним расписанием, увиденным до этого времени, не было действующее"
  - "P-03 (ожидает подтверждения пользователя): сделка без ключа kickoffAtRecord не дополняется и судится по текущему времени и истории расписания"
  - "P-04 (ожидает подтверждения пользователя): триггер базы по-прежнему читает только текущее время; часть truth 08-3 о триггере остаётся открытой, override не записан"
  - "Временем начала из хранилища считается только запись с датой, временем и явным смещением; время без смещения нечитаемо и закрывает матч"

patterns-established:
  - "Отказ исправления и признак correctable считаются одной функцией isJournalTradeFrozen"

requirements-completed: [JRN-01, JRN-03]  # скопировано из плана; REQUIREMENTS.md отмечает ID после SUMMARY всех планов, которые его объявляют

coverage:
  - id: D1
    description: "Сделка, сохранённое время начала которой наступило, не отменяется и не меняется после переноса матча в будущее; correctable равно false; каждая новая строка хранит kickoffAtRecord"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "tests/unit/journal-admission.test.ts#journal frozen trade after a reschedule (D-21)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#reschedule: a trade whose stored kickoff has passed stays frozen after the match is moved into the future"
        status: pass
    human_judgment: false
  - id: D2
    description: "Новая запись по матчу с непрощённым прошедшим временем начала отклоняется кодом FIXTURE_STARTED в списке, ?receipt= и при записи, и без прежних сделок; перенос, увиденный заранее, запись не закрывает"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "tests/unit/journal-admission.test.ts#journal schedule history (D-05, D-21)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#schedule history of a rescheduled fixture (D-05, D-21)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Новые тексты отказа и неизменяемой записи, раздел «Перенос матча» в инструкции оператора, отложенный пункт о триггере базы"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "pnpm --filter @bet-stats/web exec vitest run -c vitest.config.ts app/internal/journal"
        status: pass
      - kind: unit
        ref: "tests/unit/responsible-copy.test.ts"
        status: pass
    human_judgment: true
    rationale: "Решения P-01..P-04 и поправку 16-UI-SPEC пользователь не подтверждал; понятность инструкции тестами не проверяется"

# Metrics
duration: 25min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 10: перенос начавшегося матча больше не открывает сделку Summary

**Квитанция каждой строки журнала хранит время начала `kickoffAtRecord`, а отбор и исправления учитывают это время и историю расписания из `FixtureProvenance`, поэтому после переноса начавшегося матча через API нельзя отменить, сменить или добавить сделку.**

## Performance

- **Duration:** около 25 мин
- **Started:** 2026-11-29T09:39:31Z
- **Completed:** 2026-11-29T10:04:00Z
- **Tasks:** 3 из 3
- **Files modified:** 11

## Accomplishments

- Пробел 1 из 16-VERIFICATION.md закрыт в части приложения (truths 02-8, 04-6 и приложение в 08-3): правила смотрят не только на текущий `Fixture.kickoffUtc`.
- Два чистых доменных правила: `isJournalTradeFrozen` (строгое сохранённое время) и `journalKickoffReached` (история расписания с прощением заранее увиденного переноса).
- Репозиторий читает историю расписания внутри прежних двух SQL-запросов; тест о двух запросах не изменён и проходит.
- Миграция `20261128_phase16_paper_trades` и схема Prisma не менялись, новых миграций нет: `git diff 7f03839 -- packages/database/prisma` пуст.
- Тексты отказа и инструкция оператора правдивы и для заранее перенесённого матча, который ещё не начался.

## Task Commits

1. **Task 1: сохранённое время начала замораживает сделку** - `6b848e2` (test), `736fff5` (fix)
2. **Task 2: история расписания матча** - `769c7ca` (test), `6bef989` (fix)
3. **Task 3: тексты, инструкция, отложенная защита уровня базы** - `9557eb2` (fix)

## Решения, ожидающие подтверждения пользователя

D-05 и D-21 перенос матча не описывают. Эти решения принял планировщик, пользователь их **не подтверждал**; все четыре обратимы без миграции.

- **P-01 (исправление).** Сделка неизменна, когда наступило сохранённое в ней время начала или текущее. Отмена матча, честно перенесённого до начала, после прежнего времени запрещена.
- **P-02 (новая запись).** Матч закрыт для записи, когда наступило любое известное системе время начала (из `FixtureProvenance` или из квитанций сделок), если только последним расписанием, увиденным до этого времени, не было действующее.
- **P-03 (старые строки).** Сделка без ключа не дополняется и судится по текущему времени и истории расписания.
- **P-04 (база).** Триггер читает только текущее время. Защита уровня базы требует новой миграции и записана в `deferred-items.md`.

Поправка двух строк в `16-UI-SPEC.md` тоже внесена этим планом и ждёт подтверждения.

## Что остаётся открытым

**Часть truth 08-3 о триггере базы не закрыта:** прямая SQL-вставка после переноса начавшегося матча триггером принимается. Нужна будущая миграция или override пользователя. Override нигде не записан; повторная проверка без такого решения вправе снова отметить 08-3 как FAILED.

## Проверки

| Проверка | Результат |
|----------|-----------|
| RED unit до кода, Task 1 (`journal-admission`, `journal-statistics`, `journal-isolation`) | 10 упали, 139 прошли; падения на плановых утверждениях и на отсутствующей `isJournalTradeFrozen` |
| RED integration до кода, Task 1 (`-t "reschedule:"`) | 4 упали, 1 прошёл. Первый тест падал уже на отсутствии ключа, поэтому два предшествующих утверждения временно убраны отдельным прогоном: отмена после переноса **принималась** (`CANCEL: expected undefined to be 422`); файл восстановлен до коммита |
| RED unit до кода, Task 2 | 20 упали, 162 прошли |
| RED integration до кода, Task 2 (`-t "reschedule:"`) | 7 новых упали, 6 прошли (5 тестов Task 1 и случай «перенос увиден заранее», разрешённый и старым кодом) |
| Tracer-гейт после Task 1 | повторный прогон verify на коммите `736fff5`: unit 149/149, web 217/217, typecheck 7/7, `journal-api` 36/36 |
| `journal-api`, `journal-schema`, `journal-tracer`, `settlement-post-kickoff-odds` на HEAD `9557eb2` | 72/72 |
| `pnpm test` на HEAD `9557eb2` | unit 1881/1881, web 565/565 |
| `pnpm typecheck` на HEAD `9557eb2` | 7/7, без `error TS` |
| ESLint изменённых модулей API, домена и web | код 0 |
| Критерии приёмки grep | `kickoffAtRecord` в репозитории не меньше 2; `isJournalTradeFrozen` в statistics 2; `journalKickoffReached` в admission 3; `FixtureProvenance` в репозитории 2; `reschedule:` 11; `прежнее время` 2; `## Перенос матча` 1; `guard_paper_trade` 1 |

Контейнерные прогоны шли на одноразовых PostgreSQL, которые поднимают сами тесты. Перед ними свободно было 14 ГБ на C: и 20 ГБ на D:, Docker отвечал. Compose-контейнеры разработчика не использовались и после прогонов оставались в работе. Полный `pnpm test:integration:docker`, `mutation-rejection` (ему нужна внешняя база раннера), сборка и e2e не запускались: полный гейт принадлежит плану 16-11.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - проверка меры T-16-31 и поведения из плана] Дополнительные интеграционные случаи**
- **Found during:** Tasks 1 и 2
- **Issue:** нечитаемое сохранённое время и нечитаемое или постороннее поле `rawPayload` план проверял только unit-тестами или не проверял на базе.
- **Fix:** добавлены тест нечитаемого `kickoffAtRecord` (строка заморожена, чтение работает) и тест нечитаемого `utcDate` рядом с ответом без времени начала.
- **Files modified:** tests/integration/journal-api.test.ts
- **Commit:** `6b848e2`, `769c7ca`

**2. [Rule 2 - учёт слитой ветки] Квитанция по коэффициентам, принятым после переноса**
- **Found during:** Task 2
- **Issue:** после `16d0547` приём коэффициентов отклоняет подачу после текущего начала, но после переноса начавшегося матча в будущее новая книга снова принимается.
- **Fix:** тест переноса начавшегося матча дополнительно создаёт такую квитанцию и проверяет, что журнал отклоняет и её. Приём коэффициентов не менялся.
- **Files modified:** tests/integration/journal-api.test.ts
- **Commit:** `769c7ca`

**3. [Rule 2 - точность инструкции] Обратный случай доверия `lastUpdated`**
- **Found during:** Task 3
- **Issue:** из правила P-02 следует ещё один ложный отказ: сделка, записанная по старому времени после обновления у провайдера, но до синхронизации, оказывается «увиденной позже» нового расписания, и после прежнего времени матч закрыт.
- **Fix:** случай описан внутри третьего из шести ограничений инструкции. Код не менялся: отказ в сторону строгости соответствует P-02. Отдельным тестом этот сценарий не воспроизводился.
- **Files modified:** docs/journal-operator.md
- **Commit:** `9557eb2`

**Total deviations:** 3 (Rule 2). **Impact:** объём кода не расширен; добавлены проверки и уточнение инструкции.

## Issues Encountered

- Команда уточнения инструкции начиналась с `cat` без ввода и зависла; остановлен только этот процесс `cat`, после чего остаток команды выполнился. На файлы это не повлияло.
- `gsd_run` не в `PATH`: инструмент вызывается напрямую через `gsd-tools.cjs`.

## Наблюдения вне объёма (не менялись)

- Строка «Известный дефект разбора cookie в шлюзе» в `docs/journal-operator.md` и соответствующий пункт `deferred-items.md` устарели: слитый коммит `fa8d12d` исправляет этот дефект. Это следует из его описания; поведение шлюза здесь не перепроверялось.
- Вне журнала после переноса начавшегося матча приём коэффициентов снова открыт, а расчёт отбирает книги по условию `submittedAt < kickoffUtc` (текущему). По чтению кода квитанции, поданные во время матча, могут попасть в сканер и расчёт value. Прогоном это не проверялось.

## Known Stubs

Нет.

## User Setup Required

Новых действий нет. Прежние остаются: свежая резервная копия до первого запуска постоянного стека с миграцией фазы 16.

## Next Phase Readiness

Готово к плану 16-11 (полный гейт). До закрытия фазы нужны решения пользователя по P-01..P-04 и по части truth 08-3 о триггере.

## Self-Check: PASSED

Найдены все пять коммитов задач (`6b848e2`, `736fff5`, `769c7ca`, `6bef989`, `9557eb2`) и все перечисленные файлы. Критерии grep перепроверены после записи SUMMARY.
