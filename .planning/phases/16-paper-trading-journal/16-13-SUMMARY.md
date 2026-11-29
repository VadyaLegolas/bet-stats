---
phase: 16-paper-trading-journal
plan: 13
subsystem: journal
tags: [paper-trading, schedule-void-v1, read-model, correction, postgres, vitest, tdd, gap-closure]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-04, 16-08, 16-10: read-модель журнала, цепочки исправлений, kickoffAtRecord и история расписания"
provides:
  - "правило чтения schedule-void-v1 (48 часов): сделка по несыгранному в срок матчу читается как аннулированная с причиной SCHEDULE"
  - "освобождение слота такой записью об отмене, пока новое начало впереди и результата нет"
  - "поля ответа voidReason, releasable, policy.scheduleVoidVersion, policy.scheduleVoidWindowHours и их строгий разбор в web"
  - "время начала сыгранного матча (resultKickoffAt) из версии результата головной расчётной квитанции"
affects: [16-14 тексты страницы, методология, инструкция и гейт; проверка фазы 16]

# Actuals (#2632): chars/4 over the diff 100b4ab..6b0b77e (86 048 символов).
actuals:
  tokens: 21512
  tasks: 3
  commits: 4

# Measured from the plan ledger.
commits: 4
plan_head_before: 100b4ab70716ccde82ec14adea96a9e61629281d
plan_head_after: 6b0b77ecfdd55e3c7e7e3006cce849bc99914551

tech-stack:
  added: []
  patterns:
    - "Статус сделки по расписанию вычисляется при чтении одной чистой функцией, общей для статистики и отказа исправления"
    - "Исключение из заморозки выражено отдельным предикатом (isJournalSlotReleasable) и действует только для команды CANCEL"

key-files:
  created: []
  modified:
    - packages/domain/src/journal/policy.ts
    - packages/domain/src/journal/admission.ts
    - packages/domain/src/journal/statistics.ts
    - packages/domain/src/journal/contract.ts
    - apps/api/src/modules/journal/journal.repository.ts
    - apps/api/src/modules/journal/journal.service.ts
    - apps/web/app/internal/journal/journal-types.ts
    - apps/web/app/internal/journal/journal-view.test.ts
    - tests/unit/journal-admission.test.ts
    - tests/unit/journal-statistics.test.ts
    - tests/integration/journal-api.test.ts
    - .planning/phases/16-paper-trading-journal/16-CONTEXT.md

key-decisions:
  - "Контрольная точка 16-13 (2026-11-29): выбран void-final-release, 48 часов; ответ пользователя дословно: «Release, 48 часов»"
  - "P-07: срок считается от kickoffAtRecord сделки, а без него от текущего начала; нечитаемое сохранённое время не аннулирует"
  - "P-08: статус не хранится и вычисляется при чтении; записанные оператором отмены остаются"
  - "P-09: запланированный матч с прошедшим временем и без результата остаётся в ожидании"

patterns-established: []

requirements-completed: [JRN-01, JRN-02, JRN-03]

coverage:
  - id: D1
    description: "Сделка по матчу, не сыгранному в течение 48 часов после записанного начала, читается как VOIDED с причиной SCHEDULE и не входит в кривые, знаменатели, банкролл Келли и сумму в ожидании"
    requirement: "JRN-02"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#void: a trade on a match postponed past the window reads as voided and a cancel frees its slot for a new record"
        status: pass
      - kind: unit
        ref: "tests/unit/journal-statistics.test.ts#journal schedule void in the read model (D-13 as amended)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Границы правила: момент срока и миллисекунда после, статусы POSTPONED и CANCELLED, время из результата важнее расписания и статуса, строки без сохранённого начала, нечитаемые моменты"
    requirement: "JRN-02"
    verification:
      - kind: unit
        ref: "tests/unit/journal-admission.test.ts#journal schedule void (D-13 as amended)"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#void: a match played after the window stays voided, also against the saved schedule, and one played in time settles"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#void: a $status fixture without a result stays pending until the window has passed and then takes no correction"
        status: pass
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#void: a match moved past the window stays pending and correctable by the earlier rules until the window has passed"
        status: pass
    human_judgment: false
  - id: D3
    description: "Освобождение слота: только отмена releasable-записи, при будущем текущем начале и без результата; смена режима и отмена прочих замороженных сделок отклоняются; после отмены новая запись получает slotRevision 3"
    requirement: "JRN-01"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#void: a trade on a match postponed past the window reads as voided and a cancel frees its slot for a new record"
        status: pass
      - kind: unit
        ref: "tests/unit/journal-admission.test.ts#journal slot release of a schedule-voided record (D-21 exception)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Статус выводится при чтении двумя SQL-запросами; миграции, схема, приём результатов, синхронизация и расчёт не менялись"
    requirement: "JRN-03"
    verification:
      - kind: integration
        ref: "tests/integration/journal-api.test.ts#read model: the number of SQL statements is two for 1 and for 20 trades"
        status: pass
      - kind: other
        ref: "git diff --name-only 100b4ab..6b0b77e -- packages/database packages/football-data workers apps/api/src/modules/fixtures package.json pnpm-lock.yaml (0 файлов)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Строгий разбор web знает новые поля и отклоняет несогласованные сочетания статуса, причины и releasable"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#parseJournalResponse: strict parsing of the read (D-19)"
        status: pass
    human_judgment: false
  - id: D6
    description: "16-CONTEXT.md дополнен строками об изменении D-13 и об исключении из D-21, прежние строки сохранены"
    verification:
      - kind: other
        ref: "git diff --numstat 8853551 -- 16-CONTEXT.md (2 добавлено, 0 удалено)"
        status: pass
    human_judgment: true
    rationale: "Соответствие формулировок решению пользователя проверяется чтением"

