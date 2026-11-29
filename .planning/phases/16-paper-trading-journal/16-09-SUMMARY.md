---
phase: 16-paper-trading-journal
plan: 09
subsystem: ui
tags: [methodology, model-card, responsible-gambling, copy-guard, kelly, paper-trading, vitest]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-01: JOURNAL_POLICY_V1, JOURNAL_KELLY_VERSION, journal web directories"
provides:
  - MODEL_CARD.journal, section id journal, policies.journal and policies.kelly, model-card-v1.5.0
  - "/methodology sections #journal and #journal-technical"
  - money-operation category and journalSurfaceSources in tests/unit/responsible-copy.test.ts
affects: [16-05, 16-06, 16-07]

# Actuals (#2632): chars/4 over the diff f306bad..eb93665 (36 595 chars).
actuals:
  tokens: 9149
  tasks: 2
  commits: 2

commits: 2
plan_head_before: f306bad70b2257e092ee6dfb9e1af8d853d2fa25
plan_head_after: eb936657d6c3c36ea60a2a1b7747d56ca0c9319a

tech-stack:
  added: []
  patterns:
    - "Methodology texts of the journal live in MODEL_CARD.journal; numbers and versions come from the journal domain constants"
    - "The journal surface (two web directories plus MODEL_CARD.journal) is scanned with every Russian category plus the money-operation category"

key-files:
  created: []
  modified:
    - packages/domain/src/methodology/model-card.ts
    - apps/web/app/methodology/page.tsx
    - tests/unit/model-card.test.ts
    - tests/unit/inner-pages-design-ui.test.tsx
    - tests/e2e/methodology.spec.ts
    - tests/unit/responsible-copy.test.ts

key-decisions:
  - "model-card-v1.5.0 takes effect on 2026-11-29, the execution date"
  - "The Russian Asian-handicap line of MODEL_CARD.journal.formulas renders as plain text, the five formulas render in code"
  - "The only exception on the journal surface is the existing disclosure; the scanner's other approved sentence stays prohibited there"

patterns-established:
  - "Plans 16-05 and 16-06: no prohibited stems in any .ts or .tsx of the two journal web directories, comments included"

requirements-completed: [JRN-02, JRN-03]  # copied from the plan; REQUIREMENTS.md marks an ID only after every plan declaring it has a SUMMARY

coverage:
  - id: D1
    description: "/methodology содержит раздел journal между clv и responsible-use с journal-policy-v1, kelly-v1, определениями yield, ROI и просадки, исключениями и воротами выборки; версия model-card-v1.5.0; фраза о распределении банка заменена"
    requirement: "JRN-02"
    verification:
      - kind: unit
        ref: "tests/unit/model-card.test.ts#model card journal block (Phase 16, D-25)"
        status: pass
      - kind: unit
        ref: "tests/unit/inner-pages-design-ui.test.tsx#methodology design markup"
        status: pass
      - kind: e2e
        ref: "tests/e2e/methodology.spec.ts (обновлён, запускается в 16-07)"
        status: unknown
    human_judgment: true
    rationale: "Разметка проверена статическим рендером; в браузере и на ширине 320 px страница в этом плане не открывалась"
  - id: D2
    description: "Нарушение словаря симуляции в web-каталогах журнала или в MODEL_CARD.journal роняет unit-набор; прежние категории, одобренные фразы и источники сканера не менялись"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "tests/unit/responsible-copy.test.ts#simulation vocabulary on the journal surface"
        status: pass
    human_judgment: false

# Metrics
duration: 11min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 09: Методология и словарь симуляции Summary

**Раздел `#journal` в методологии с `model-card-v1.5.0`, числа и версии которого берутся из `journal-policy-v1` и `kelly-v1`, и копирайт-гард поверхности журнала с категорией денежных операций.**

## Performance

- **Duration:** около 11 min (отсчёт от первой записанной отметки; чтение контекста до неё не учтено)
- **Started:** 2026-11-29T00:16:36Z
- **Completed:** 2026-11-29T00:27:13Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- `MODEL_CARD.journal`: вступление, восемь пунктов метода, три ограничения, шесть строк формул дословно из UI-SPEC; id `journal` в `MODEL_CARD_SECTION_IDS`; `policies.journal` и `policies.kelly`; запись v1.5.0 в начале истории изменений.
- `/methodology`: секция `#journal` последней в сетке карточек после CLV, блок `#journal-technical`; ссылок на `/internal/journal` нет (D-08).
- Фраза о персонализированном распределении банка в `#responsible-use-technical` заменена; фраза о модели в `#what-is-excluded` не менялась.
- Копирайт-гард: категория денежных операций, `journalSurfaceSources()`, положительные и отрицательные примеры из UI-SPEC, проверка чистой поверхности и синтетического нарушения.

