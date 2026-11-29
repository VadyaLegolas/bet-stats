---
phase: 16-paper-trading-journal
plan: 05
subsystem: ui
tags: [paper-trading, nextjs-client-component, strict-parser, react, accessibility, css-tokens, operations-center, tdd, vitest]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-01: journal contract and signed web proxy; 16-02: stake previews and refusal codes; 16-03: isolation and perimeter guards; 16-04: full GET response and POST mutation codes; 16-09: money-operation copy guard on the journal surface"
  - phase: 15-7-day-value-scanner
    provides: strict parser pattern, state chip markup, Warsaw time helpers
provides:
  - parseJournalResponse, parseJournalMutationResult, readJournalAddress, buildJournalTradeSearch, submitJournalTrade
  - JOURNAL_COPY, JOURNAL_REFUSAL_TEXT, journalRefusalText, journalMutationMessage, signedUnits, journalFixtureStatusLabel
  - JournalView, JournalEntryForm, defaultStakeChoice, JournalClient with fetchJournal and nextJournalView
  - .journal CSS block at the end of globals.css and its design-tokens guard
  - link «Журнал симуляции» in the operations centre
affects: [16-06, 16-07]

# Actuals (#2632): chars/4 over the realized diff 9aeee06..a453bee (113 426 chars).
actuals:
  tokens: 28357
  tasks: 3
  commits: 5

commits: 5
plan_head_before: 9aeee06d1df6762f7ebaa59bb7941d0136b925ae
plan_head_after: a453bee10bb4c16554281800c20a4ef95a82576a

tech-stack:
  added: []
  patterns:
    - "Client parser schemas typed as Record over contract keys and code unions, with type-only domain imports"
    - "Journal page state lives in the client; view and form are pure components tested with renderToStaticMarkup"
    - "A submitted stake mode stays selected, so the form never switches to another mode by itself"

key-files:
  created:
    - apps/web/app/internal/journal/journal-types.ts
    - apps/web/app/internal/journal/journal-labels.ts
    - apps/web/app/internal/journal/journal-view.tsx
    - apps/web/app/internal/journal/journal-entry-form.tsx
    - apps/web/app/internal/journal/journal-view.test.ts
  modified:
    - apps/web/app/internal/journal/journal-client.tsx
    - apps/web/app/globals.css
    - apps/web/components/design-tokens.test.ts
    - apps/web/app/internal/operations/page.tsx

key-decisions:
  - "The submitted stake mode is pinned: after a write the same mode stays selected, shown as occupied with the button disabled, instead of falling back to quarter Kelly"
  - "A 2xx answer to a write without a readable body is reported as unanswered, not as success"
  - "The parser also rejects inconsistent shapes: an unrefused preview without a stake, other preview or series order, an EMPTY state beside chains, curves on a series without settlements, a stake missing outside a cancel record"
  - "Mode radios appear only after a receipt is selected; before that the preview line asks to select one"
  - "Journal links to other pages are plain anchors with a full load, like the scanner"

patterns-established:
  - "16-06 extends JournalView after JournalEntryForm and reuses journalMutationMessage, submitJournalTrade and signedUnits"
  - "Do not set stroke-width on .journal-line in CSS: the last curve point relies on the stroke-width attribute"

requirements-completed: [JRN-01, JRN-02, JRN-03, JRN-04]  # copied from the plan; REQUIREMENTS.md is not marked, ready-ids blocks all four

