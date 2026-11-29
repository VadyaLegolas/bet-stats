---
phase: 16-paper-trading-journal
plan: 07
subsystem: testing
tags: [paper-trading, playwright, e2e, operator-gateway, same-origin, axe, accessibility, operator-docs, release-gate]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-03: protected gateway prefixes and the same-origin check; 16-04: full GET response and POST corrections; 16-05 and 16-06: journal page, series, curves, history and its selectors"
provides:
  - tests/e2e/journal-gateway.spec.ts with the «gateway:» and «backstop:» groups, part of verify:release
  - docs/journal-operator.md
  - release gate results of phase 16, including the red integration gate
affects: [phase-16-verification]

# Actuals (#2632): chars/4 over the realized diff 7db7559..345ca1b (60 463 chars).
actuals:
  tokens: 15116
  tasks: 3
  commits: 3

commits: 3
plan_head_before: 7db755971c2b81835b31adead873eebe7457425e
plan_head_after: 345ca1b6e6605a0f0b47935c274360fb10c737aa

tech-stack:
  added: []
  patterns:
    - "Journal e2e compares every shared figure with an answer of GET /internal-api/journal and looks up rows inside the chain of its own match"
    - "Layout backstops compare both document widths with the requested width, because a mobile viewport widens around overflowing content"

key-files:
  created:
    - tests/e2e/journal-gateway.spec.ts
    - docs/journal-operator.md
  modified:
    - package.json
    - .planning/phases/16-paper-trading-journal/deferred-items.md

key-decisions:
  - "E2e runs of this plan set NEXT_DIST_DIR=.next-e2e, so the release stack does not build into apps/web/.next"
  - "The backstop group is serial: the layout and theme test reads the settled trade the keyboard test produces"
  - "The long price of the e2e seed has 20 fraction digits, the longest scale the odds contract accepts"
  - "The red integration gate is recorded as red: no timeout, test or configuration was changed"
  - "Dangling Docker volumes left by the test runners were not removed: ownership of each volume was not verified"

patterns-established:
  - "A browser check of a foreign origin uses a real form on a localhost page; header variants use node:http, where Origin and Sec-Fetch-Site can be set freely"

requirements-completed: [JRN-01, JRN-02, JRN-03, JRN-04]  # copied from the plan frontmatter

coverage:
  - id: D1
    description: "Через настоящий шлюз в браузере проходят запись, повтор (200, одна строка квитанции), смена режима на Келли ¼ и отмена; цепочка своего матча показывает «Заменена», «Отменена оператором» и «Запись об отмене»"
    requirement: "JRN-01"
    verification:
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#gateway: the operator records a trade, repeats it, changes the stake mode and cancels"
        status: pass
    human_judgment: false
  - id: D2
    description: "Форма другого origin и запросы с чужим Origin, без Origin и cross-site получают 403, неподписанный запрос к web 404, без реквизитов 401; число строк PaperTrade не меняется; 403 показан русским текстом"
    requirement: "JRN-01"
    verification:
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#gateway: another origin is refused with 403 and an unsigned or anonymous request never reaches the journal"
        status: pass
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#gateway: a 403 answer to the page is shown in Russian without the raw code"
        status: pass
    human_judgment: false
  - id: D3
    description: "Панели исправления работают с клавиатуры с возвратом фокуса и без нарушений axe до расчёта; после настоящего расчёта серия показывает банкролл, ворота «Недостаточно данных: N из 30», две кривые и таблицу по числу points"
    requirement: "JRN-02"
    verification:
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#backstop: the correction panels work from the keyboard before the result, and the settled series shows it"
        status: pass
    human_judgment: false
  - id: D4
    description: "320, 375, 768 и 1440 px и текст 200 процентов без горизонтальной прокрутки страницы, прокручиваемая таблица, видимые линии и пунктиры в светлой, тёмной и forced-colors темах, axe в светлой и тёмной, цели не ниже 44 px"
    requirement: "JRN-04"
    verification:
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#backstop: four widths and 200 percent text, light, dark and forced colors, axe and 44 px targets"
        status: pass
    human_judgment: false
  - id: D5
    description: "Записка оператора и журнал в verify:release"
    requirement: "JRN-03"
    verification:
      - kind: e2e
        ref: "playwright.phase06.config.ts, список спецификаций verify:release: 74 passed"
        status: pass
      - kind: other
        ref: "grep обязательных фраз в docs/journal-operator.md (миграция, migrate deploy, Host, пять ограничений)"
        status: pass
    human_judgment: true
    rationale: "Команды резервной копии и обновления из записки не выполнялись: постоянная база и compose-контейнеры не трогались"
  - id: D6
    description: "Полный гейт фазы: typecheck, lint, unit, интеграционные тесты на Docker, сборка"
    verification:
      - kind: unit
        ref: "pnpm typecheck && pnpm lint && pnpm test"
        status: pass
      - kind: other
        ref: "pnpm build"
        status: pass
      - kind: integration
        ref: "pnpm test:integration:docker: 866 passed, 4 failed (Test timed out in 5000ms), 29.6 min"
        status: fail
    human_judgment: true
    rationale: "Интеграционный гейт красный; падения воспроизведены на коммите d5939dd, решение о приёмке принимает человек"
  - id: D7
    description: "Применение миграции 20261128_phase16_paper_trades к постоянной базе, нативный список на мобильном, принятие ограничений и ужесточений, крайние случаи edge probe и запреты уровня judgment"
    verification: []
    human_judgment: true
    rationale: "Изменение постоянной базы требует подтверждения; остальное не проверяется автоматически или требует решения пользователя"

