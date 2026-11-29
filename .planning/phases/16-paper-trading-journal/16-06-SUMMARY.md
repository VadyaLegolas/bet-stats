---
phase: 16-paper-trading-journal
plan: 06
subsystem: ui
tags: [paper-trading, react, inline-svg, accessibility, sample-gate, correction-chains, focus-management, css-tokens, tdd, vitest]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-02: series statistics, correction chains and stake previews; 16-04: full GET response, correctable flag and POST corrections; 16-05: strict parser, JournalView, JournalClient, journalMutationMessage and .journal CSS block; 16-09: copy guard on the journal surface and methodology section journal"
provides:
  - JournalSeriesSection and JournalChip
  - JournalCurves and the pure curveGeometry
  - JournalTrades, JournalCorrectionPanel, correctionTriggerId, row anchors trade-{id}
  - isCorrectable and the correction state of JournalClient
affects: [16-07]

# Actuals (#2632): chars/4 over the realized diff bdbca1d..8702f6a (107 400 chars).
actuals:
  tokens: 26850
  tasks: 2
  commits: 4

commits: 4
plan_head_before: bdbca1d1ca8012fe76ca2219fd500573e7859dd9
plan_head_after: 8702f6ac8228c3cfbe449007ebac09a3030aba1f

tech-stack:
  added: []
  patterns:
    - "Charts are inline SVG with pure geometry; every label is HTML outside the drawing and every value is repeated in one table per series"
    - "A figure behind a sample gate is shown only if the response flag and the response threshold both allow it"
    - "Correction panels are stateless forms; the client holds one draft, and only the correctable flag of a fresh read keeps it open"
    - "Nodes refs are passed to chain rows apart from the correction state, so the React refs lint rule stays satisfied"

key-files:
  created:
    - apps/web/app/internal/journal/journal-series.tsx
    - apps/web/app/internal/journal/journal-charts.tsx
    - apps/web/app/internal/journal/journal-trades.tsx
  modified:
    - apps/web/app/internal/journal/journal-view.tsx
    - apps/web/app/internal/journal/journal-client.tsx
    - apps/web/app/internal/journal/journal-labels.ts
    - apps/web/app/internal/journal/journal-view.test.ts
    - apps/web/app/globals.css
    - apps/web/components/design-tokens.test.ts

key-decisions:
  - "A mode change has no preselected mode; a missing one is announced with «Выберите новый режим.», and the confirmation is disabled when no mode is available"
  - "A cancelled row says «Причина отмены: …», so it cannot be confused with the «Причина: …» line of a correcting row"
  - "The zero line of the bankroll curve is drawn when the minimum is not above zero (the plan truth includes exactly zero, UI-SPEC names below zero)"
  - "Yield and ROI need both gateReached and settledCount >= sampleGate of the response, otherwise «Недостаточно данных: N из порог»"
  - "The panel closes after success, and after a 409 or 422 when the reread data no longer allow the correction; focus then goes to the message"
  - "A history row of an Asian handicap receipt names the probability «Эффективная вероятность выигрыша», as the entry form does"
  - "Cumulative unit results are signed like other results; bankroll and drawdown are shown exactly as sent"

patterns-established:
  - "16-07 can address rows by [id=\"trade-{id}\"], triggers by journal-trigger-{cancel|mode}-{id} and the open panel by #journal-correction-panel"
  - "The receipt select has no exact accessible label for Playwright getByLabel(exact): use the combobox or the select locator"

requirements-completed: [JRN-02, JRN-03]  # copied from the plan; REQUIREMENTS.md is marked only when ready-ids allows it