# Metrics
duration: 17min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 13: Аннулирование сделок по несыгранным матчам Summary

**Правило чтения `schedule-void-v1`: сделка по матчу, не сыгранному за 48 часов после записанного начала, читается как аннулированная без миграции, а оператор может отменой освободить её слот, пока новое начало впереди и результата нет.**

## Контрольная точка (Task 1)

- Выбранный вариант: `void-final-release`.
- Число часов: 48.
- Дата ответа: 2026-11-29.
- Ответ пользователя в чате дословно: «Release, 48 часов». Вопрос со всеми девятью пунктами контекста и вариантами показал пользователю оркестратор; исполнитель получил ответ через него.

До этой записи изменений под `packages`, `apps`, `tests` и в `16-CONTEXT.md` план не делал: первый коммит плана (`fb1351f`) сделан после ответа и меняет только `16-CONTEXT.md`.

## Принятые решения планировщика

- **P-07.** Срок считается от `kickoffAtRecord` строки, а у строки без этого ключа от текущего начала. У строки без ключа перенос расписания сам по себе её не аннулирует: аннулируют статус POSTPONED или CANCELLED без результата либо результат, начало которого позже опоры больше чем на срок. Нечитаемое сохранённое время оставляет сделку в ожидании.
- **P-08.** Статус не хранится и вычисляется при чтении. Исправление данных провайдера меняет его; записанные оператором отмены остаются.
- **P-09.** Матч в статусе «запланирован», время которого прошло, а результата нет, не аннулируется.

## Важно до выполнения плана 16-14

Тексты страницы, методология и инструкция оператора ещё описывают прежнее поведение. Конкретно на коде после этого плана:

- для строки, аннулированной по расписанию, страница показывает неверное пояснение «Расчёт матча признан незачётным…» (`journal-trades.tsx` выбирает текст только по статусу VOIDED);
- у releasable-строки нет кнопки отмены, а под ней стоит текст о неизменности записи: освободить слот сейчас можно только запросом к API;
- методологическая карточка (`model-card.ts`) всё ещё обещает, что сделки по отменённым и перенесённым матчам остаются в ожидании;
- `docs/journal-operator.md` не знает об исключении из правила неизменности;
- пункт `deferred-items.md` «Приём результатов пишет только FINISHED: сделки … остаются в ожидании» верен только в части приёма; сам пункт этот план не менял.

Всё это входит в объём 16-14.

## Performance

- **Duration:** около 17 минут
- **Started:** 2026-11-29T15:35:29Z
- **Completed:** 2026-11-29T15:52Z
- **Tasks:** 3 (контрольная точка уже была решена; выполнены Task 2 и Task 3)
- **Files modified:** 12 (без SUMMARY, STATE и ROADMAP)

## Accomplishments

- Перенесённая за срок сделка на настоящем PostgreSQL читается как `VOIDED` / `SCHEDULE`, не входит ни в один показатель; предпросмотр показывает занятый слот, новая запись получает 409 до отмены и 201 после неё.
- Освобождение слота ограничено командой CANCEL при тех же двух условиях, что проверяет триггер базы (текущее начало впереди, результата нет).
- Матч, сыгранный позже срока, остаётся аннулированным при готовом расчёте и после возврата расписания к сохранённому времени: решает время из результата.
- Чтение журнала по-прежнему выполняется двумя SQL-запросами.

## Task Commits

1. **Task 2, запись решения** - `fb1351f` (docs)
2. **Task 2, тесты до кода** - `a53b4db` (test)
3. **Task 2, реализация** - `f573622` (feat)
4. **Task 3, границы правила** - `6b0b77e` (test)

## Проверки

### Красный прогон до изменения кода

Unit на `a53b4db`: 2 failed, 123 passed. Оба падения на утверждениях: отмена releasable-записи получала `FIXTURE_STARTED`; перенесённая за срок сделка считалась в ожидании. Интеграционный трассирующий тест до реализации не запускался.