# Metrics
duration: 93min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 07: Сквозное доказательство журнала и гейт фазы Summary

**Журнал проверен в браузере через настоящий шлюз на release-стеке (запись, повтор, исправления, 403 чужому источнику, расчёт, узкие экраны, темы, клавиатура), записка оператора написана; интеграционный гейт красный из-за 4 тайм-аутов калибровки, которые воспроизводятся до фазы.**

## Гейт фазы: НЕ зелёный полностью

`pnpm test:integration:docker` не прошёл. Критерий приёмки «четыре автоматические команды завершаются успешно» и пункт `must_haves` о полном зелёном наборе не выполнены.

| Прогон | Результат |
|--------|-----------|
| Первый, лимит 20 минут (по плану) | прерван лимитом, код 124 через 1204 с; по правилу плана это провал гейта |
| Второй, тот же набор с большим пределом | код 1, `Test Files 4 failed \| 85 passed (89)`, `Tests 4 failed \| 866 passed (870)`, `Duration 1753.65s` |
| Те же 4 файла на `d5939dd` (до фазы) | `Tests 4 failed \| 24 passed (28)` |
| Те же 4 файла на HEAD | `Tests 4 failed \| 24 passed (28)` |
| Диагностика на HEAD с `--testTimeout=60000` (не гейт) | `Test Files 4 passed (4)`, `Tests 28 passed (28)` |

Все четыре падения это `Error: Test timed out in 5000ms.`:

- `tests/integration/calibration-full-loop.test.ts:143` «the V1 forecast stayed uncalibrated through every step and no frozen table changed during the whole loop»
- `tests/integration/calibration-schema.test.ts:220` «rejects malformed identity, market, method, event type and shape»
- `tests/integration/forecast-calibration-api.test.ts:351` «reads never write: the six frozen tables and both calibration tables are unchanged by list and get»
- `tests/integration/calibration-fit-data-parity.test.ts:83` «reads never write: frozen tables and calibrator tables are byte-identical before and after both reads»

Файлы `journal-api`, `journal-schema`, `journal-tracer`, `mutation-rejection` и `migration-empty` входят в 85 прошедших. Тесты, тайм-ауты и конфигурация не менялись.

## Performance

- **Duration:** около 93 min, большая часть это прогоны тестов
- **Started:** 2026-11-29T03:33:52Z
- **Completed:** 2026-11-29T05:07:48Z
- **Tasks:** 3
- **Files modified:** 4

## Accomplishments