coverage:
  - id: D1
    description: "Две независимые серии в постоянном порядке: пять счётчиков, три состояния, банкролл, четыре значения просадки, два разреза правил расчёта, ворота выборки из ответа, без общего итога и окрашивания результата"
    requirement: "JRN-02"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalSeriesSection: counts and states (D-10, D-14, D-19)"
        status: pass
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalSeriesSection: figures and the sample gate (D-15, D-16, D-17)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Кривые банкролла и юнитов с чистой геометрией, SVG с role img и aria-label без текста внутри, таблица-дубль по числу точек в области scroll-x journal-scroll"
    requirement: "JRN-02"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#curveGeometry: pure curve geometry (D-16)"
        status: pass
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalCurves: graphs and the table (D-16, D-19)"
        status: pass
    human_judgment: false
  - id: D3
    description: "История цепочек: шесть статусов, причины, подробности, ссылки со скрытым суффиксом, кнопки только при correctable, пояснения для ожидающих и неизменяемых записей"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalTrades: correction chains (D-13, D-14, D-21, D-22)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Панели отмены и смены режима: причины и режим без значения по умолчанию, текущий и занятый режимы отключены с подписью, состав query обеих команд принимается parseJournalCommand"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalCorrectionPanel: cancel and mode change (D-21)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Клиент в браузере: фокус на заголовок и возврат на триггер, одна панель, отключение всех мутаций во время POST без тела, перезагрузка после успеха и 422, без перезагрузки после 502, фокус на сообщении в цепочке, клавиатура, 320, 375, 768 и 1440 px без прокрутки страницы"
    requirement: "JRN-03"
    verification:
      - kind: manual_procedural
        ref: "одноразовый прогон Playwright вне репозитория: настоящий код клиента и globals.css, собранные rolldown, подменённый внутренний API; 66 проверок прошли"
        status: pass
    human_judgment: true
    rationale: "Прогон шёл без Next.js, настоящего шлюза и API и не закреплён в репозитории; сквозной сценарий и визуальные проверки добавляет план 16-07"
  - id: D6
    description: "Yield и ROI выборки ниже порога и общий показатель не выдаются; заменённые, отменённые и проигранные сделки не скрываются из истории"
    requirement: "JRN-02"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#has no common yield, ROI or sum of the two series"
        status: pass
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#keeps every replaced and cancelled row visible with the reason, in chronological order inside the chain"
        status: pass
      - kind: unit
        ref: "tests/unit/responsible-copy.test.ts#simulation vocabulary on the journal surface"
        status: pass
    human_judgment: true
    rationale: "Запреты плана помечены verification: judgment; тесты проверяют перечисленные случаи, а не смысл подачи"

# Metrics
duration: 104min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 06: Серии, кривые и история журнала Summary

**Страница `/internal/journal` показывает две независимые серии с воротами выборки, SVG-кривыми и таблицей-дублем, а историю цепочек позволяет исправлять только новыми записями там, где это разрешает поле `correctable`.**

## Performance

- **Duration:** около 104 min по часам, включая паузу из-за лимита использования; активное время отдельно не измерялось
- **Started:** 2026-11-29T01:37:24Z
- **Completed:** 2026-11-29T03:21:00Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments

- `journal-series.tsx`: счётчики, состояния «нет записей», «Ничего не рассчитано» и с расчётами, банкролл и просадка, два разреза правил расчёта, предупреждение при банкролле не больше нуля.
- `journal-charts.tsx`: чистая `curveGeometry`, два графика на серию и одна таблица значений.
- `journal-trades.tsx`: все строки цепочек и одна панель отмены или смены режима без значений по умолчанию, `window.confirm` и сравнения времени начала.
- `journal-client.tsx`: единый путь записи для формы и исправлений, управление фокусом, `isCorrectable`.

## Task Commits

1. **Task 1: серии, кривые и таблица** - `5d865e3` (test), `36805bf` (feat)
2. **Task 2: история и панели исправления** - `a0c669e` (test), `8702f6a` (feat)

**Plan metadata:** отдельный коммит `docs(16-06)`.

## TDD Gate Compliance

Обе пары `test` -> `feat` в правильном порядке; REFACTOR не понадобился. Оба RED-прогона получили `RED_EVIDENCE_OK` от `check tdd-red-evidence` (отчёт JUnit).

| Задача | RED | Семантическая оценка |
|--------|-----|----------------------|
| 1 | 23 из 182 падают, все с AssertionError | целевой тест «draws one settled trade as two points...» выполнился и упал на `toEqual`: заглушка `curveGeometry` возвращала null |
| 2 | 33 из 217 падают: 32 AssertionError и один TypeError (`isCorrectable` ещё не было) | целевой тест «heads each chain with the match link...» выполнился и упал на отсутствующем разделе «Сделки» |

Заглушки исходных файлов не коммитились: коммиты `test` содержат только тесты. Два изменения тестов:

- В `5d865e3` тест 16-05 «previews the flat stake» ограничен разделом «Новая запись»: ниже на странице теперь есть подпись серии Келли.
- В `36805bf` исправлена моя проверка из `5d865e3`: запрет подстроки «ROI» совпадал с обязательным текстом «Ничего не рассчитано»; теперь проверяются подписи `<dt>`.

## Verification

| Проверка | Результат |
|----------|-----------|
| web `app/internal/journal` | 217 passed |
| все тесты web | 16 файлов, 565 passed |
| `responsible-copy`, `journal-isolation`, `scanner-guards`, `clv-evaluation-only` | 4 файла, 118 passed |
| весь unit-проект после последнего коммита | 99 файлов, 1851 passed |
| `pnpm typecheck` | 7 из 7 |
| lint web | 0 ошибок, 9 предупреждений (столько же было до плана) |
| одноразовый прогон Playwright | 66 проверок прошли |

