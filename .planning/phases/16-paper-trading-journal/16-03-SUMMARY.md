---
phase: 16-paper-trading-journal
plan: 03
subsystem: testing
tags: [csrf, same-origin, operator-gateway, hmac, nextjs-route-handler, static-guard, typescript-ast, vitest]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-01: journal proxy, isSameOriginMutation, gateway protected prefixes and x-operator-gateway-host stamp, JournalModule"
provides:
  - signature and same-origin matrix of the journal web proxy
  - journal boundary tests of the real operator gateway process, including the operator_session cookie entry
  - tests/unit/journal-isolation.test.ts guarding PaperTrade access, API module imports and public web imports and links
affects: [16-04, 16-05, 16-06, 16-07, 16-09]

# Actuals (#2632): chars/4 over the diff b1871fc..e93075d (36 310 chars).
actuals:
  tokens: 9078
  tasks: 2
  commits: 2

commits: 2
plan_head_before: b1871fc3e22640c8c7c342569e17fb84c8627d29
plan_head_after: e93075d086d47fe321082996d6cd56040d62747e

tech-stack:
  added: []
  patterns:
    - "Static isolation rules as pure functions over a source map, each proven on synthetic violations before the real tree"
    - "Comments are removed by the TypeScript printer, so a comment marker inside a string cannot hide code"

key-files:
  created:
    - "apps/web/app/internal-api/journal/[[...path]]/route.test.ts"
    - tests/unit/journal-isolation.test.ts
  modified:
    - tests/unit/operator-gateway.test.ts
    - tests/integration/operator-gateway.test.ts

key-decisions:
  - "The isolation guard also flags the quoted delegate name paperTrade (bracket access), beyond the three patterns named by the plan"
  - "route.ts was not changed: the perimeter matrix found no defect in it"

patterns-established:
  - "A new journal file must satisfy journal-isolation: PaperTrade only in apps/api/src/modules/journal, journal addresses in web only in the journal directories and the operations page"

requirements-completed: [JRN-04, JRN-01]  # copied from the plan; REQUIREMENTS.md marks an ID only after every plan declaring it has a SUMMARY

coverage:
  - id: D1
    description: "Прокси журнала принимает только подписанные запросы закрытого списка маршрутов; запись с чужого источника получает 403 SAME_ORIGIN_REQUIRED без обращения к API, любой сбой подписи даёт единый 404"
    requirement: "JRN-04"
    verification:
      - kind: unit
        ref: "apps/web/app/internal-api/journal/[[...path]]/route.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Настоящий процесс шлюза отвечает 401 на пути журнала без реквизитов, заменяет клиентский x-operator-gateway-host своим штампом (Basic и cookie operator_session) и не ставит его на публичных путях"
    requirement: "JRN-04"
    verification:
      - kind: integration
        ref: "tests/integration/operator-gateway.test.ts#operator gateway journal boundary"
        status: pass
      - kind: unit
        ref: "tests/unit/operator-gateway.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "Нарушение изоляции (доступ к PaperTrade вне модуля журнала, импорт модуля не из app.module.ts, импорт или ссылка из публичной части web) роняет unit-набор"
    requirement: "JRN-04"
    verification:
      - kind: unit
        ref: "tests/unit/journal-isolation.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Данные журнала не показываются публично и не используются для отбора, ранжирования, прогнозов и расчётов; крайние случаи JRN-04 (резервные копии, логи) проверены"
    requirement: "JRN-04"
    verification: []
    human_judgment: true
    rationale: "Запреты плана помечены verification: judgment, а пробой JRN-04 крайние случаи не классифицированы (unclassified, unresolved). Статический гард не видит непрямые каналы и перечисленные в разделе Guard Limits обходы"

# Metrics
duration: 12min
completed: 2026-11-28
status: complete
---

# Phase 16 Plan 03: Периметр и изоляция журнала Summary

**Матрица подписи и same-origin на прокси и настоящем шлюзе плюс статический гард, который роняет unit-набор при любом выходе PaperTrade или адресов журнала за операторскую границу.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-11-28T23:36:31Z
- **Completed:** 2026-11-28T23:48:16Z
- **Tasks:** 2
- **Files modified:** 4 (2 новых, 2 расширенных), только тесты

## Accomplishments

- `route.test.ts` прокси журнала: пересылка только с `x-operator-credential` (без субъекта), тело записи не читается и не пересылается, порты по умолчанию в `Origin`, матрица подписи (404), матрица same-origin (403), закрытый список маршрутов, 502 `JOURNAL_UNAVAILABLE`, `cache-control` на всех ответах.
- Тесты шлюза: пути журнала защищены, похожие остаются публичными; настоящий процесс заменяет клиентский штамп и ставит его при входе по cookie `operator_session`.
- `journal-isolation.test.ts`: четыре правила (D-23, D-08), красные и зелёные синтетические случаи, проверка реального дерева против пустого прохода.
- Проверка источника не добавлялась к существующим операторским POST; их код, тесты и ожидания не менялись (D-03).