- `journal-gateway.spec.ts`: пять тестов в проектах desktop-chromium и mobile-chromium; шлюз `infra/operator-gateway/server.mjs` запускается отдельным процессом перед production-сборкой web.
- Дефектов вёрстки и разметки спецификация не нашла: `globals.css` и файлы журнала не менялись. Способность детекторов переполнения и малых целей падать проверена временной копией спецификации с испорченными стилями (2 passed, копия удалена).
- `docs/journal-operator.md`: вход через шлюз, same-origin и неизменный `Host`, резервная копия и порядок миграции для локального и контейнерного окружения, запись и исправления, ограничения.
- `verify:release` включает спецификацию журнала после `operations-gateway.spec.ts`.

## Task Commits

1. **Task 1: сквозные действия через настоящий шлюз** - `beffce4` (test)
2. **Task 2: backstop-проверки** - `dc57191` (test)
3. **Task 3: записка, отложенные пункты, verify:release** - `345ca1b` (chore)

**Plan metadata:** отдельный коммит `docs(16-07)`.

## Files Created/Modified

- `tests/e2e/journal-gateway.spec.ts` - сквозные и backstop-проверки
- `docs/journal-operator.md` - инструкция оператору
- `package.json` - только список спецификаций `verify:release`; зависимости и `pnpm-lock.yaml` не менялись
- `.planning/phases/16-paper-trading-journal/deferred-items.md` - добавлены наблюдения, прежние пункты сохранены

## Verification

| Проверка | Результат |
|----------|-----------|
| `--list` спецификации | 6 тестов после Task 1, 10 после Task 2 |
| `-g "gateway:"` | 6 passed (оба проекта) |
| web unit: `design-tokens.test.ts`, `app/internal/journal` | 2 файла, 333 passed |
| `journal-gateway`, `methodology`, `operations-gateway` | 18 passed |
| весь список спецификаций `verify:release` на `playwright.phase06.config.ts` | 74 passed |
| `grep -c journal-gateway.spec.ts package.json` | 1 |
| `pnpm typecheck` | 7 из 7 |
| `pnpm lint` | 7 из 7, 0 ошибок, 9 предупреждений (столько же было до фазы по данным 16-05 и 16-06) |
| `pnpm test` | unit 99 файлов, 1851 passed; web 16 файлов, 565 passed |
| `pnpm test:integration:docker` | **не пройден**, см. раздел выше |
| `pnpm build` | 7 из 7, и из кэша Turbo, и с `TURBO_FORCE=true` без кэша |

Не запускались: `pnpm verify:release` одной командой (его части запускались по отдельности; `pnpm install --frozen-lockfile`, проверка схемы и `verify:scanner` не запускались), Playwright по `playwright.config.ts` и `playwright.ci.config.ts`.

Постоянная база и compose-контейнеры разработчика не менялись: миграции применялись только в одноразовых контейнерах тестов. Миграция `PaperTrade` не редактировалась.

## Decisions Made

Пункты из `key-decisions` приняты при выполнении; пользователь их отдельно не подтверждал.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Коэффициент сида длиннее допустимого**
- **Found during:** Task 1, первый прогон
- **Issue:** 40 знаков дробной части; сид падал с `INVALID_DECIMAL_ODDS` (предел 20), 2 failed, 4 did not run.
- **Fix:** `2.41234567890123456789`.
- **Files modified:** tests/e2e/journal-gateway.spec.ts
- **Verification:** 6 passed.
- **Committed in:** `beffce4`

### Прочие отклонения

- Интеграционный гейт не пройден (см. выше). Попыток исправления не было: файлы вне списка плана.
- Из списка `files` не менялись `tests/helpers/journal-seed.ts`, `globals.css` и три файла журнала: изменения не понадобились.
- К командам Playwright добавлена переменная `NEXT_DIST_DIR=.next-e2e`. После таких прогонов `apps/web/next-env.d.ts` возвращён к исходному содержимому командой `next typegen` (хэш совпал); в коммиты он не попал.
- Сверх плана: прогон всего списка спецификаций `verify:release`, сборка без кэша, проверка детекторов, проверка типов спецификации временным tsconfig.
- Для сравнения с `d5939dd` создана копия в `.worktrees/baseline-d5939dd` (`git archive`, `pnpm install --offline --frozen-lockfile`) и после прогона удалена.