coverage:
  - id: D1
    description: "Ответ журнала разбирается строго, запись уходит POST без тела и content-type, каждый код отказа имеет русский текст, семь кодов называют следующий шаг"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#parseJournalResponse: strict parsing of the read (D-19)"
        status: pass
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#write command (D-01, D-06)"
        status: pass
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#refusal and result texts (D-19, D-24)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Пометка симуляции и RiskDisclosure видны в пяти состояниях; пусто, пусто без квитанций, загрузка, обновление, устаревшие данные и недоступность различаются; role alert только при настоящем сбое или отказе"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalView: page states (D-19, D-24)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Форма Section A: только select и радиокнопки, серверный предпросмотр, режим по умолчанию, занятые режимы, отказы Келли, идентификаторы в команде"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalEntryForm: a new record (Section A, D-06, D-08)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Клиент в браузере: предвыбор и фокус по ?receipt=, один POST без тела и повторное чтение, фокус на сообщении, перезагрузка после 422, без перезагрузки после 502, устаревшие данные, повтор из «Недоступно», нет горизонтальной прокрутки на 320, 375, 768 и 1440 px"
    requirement: "JRN-01"
    verification:
      - kind: manual_procedural
        ref: "одноразовый прогон Playwright вне репозитория: настоящий код клиента и globals.css, собранные rolldown, подменённый внутренний API; 27 проверок прошли"
        status: pass
    human_judgment: true
    rationale: "Прогон шёл без Next.js, настоящего шлюза и API и не закреплён в репозитории; сквозной сценарий добавляет план 16-07"
  - id: D5
    description: "Блок стилей .journal на существующих токенах и единственная ссылка на журнал из центра операций"
    requirement: "JRN-04"
    verification:
      - kind: unit
        ref: "apps/web/components/design-tokens.test.ts#design tokens: journal block"
        status: pass
      - kind: unit
        ref: "tests/unit/journal-isolation.test.ts"
        status: pass
    human_judgment: false
  - id: D6
    description: "Журнал не представляет ставку Келли советом и не использует денежный словарь, срочность и поощряющее окрашивание"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "tests/unit/responsible-copy.test.ts#simulation vocabulary on the journal surface"
        status: pass
    human_judgment: true
    rationale: "Запреты плана помечены verification: judgment; копирайт-гард ловит только перечисленные основы"

# Metrics
duration: 25min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 05: Страница новой записи журнала Summary

**Оператор выбирает квитанцию и режим на `/internal/journal`, видит серверный предпросмотр и записывает симулированную сделку запросом без тела; все состояния и отказы названы по-русски, неожиданный ответ означает «Недоступно».**

## Performance

- **Duration:** около 25 min (отсчёт от первой записанной отметки; чтение части контекста до неё не учтено)
- **Started:** 2026-11-29T01:06:23Z
- **Completed:** 2026-11-29T01:31:00Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- `journal-types.ts`: строгий разбор чтения и результата записи (схемы `Record` по ключам и кодам контракта), чтение `?receipt=`, отправка команды только в query.
- `journal-labels.ts`: тексты UI-SPEC, словарь всех кодов отказа и ошибок запроса, итоги записи, знак для юнитов.
- `JournalView` и `JournalEntryForm`: пять состояний страницы, устаревшие данные, раздел «Новая запись» без полей ввода коэффициента, вероятности, ставки и времени.
- `JournalClient`: чтение при монтировании, предвыбор и фокус по адресу, запись, перезагрузка после 200, 201, 409 и 422, отключение записи при сбое обновления; перенаправления с адреса приложения нет.
- Блок `.journal` в конце `globals.css`, его гард и ссылка «Журнал симуляции» в центре операций.

## Task Commits

1. **Task 1: разбор, отправка и словарь** - `c060aeb` (test), `80fe0d2` (feat)
2. **Task 2: состояния, форма и клиент** - `121b28a` (test), `8c37191` (feat)
3. **Task 3: стили, гард и ссылка** - `a453bee` (feat)

**Plan metadata:** отдельный коммит `docs(16-05)`.

## TDD Gate Compliance

Обе пары `test` -> `feat` в правильном порядке; REFACTOR не понадобился. Оба RED-прогона получили `RED_EVIDENCE_OK` от `check tdd-red-evidence` (отчёт JUnit).

| Задача | RED | Семантическая оценка |
|--------|-----|----------------------|
| 1 | 94 из 104 падают | целевой тест «posts to the journal proxy without a body or a content type» выполнился и упал на длине списка вызовов: заглушка не вызывала fetch |
| 2 | 39 из 154 падают | целевой тест «chooses flat first, then quarter Kelly, then nothing» выполнился и упал на `toEqual`: заглушка возвращала null |

Заглушки исходных файлов не коммитились: коммиты `test` содержат только тесты. Тесты Task 3 написаны вместе со стилями (задача без `tdd="true"`).

## Verification

| Проверка | Результат |
|----------|-----------|
| web `app/internal/journal` после Task 2 | 154 passed |
| web `components/design-tokens.test.ts` | 115 passed |
| все тесты web | 16 файлов, 501 passed |
| весь unit-проект (включая `responsible-copy`, `scanner-guards`, `clv-evaluation-only`, `journal-isolation`) | 99 файлов, 1851 passed |
| `pnpm typecheck` | 7 из 7 |
| `pnpm lint` | 7 из 7, 0 ошибок, 9 предупреждений (столько же было до плана) |

Критерии приёмки: все коды `JOURNAL_REFUSAL_CODES` и семь текстов следующего шага проверены тестом; `journal-types.ts` и `journal-labels.ts` берут из домена только типы; в `journal-client.tsx` нет `useSearchParams`, `window.location.href` и порта 3000; `page.tsx`, `package.json` и `pnpm-lock.yaml` не менялись; `journal-ops-link` в странице операций встречается 1 раз; правило `.journal h2` присутствует.