Критерии приёмки: тесты содержат «Недостаточно данных: 29 из 30», «В этой серии записей нет.», «Ничего не рассчитано», «Значения кривых таблицей», шесть статусов, «Выберите причину.», «текущий», «режим занят другой записью» и состав query обеих команд; в разметке серий нет `tone-positive` и `tone-danger`; в `journal-trades.tsx` нет `window.confirm`, `dialog` и обращений к часам; `package.json`, `pnpm-lock.yaml` и `packages/database` не менялись.

Не запускались: `next build`, `next dev`, Playwright-набор репозитория (сценарий журнала добавляет 16-07), integration-проект. База, миграции, `.env` и работающий стек не затрагивались.

## Decisions Made

Все пункты из `key-decisions` приняты при выполнении; пользователь их отдельно не подтверждал. Дополнительно:

- Текста «Выберите новый режим.» в UI-SPEC нет; он добавлен рядом с «Выберите причину.».
- Под вариантами нового режима стоит подпись «Келли это описание модели, а не совет.» (D-12).
- Таблица и её область называются короткими именами серий «Фиксированная ставка» и «Дробный Келли».
- Во время любой записи форма новой сделки тоже показывает «Запись…»: флаг отправки общий.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Слова в ячейках таблицы-дубля рвались посередине**
- **Found during:** Task 2, браузерный прогон на 375 px
- **Issue:** глобальное правило `section { overflow-wrap: anywhere }` для экранов до 480 px наследовалось ячейками: «Не применимо» разрывалось внутри слова, колонки сжимались.
- **Fix:** `overflow-wrap: normal` у ячеек `.journal-table`; широкая таблица прокручивается в своей области.
- **Files modified:** apps/web/app/globals.css, apps/web/components/design-tokens.test.ts
- **Verification:** снимок экрана и повторный прогон на четырёх ширинах, тест блока стилей.
- **Committed in:** `8702f6a`

**2. [Rule 2 - Missing Critical] Стили выбора в цепочке и перенос длинных названий**
- **Found during:** Task 2
- **Issue:** для «рынок · выбор» 20px/600 из UI-SPEC класса не было; длинное слово в заголовке цепочки могло расширить страницу.
- **Fix:** `.journal-pick` и `.journal-chain > h3`.
- **Files modified:** apps/web/app/globals.css, apps/web/components/design-tokens.test.ts
- **Verification:** тест блока стилей, проверки ширины в браузере.
- **Committed in:** `8702f6a`

**3. [Rule 1 - Bug] Внутренний отступ панелей расходился с UI-SPEC**
- **Found during:** Task 2, снимок экрана
- **Issue:** поля `p`, `h3`, `h4` складывались с зазором сетки вместо стека 16 px; это касалось и формы из 16-05.
- **Fix:** `.journal .panel--grid > :where(h3, h4, p) { margin-block: 0; }`.
- **Files modified:** apps/web/app/globals.css
- **Verification:** повторный браузерный прогон и снимок.
- **Committed in:** `8702f6a`

**4. [Rule 2 - Missing Critical] Панель после отказа и потеря фокуса**
- **Found during:** Task 2
- **Issue:** после 409 или 422 запись может перестать быть исправимой: панель исчезла бы вместе с фокусом.
- **Fix:** `isCorrectable` по свежему ответу; панель закрывается, фокус переходит на сообщение в цепочке.
- **Files modified:** apps/web/app/internal/journal/journal-client.tsx
- **Verification:** unit-тест `isCorrectable` и браузерные проверки 422 и 502.
- **Committed in:** `8702f6a`

---

**Total deviations:** 4 auto-fixed (2 bug, 2 missing critical). **Impact:** вне `files_modified` изменены только `globals.css` и `design-tokens.test.ts`.

## Issues Encountered

- Выполнение прерывалось лимитом использования на этапе браузерной проверки Task 2; незакоммиченные изменения сохранились в рабочем дереве и закоммичены после повторной проверки.
- Сборке одноразового прогона понадобилась заглушка `node:crypto`: вне Next.js доменный barrel попадает в бандл целиком. Код репозитория из-за этого не менялся.
- Допущения плана остаются: отменённый, перенесённый или приостановленный матч оставляет сделку «в ожидании» бессрочно и занимает слот; длинная история показывается без постраничного вывода.

## Known Stubs

Новых заглушек нет. Заглушка 16-05 (серии и история не выводились) закрыта; запись 32 в `.planning/WINDOWS.md` отмечена исправленной.

## Authentication Gates

Нет.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 16-07: сквозной сценарий через настоящий шлюз (запись, смена режима, отмена, повтор, 403), визуальные проверки светлой, тёмной и forced-colors тем, клавиатура.
- Якоря и селекторы для e2e названы в `patterns-established`.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Семь файлов каталога журнала найдены на диске; коммиты `5d865e3`, `36805bf`, `a0c669e` и `8702f6a` являются предками HEAD и найдены `check evaluation-scope` для плана 16-06.