**Total deviations:** 1 auto-fixed (1 bug). **Impact:** объём не расширен; гейт фазы остаётся с одним красным шагом.

## Issues Encountered

- Первый интеграционный прогон, прерванный лимитом, оставил три своих тестовых контейнера; они удалены.
- Тестовые раннеры удаляют контейнеры без томов: 47 анонимных томов созданы с начала выполнения плана, всего неиспользуемых около 2,9 ГБ. Не удалялись.
- На диске `C:` в конце выполнения оставалось меньше 1 ГБ (перед вторым интеграционным прогоном 2,5 ГБ); причина расхода не устанавливалась.
- Проверка типов временным tsconfig не нашла ошибок в новой спецификации, но показала две прежние ошибки в импортируемых файлах: `tests/e2e/live-provider-stack.ts:153` (TS18046) и `tests/helpers/extended-markets-seed.ts:281` (TS2352). Каталог `tests` не входит в `pnpm typecheck`.

## Known Stubs

Новых заглушек нет.

## Authentication Gates

Нет.

## Проверки, оставленные пользователю

Все пункты собраны для проверки в конце фазы; ни один не выполнен и не подтверждён.

1. **Миграция постоянной базы.** Сначала свежая резервная копия, затем по `docs/journal-operator.md`: `pnpm --filter @bet-stats/database exec prisma migrate deploy`, пересборка образов шлюза, web и api, перезапуск шлюза; открыть `/internal/journal` через шлюз, записать и отменить сделку. Ожидается: миграция `20261128_phase16_paper_trades` применена, журнал открывается с пометкой симуляции. **Внимание:** `scripts/start-app.bat` и сервис `migrate` применяют миграцию сами при запуске, поэтому копию нужно сделать до первого запуска стека с новым кодом.
2. **Телефон или мобильная эмуляция.** Раскрыть список квитанций с длинными названиями команд; пройти страницу в светлой, тёмной и forced-colors темах. Ожидается: пункты списка различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны.
3. **Ограничения: принять или отклонить каждое.** Отменённые и перенесённые матчи остаются «в ожидании» и занимают слот; длинные списки без постраничного вывода; журнал не показывает CLV. Дополнительно из 16-04: после отмены или смены режима повтор исходного подписанного запроса записи в пятиминутном окне подписи добавит новую сделку.
4. **Ужесточения планировщика сверх записанных решений: принять или отклонить каждое (отклонённое завести как пробел).**
   - смена режима проходит полный отбор D-05, поэтому сделку по перекрытой квитанции или незапланированному матчу можно только отменить;
   - дополнительные отказы записи `FIXTURE_NOT_SCHEDULED`, `RECEIPT_NOT_SETTLEABLE`, `RECEIPT_DATA_UNAVAILABLE`;
   - отказы исправления `TRADE_NOT_FOUND`, `TRADE_NOT_CORRECTABLE` (замена без изменения режима и доли, отмена с другим режимом или квитанцией, исправление записи об отмене), `TRADE_ALREADY_SUPERSEDED`;
   - прокси не пересылает `x-operator-actor`, журнал не знает, кто из операторов сделал запись.
5. **Edge probe и запреты уровня judgment.** Разобрать четыре пункта JRN-01..JRN-04 (unclassified/unresolved) и запреты планов фазы без проверочного дескриптора: отметить покрытыми тестами или завести пробел.
6. **Красный интеграционный гейт.** Решить, принимается ли фаза с четырьмя прежними тайм-аутами, или сначала нужна отдельная quick-задача с явными тайм-аутами этих тестов.

## User Setup Required

Применение миграции к постоянной базе (пункт 1 выше). Новых переменных окружения и внешних сервисов нет.

## Next Phase Readiness

- Все планы фазы 16 имеют SUMMARY; фазу можно передавать на проверку с учётом красного интеграционного шага.
- Известный дефект разбора cookie в шлюзе исправляется на отдельной ветке; здесь он не менялся и не вливался.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Четыре файла плана и этот SUMMARY найдены на диске; коммиты `beffce4`, `dc57191` и `345ca1b` являются предками HEAD. Self-Check подтверждает наличие файлов и коммитов; он не отменяет красный интеграционный гейт.