Не запускались: `next build`, `next dev`, Playwright-набор репозитория (сценарий журнала добавляет 16-07), integration-проект. База, миграции, `.env` и работающий стек не затрагивались.

## Decisions Made

- Отправленный режим остаётся выбранным. Иначе после фиксированной записи форма сама переключилась бы на Келли ¼ с активной кнопкой, и повторный щелчок добавил бы неизменяемую строку.
- Режим по умолчанию (flat, затем Келли ¼) действует при выборе квитанции; при двух занятых режимах ничего не отмечено.
- Текста для кнопки без выбранной квитанции в UI-SPEC нет; добавлен «Чтобы увидеть предпросмотр и записать сделку, выберите квитанцию.».
- Область результата стоит вне формы: сообщение не пропадает, если после перезагрузки квитанций не осталось.
- `?receipt=` передаётся и при повторных чтениях, предвыбор делается один раз; отправляется только значение по шаблону `^[A-Za-z0-9_-]{1,200}$` (длина взята из `JOURNAL_ID_PATTERN`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Молчаливое переключение режима после записи**
- **Found during:** Task 2
- **Issue:** правило режима по умолчанию, применённое после перезагрузки, выбрало бы другой режим той же квитанции с активной кнопкой.
- **Fix:** отправленный выбор закрепляется до смены квитанции или режима оператором.
- **Files modified:** journal-client.tsx, journal-entry-form.tsx
- **Verification:** unit-тест «keeps an explicit choice that became occupied» и браузерный прогон.
- **Committed in:** `8c37191`

**2. [Rule 2 - Missing Critical] Согласованность ответа и нечитаемый успех**
- **Found during:** Task 1
- **Issue:** проверка только ключей и кодов пропустила бы ответ, при котором страница показала бы пустую ставку или пустой журнал рядом с записями; успех без тела выглядел бы подтверждённой записью.
- **Fix:** проверки связей полей и порядка; такой успех получает текст о неполученном ответе.
- **Files modified:** journal-types.ts, journal-labels.ts
- **Verification:** unit-тесты на каждый случай.
- **Committed in:** `80fe0d2`

**3. [Rule 2 - Missing Critical] Правила CSS сверх таблицы UI-SPEC**
- **Found during:** Task 3
- **Issue:** без `minmax(0, 1fr)` и ширины `select` длинные названия могли бы расширить страницу на 320 px; `.sr-only` в области прокрутки нужен позиционированный предок.
- **Fix:** `.journal .panel--grid`, `.journal select, .journal fieldset`, `position: relative` у `.journal-scroll`.
- **Files modified:** apps/web/app/globals.css
- **Verification:** браузерный прогон на четырёх ширинах: прокрутки вбок нет, цели не ниже 44 px, радио 20 на 20 px.
- **Committed in:** `a453bee`

---

**Total deviations:** 3 auto-fixed (3 missing critical). **Impact:** файлы только из `files_modified`.

## Issues Encountered

- Копирайт-гард поймал основу «гарант» в комментарии формы; комментарий переписан до коммита.
- Допущение плана остаётся: длинный список квитанций показывается без постраничного вывода.

## Known Stubs

| Файл | Что временно | Кто закрывает |
|------|--------------|---------------|
| apps/web/app/internal/journal/journal-view.tsx | серии и история сделок пока не выводятся: данные прочитаны и проверены, записанная сделка видна только по занятому режиму и сообщению (минимальный список из 16-01 убран) | 16-06 |

Запись 31 в `.planning/WINDOWS.md` (минимальное тело страницы) отмечена исправленной; добавлена запись 32 об этой заглушке.

## Authentication Gates

Нет.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 16-06: добавить разделы серий и истории после `JournalEntryForm` в `JournalView`; стили `.journal-counts`, `.journal-rows`, `.journal-chart`, `.journal-table`, `.journal-correction`, `button.journal-danger` готовы. Компонент `Chip` пока локален в `journal-view.tsx`: при импорте разделов из него вынести чип, чтобы не получить цикл.
- 16-07: сквозная проверка через настоящий шлюз.
- JRN-01..JRN-04 остаются `Pending`: их объявляют и следующие планы фазы.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Шесть файлов каталога журнала найдены на диске; коммиты `c060aeb`, `80fe0d2`, `121b28a`, `8c37191` и `a453bee` являются предками HEAD и найдены `check evaluation-scope` для плана 16-05.