### Трассирующий гейт (после `f573622`, auto mode)

Все команды `<verify>` повторены: unit 184 из 184, `pnpm typecheck` 7 из 7, web журнала 230 из 230, `journal-api.test.ts` 45 из 45. Расширение начато после этого.

### Task 3

Тесты зелёные с первого запуска: поведение реализовано в Task 2, производственный код в Task 3 не менялся. Чтобы убедиться, что граничные тесты не пустые, в `admission.ts` по очереди временно вносились пять искажений (файл каждый раз восстанавливался из коммита):

| Искажение | Упало тестов из 154 |
|-----------|---------------------|
| аннулирование уже в момент срока | 8 |
| начало ровно на сроке считается поздним | 11 |
| результат без квитанции игнорируется | 1 |
| освобождение разрешено и для смены режима | 1 |
| освобождение после наступления нового начала | 3 |

### Финальный прогон на `6b0b77e`

| Команда | Результат |
|---------|-----------|
| unit: `journal-admission`, `journal-statistics`, `journal-isolation` | 200 из 200 |
| `pnpm typecheck` | 7 из 7 |
| `journal-api.test.ts` и `journal-schema.test.ts` (одноразовый PostgreSQL) | 75 из 75, 0 skipped |
| `pnpm test` (дополнительно) | unit 1929 из 1929, web 578 из 578 |

Ворота Docker перед интеграционными прогонами: свободно 13 ГБ на C: и 19 ГБ на D:, сервер Docker 29.9.3. Контейнеры разработчика `football-prediction-platform-*` не использовались и не менялись; тестовых контейнеров после прогонов не осталось, число томов до и после — 115.

Сборка, `pnpm test:integration:docker` и e2e не запускались: это гейт плана 16-14.

### Критерии приёмки

Все grep-критерии выполнены (`void:` в интеграционных тестах 4, строк «контрольная точка плана 16-13» 2, удалённых строк в `16-CONTEXT.md` 0, удалённых строк в `journal-api.test.ts` 0, то есть тесты `reschedule:` и «read model: a postponed fixture stays pending» не менялись). `verify.key-links`: 4 из 4. `verify.artifacts`: 6 из 7; отрицательный ответ по `deferred-items.md` («слот остаётся занят») ожидаем, потому что запись действует только при `void-final-no-release`.

### Запреты уровня judgment

- Миграций и изменений схемы Prisma нет.
- Приём результатов, синхронизация матчей и расчётный конвейер не менялись; результаты POSTPONED и CANCELLED боевой код не записывает.
- Система не добавляет строк `PaperTrade` без действия оператора и не подставляет причину исправления.
- Правило реализовано после ответа человека.

## Decisions Made

Следовал плану; решения перечислены выше и в `key-decisions`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Заменено утверждение, противоречащее новому типу цели исправления**
- **Found during:** Task 2
- **Issue:** тест «does not ask for a fixture status…» проверял, что в цели исправления нет ключа `fixtureStatus`, а план требует расширить `JournalCorrectionTarget` фактами расписания, включая этот ключ.
- **Fix:** проверяется само поведение: для пяти статусов (SCHEDULED, POSTPONED, CANCELLED, FINISHED, UNKNOWN) и отмена, и смена режима не начавшейся сделки разрешены.
- **Files modified:** tests/unit/journal-admission.test.ts
- **Committed in:** `f573622`

Два красных unit-теста из `a53b4db` в Task 3 перенесены в общие блоки `describe` и переписаны через константу срока с теми же или более строгими утверждениями.

---

**Total deviations:** 1 auto-fixed (blocking). Объём не расширялся.

## TDD Gate Compliance

Task 2: `test(16-13)` (`a53b4db`) предшествует `feat(16-13)` (`f573622`). Task 3 помечен `tdd="true"`, но красной фазы не имел (причина и замещающая проверка в разделе «Task 3»); отдельного `feat`-коммита у него нет.

## Issues Encountered

None.

## Known Stubs

Заглушек в коде нет. Временное расхождение страницы и документов с правилом описано в разделе «Важно до выполнения плана 16-14».

## User Setup Required

None. Миграций нет. Новое правило начнёт действовать на сохранённые сделки при чтении, как только стек запустят с новым кодом.

## Next Phase Readiness

- 16-14 может начинаться: поля `voidReason`, `releasable` и два поля policy отдаются API и разбираются в web.
- Требования JRN-01..JRN-03 не отмечены выполненными: их объявляет и план 16-14 без SUMMARY.

## Self-Check: PASSED

Коммиты `fb1351f`, `a53b4db`, `f573622`, `6b0b77e` присутствуют в `main`; все 12 изменённых файлов и этот SUMMARY существуют; измеренное число коммитов от `100b4ab` равно 4.