## Task Commits

1. **Task 1: раздел методологии о журнале и версия карточки модели** - `b67878e` (feat)
2. **Task 2: словарь симуляции в копирайт-гарде** - `eb93665` (test)

**Plan metadata:** отдельный коммит `docs(16-09)`.

## Verification

| Проверка | Результат |
|----------|-----------|
| `model-card`, `inner-pages-design-ui` после правки тестов и до правки кода | 12 падений (ожидаемо) |
| `model-card`, `inner-pages-design-ui`, `clv-evaluation-only` | 61 passed |
| `pnpm --filter @bet-stats/domain build`, `pnpm --filter @bet-stats/web typecheck` | без ошибок |
| `responsible-copy`, `scanner-guards`, `clv-evaluation-only` | 72 passed |
| `pnpm test`, первый прогон | 1850 passed, 1 failed (`worker-entry-guard`, лимит 15 с); web-тесты из-за этого не запустились |
| `worker-entry-guard` отдельно | 2 passed |
| весь unit-проект повторно | 99 файлов, 1851 passed |
| тесты web отдельно | 15 файлов, 338 passed |
| `pnpm typecheck` | 7 из 7 |
| `pnpm lint` | 0 ошибок, 9 предупреждений |

Критерии приёмки: `model-card-v1.5.0` в `model-card.ts` 2 раза; `journal-technical` в `page.tsx` 1 раз; «персонализированное распределение банка» 1 раз; в diff `responsible-copy.test.ts` нет удалённых строк; все названные планом примеры есть в тесте и зелёные. `package.json` и `pnpm-lock.yaml` не менялись.

Не запускались: Playwright (`methodology.spec.ts` обновлён, прогон в 16-07), integration-проект, `next build`. Миграции не менялись и не применялись.

## Decisions Made

- Дата вступления v1.5.0 это дата выполнения, 2026-11-29.
- Строка об азиатском гандикапе входит в `formulas`, как задано планом, но выводится обычным текстом, а не в `code`.
- Формулы обёрнуты в именованную область по образцу раздела расширенных рынков.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Число записей истории в e2e**
- **Found during:** Task 1
- **Issue:** план назвал в `methodology.spec.ts` только `sectionNames`, а там же стоит `toHaveCount(6)` для истории изменений; с записью v1.5.0 тест упал бы.
- **Fix:** ожидается 7.
- **Files modified:** tests/e2e/methodology.spec.ts
- **Verification:** unit-тест подтверждает семь версий истории; сам e2e не запускался.
- **Committed in:** `b67878e`

**Total deviations:** 1 auto-fixed (1 bug). **Impact:** объём не расширен.

## Guard Limits

- Основы заданы UI-SPEC и ловят не все формы: «вывести», «выведите», «снимите» не срабатывают.
- Левая граница ловит и безобидные слова с теми же основами («выводы», «выводится», «снято»): в журнале их использовать нельзя.
- Новая категория не действует на страницу методологии целиком, на запись v1.5.0 в истории изменений, на фразу в `#responsible-use-technical` и на ссылку в центре операций.

## Issues Encountered

Один прогон `pnpm test` упал на `tests/unit/worker-entry-guard.test.ts`: дочерний процесс прерван по лимиту 15 с. Повторы без изменений кода зелёные. Вероятная причина (нагрузка) не проверялась; записано в `deferred-items.md`.

## Authentication Gates

Нет.

## User Setup Required

None - no external service configuration required.

## Known Stubs

Новых заглушек нет.

## Next Phase Readiness

- 16-06 может ссылаться на `/methodology#journal` («Как считаются показатели»).
- 16-05 и 16-06 пишут тексты под новым гардом.
- 16-07 запускает `tests/e2e/methodology.spec.ts`.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Шесть изменённых файлов найдены на диске; коммиты `b67878e` и `eb93665` являются предками HEAD.