## Task Commits

1. **Task 1: матрица подписи и same-origin на прокси и шлюзе** - `b6966ec` (test)
2. **Task 2: гард изоляции PaperTrade и отсутствия публичных ссылок** - `e93075d` (test)

**Plan metadata:** отдельный коммит `docs(16-03)`.

## Verification

| Проверка | Результат |
|----------|-----------|
| web: `app/internal-api/journal` и `app/internal-api/operations` | 36 passed (2 файла) |
| unit `operator-gateway.test.ts` | 23 passed |
| integration `operator-gateway.test.ts` (настоящий процесс) | 23 passed |
| `journal-isolation`, `scanner-guards`, `clv-evaluation-only` | 71 passed |
| `responsible-copy`, `clv-evaluation-only` после добавления web-теста | 40 passed |
| весь unit-проект | 99 файлов, 1825 passed, код выхода 0 |
| все тесты web | 338 passed |
| `pnpm typecheck` (после Task 1) | 7 из 7 |
| `pnpm lint` (после Task 1) | 0 ошибок, 9 предупреждений; файлов журнала среди отфильтрованных строк нет |

**Проверка, что новые тесты способны упасть.** Реализация уже существовала после 16-01, поэтому тесты прошли с первого запуска. Дополнительно внесены 11 дефектов без записи в репозиторий (web: подмена в памяти Vite-плагином; шлюз: изменённая копия во временном каталоге): убрана проверка `Sec-Fetch-Site`, оставлен запрет только `cross-site`, убрано сравнение `Origin`, убран вызов same-origin, пересылается субъект, теряется query, не проверяется подпись; у шлюза убран штамп, сохраняется клиентский штамп, пути журнала публичны, нет штампа при входе по cookie. Каждый дефект дал падающие тесты.

Критерии приёмки обеих задач проверены. Интеграционные наборы с PostgreSQL, Playwright и `next build` не запускались: план не менял боевой код. Миграции не применялись.

## Decisions Made

- Кроме трёх шаблонов плана гард помечает и имя делегата в кавычках (`client["paperTrade"]`).
- Комментарии удаляет принтер TypeScript, а не регулярное выражение из `scanner-guards`: строка с `/*` не может спрятать код после себя (есть синтетический случай).
- `route.ts` не менялся: дефектов матрица не нашла (файл значился в `files_modified` на случай исправления).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Обход гарда через скобочный доступ**
- **Found during:** Task 2
- **Issue:** три названных планом шаблона не ловят `client["paperTrade"]`.
- **Fix:** добавлен шаблон имени делегата в кавычках и синтетический случай.
- **Files modified:** tests/unit/journal-isolation.test.ts
- **Verification:** 71 passed.
- **Committed in:** `e93075d`

**Total deviations:** 1 auto-fixed (1 missing critical). **Impact:** объём не расширен.

## Guard Limits

Что `journal-isolation.test.ts` не видит:

- файлы вне `src`, `app`, `lib`, `components` проектов `packages`, `apps`, `workers` (в том числе `scripts/`, `infra/`, миграции, `next.config.ts`);
- делегат, полученный деструктуризацией (`const { paperTrade } = client`) или вычисляемым именем;
- адрес журнала в тексте из `packages`, который выводит публичная страница (правило ссылок действует на `apps/web`, как задано планом);
- использование чистых функций `packages/domain/src/journal` другими модулями (правила охраняют таблицу, API-модуль и web-каталоги);
- непрямые каналы: резервные копии и логи.

Допущение edge probe по JRN-04 (unclassified, unresolved, «review manually») остаётся нерешённым до проверки фазы.

## Issues Encountered

**Дефект вне объёма плана, не исправлялся.** Операторский шлюз падает от некорректной процент-последовательности в любой cookie: `parseCookies` в `infra/operator-gateway/server.mjs` бросает `URIError`, процесс завершается с кодом 1. Аутентификация не нужна, путь любой. Подтверждено на отдельном процессе шлюза с фиктивным upstream; запущенный стек не затрагивался. Дефект есть с `3e6be9f` (2026-11-07). Записан в `deferred-items.md`, нужна отдельная quick-задача.

T-16-16 (CSRF на существующих операторских POST) принят по плану и уже записан в `deferred-items.md`.

## Authentication Gates

Нет.

## User Setup Required

None - no external service configuration required.

## Known Stubs

Новых заглушек нет.

## Next Phase Readiness

- Планы 16-04, 16-05, 16-06 пишутся под действующими гардами. 16-05 добавляет ссылку на журнал только в `apps/web/app/internal/operations/page.tsx`.
- Клиентский код web вне каталогов журнала не должен называть переменные или поля `paperTrades` и обращаться к `.paperTrade`: гард сочтёт это доступом к таблице.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-28*

## Self-Check: PASSED

Четыре файла тестов и этот SUMMARY найдены на диске; коммиты `b6966ec` и `e93075d` являются предками HEAD.
