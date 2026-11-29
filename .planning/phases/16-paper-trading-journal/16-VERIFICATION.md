---
phase: 16-paper-trading-journal
verified: 2026-11-29T11:54:53Z
status: human_needed
score: 69/77 must-haves verified
covered_files:
  - ".planning/phases/16-paper-trading-journal/16-01-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-01-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-02-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-02-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-03-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-03-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-04-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-04-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-05-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-05-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-06-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-06-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-07-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-07-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-08-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-08-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-09-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-09-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-10-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-10-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-11-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-11-SUMMARY.md"
  - "apps/api/src/app.module.ts"
  - "apps/api/src/modules/journal/journal.controller.ts"
  - "apps/api/src/modules/journal/journal.module.ts"
  - "apps/api/src/modules/journal/journal.repository.ts"
  - "apps/api/src/modules/journal/journal.service.ts"
  - "apps/web/app/globals.css"
  - "apps/web/app/internal-api/journal/[[...path]]/route.test.ts"
  - "apps/web/app/internal-api/journal/[[...path]]/route.ts"
  - "apps/web/app/internal/journal/journal-charts.tsx"
  - "apps/web/app/internal/journal/journal-client.tsx"
  - "apps/web/app/internal/journal/journal-entry-form.tsx"
  - "apps/web/app/internal/journal/journal-labels.ts"
  - "apps/web/app/internal/journal/journal-series.tsx"
  - "apps/web/app/internal/journal/journal-trades.tsx"
  - "apps/web/app/internal/journal/journal-types.ts"
  - "apps/web/app/internal/journal/journal-view.test.ts"
  - "apps/web/app/internal/journal/journal-view.tsx"
  - "apps/web/app/internal/journal/page.tsx"
  - "apps/web/app/internal/operations/page.tsx"
  - "apps/web/app/methodology/page.tsx"
  - "apps/web/components/design-tokens.test.ts"
  - "apps/web/src/security/operator-proxy-authorization.ts"
  - "docs/journal-operator.md"
  - "infra/operator-gateway/security.mjs"
  - "infra/operator-gateway/server.mjs"
  - "package.json"
  - "packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql"
  - "packages/database/prisma/schema.prisma"
  - "packages/database/src/generated/prisma/browser.ts"
  - "packages/database/src/generated/prisma/client.ts"
  - "packages/database/src/generated/prisma/internal/class.ts"
  - "packages/database/src/generated/prisma/internal/prismaNamespace.ts"
  - "packages/database/src/generated/prisma/internal/prismaNamespaceBrowser.ts"
  - "packages/database/src/generated/prisma/models.ts"
  - "packages/database/src/generated/prisma/models/Fixture.ts"
  - "packages/database/src/generated/prisma/models/PaperTrade.ts"
  - "packages/database/src/generated/prisma/models/ValueReceipt.ts"
  - "packages/domain/src/index.ts"
  - "packages/domain/src/journal/admission.ts"
  - "packages/domain/src/journal/contract.ts"
  - "packages/domain/src/journal/kelly.ts"
  - "packages/domain/src/journal/policy.ts"
  - "packages/domain/src/journal/statistics.ts"
  - "packages/domain/src/methodology/model-card.ts"
  - "scripts/verify-release-integration.mjs"
  - "tests/e2e/journal-gateway.spec.ts"
  - "tests/e2e/methodology.spec.ts"
  - "tests/helpers/journal-seed.ts"
  - "tests/integration/calibration-fit-data-parity.test.ts"
  - "tests/integration/calibration-full-loop.test.ts"
  - "tests/integration/calibration-runtime.test.ts"
  - "tests/integration/calibration-schema.test.ts"
  - "tests/integration/forecast-calibration-api.test.ts"
  - "tests/integration/journal-api.test.ts"
  - "tests/integration/journal-schema.test.ts"
  - "tests/integration/journal-tracer.test.ts"
  - "tests/integration/migration-empty.test.ts"
  - "tests/integration/mutation-rejection.test.ts"
  - "tests/integration/operator-gateway.test.ts"
  - "tests/unit/inner-pages-design-ui.test.tsx"
  - "tests/unit/journal-admission.test.ts"
  - "tests/unit/journal-isolation.test.ts"
  - "tests/unit/journal-kelly.test.ts"
  - "tests/unit/journal-statistics.test.ts"
  - "tests/unit/model-card.test.ts"
  - "tests/unit/operator-gateway.test.ts"
  - "tests/unit/responsible-copy.test.ts"
covered_digest: "v4:sha256:e745baffd6df57099415815a92f06f258087a49e19ac8f7e18547c142980d2c9"
behavior_unverified: 4
overrides_applied: 1
overrides:
  - must_have: "Триггер отклоняет вставку после начала матча и после появления результата или расчёта, а также квитанцию не VALUE_CANDIDATE и снимок не ISSUED, не PRODUCTION или вида INITIAL"
    reason: "Правило переноса начавшегося матча соблюдает приложение. Недостающая проверка триггера важна только при прямой SQL-вставке, а такой доступ к базе позволяет удалить и сам триггер (T-16-32). Опубликованная миграция заморожена (D-20); пункт остаётся в deferred-items.md. Задокументированные ложные допуски самого приложения (T-16-33, T-16-37, T-16-38) этим исключением не покрываются."
    accepted_by: "Vlad (выбор поручен ассистенту: «реши сам»)"
    accepted_at: "2026-11-29T11:53:58Z"
re_verification:
  previous_status: gaps_found
  previous_score: 56/67
  gaps_closed:
    - "Пробел 2: pnpm test:integration:docker зелёный (896 из 896 по прогону исполнителя 16-11); e2e-часть truth 07-6 переведена в PRESENT_BEHAVIOR_UNVERIFIED"
    - "Пробел 1 в части приложения: truths 02-8 и 04-6, перенос начавшегося матча больше не открывает отмену, смену режима и новую запись"
    - "Пробел 1 в части базы: truth 08-3 принят как PASSED (override); код триггера не менялся"
  gaps_remaining: []
  regressions: []
decision_coverage:
  honored: 25
  total: 25
  not_honored: []
advisory:
  - finding: "Задание integration в CI ограничено timeout-minutes: 25, локальный прогон набора занял около 27,6 минуты; ветка main опережает origin на 83 коммита, код фазы на CI не прогонялся"
    category: other
    reason: "Если раннер не уложится в предел, задание с mutation-rejection (критерий SC3) будет отменено. Разрешается отправкой ветки и проверкой длительности задания"
    evidence_status: "локальная длительность из 16-11-SUMMARY; прогона на раннере CI нет"
  - finding: "Вне журнала: после переноса начавшегося матча в будущее приём коэффициентов снова принимает книги, а расчёт отбирает их по текущему времени начала"
    category: other
    reason: "Квитанции, поданные во время матча, могут попасть в сканер и расчёт value. Журнал такие квитанции отклоняет. Вне объёма фазы 16; разрешается отдельной задачей"
    evidence_status: "тест плана 16-10 создаёт квитанцию после переноса; влияние на расчёт выведено чтением кода и не прогонялось"
human_verification:
  - test: "Свежая резервная копия до первого запуска стека с новым кодом, затем prisma migrate deploy, пересборка образов шлюза, web и api, перезапуск шлюза; открыть /internal/journal через шлюз"
    expected: "Миграция 20261128_phase16_paper_trades применена, журнал открывается с пометкой симуляции, запись и отмена проходят"
    why_human: "Изменение постоянной базы с односторонней миграцией требует подтверждения"
  - test: "На телефоне или в эмуляции раскрыть список квитанций с длинными названиями; пройти страницу в светлой, тёмной и forced-colors темах (truth 07-2)"
    expected: "Пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны"
    why_human: "Нативный список и читаемость графика не проверяются автоматически"
  - test: "Принять или отклонить: отменённые и перенесённые матчи остаются в ожидании и занимают слот; нет постраничного вывода; нет CLV"
    expected: "Явное решение по каждому пункту"
    why_human: "Решения приняты агентом по поручению"
  - test: "Принять или отклонить ужесточения планировщика: смена режима проходит полный отбор D-05; отказы FIXTURE_NOT_SCHEDULED, RECEIPT_NOT_SETTLEABLE, RECEIPT_DATA_UNAVAILABLE, TRADE_NOT_FOUND, TRADE_NOT_CORRECTABLE, TRADE_ALREADY_SUPERSEDED; x-operator-actor не пересылается"
    expected: "Явное решение по каждому; отклонённое заводится как пробел"
    why_human: "Этих ограничений нет в CONTEXT.md"
  - test: "Подтвердить или отклонить P-01..P-04, две изменённые строки интерфейса и принятые риски T-16-32..T-16-34, T-16-37, T-16-38"
    expected: "Зафиксированное решение"
    why_human: "Отдельного подтверждения нет; override по truth 08-3 эти решения не подтверждает"
  - test: "Разобрать четыре пункта edge probe JRN-01..JRN-04 и запреты уровня judgment"
    expected: "Каждый отмечен как покрытый тестами или заведён как пробел"
    why_human: "Проба не классифицировала случаи; запреты требуют суждения"
  - test: "Выполнить tests/e2e/journal-gateway.spec.ts и tests/e2e/methodology.spec.ts на release-стеке на текущем коде (truths 07-1, 07-3, 07-4, 07-6; фокус из 05-12 и 06-10)"
    expected: "Все тесты проходят в обоих проектах; фокус и предвыбор квитанции ведут себя по описанию; запрос записи при предвыборе не отправляется"
    why_human: "Docker и сборки в проверке запрещены; после плана 16-10 e2e не запускались"
  - test: "Задержать ответ записи и проверить кнопки при успехе, отказе и обрыве сети (truth 05-5)"
    expected: "Все мутации отключены на время запроса и включаются после него"
    why_human: "Цикл отправки не покрыт тестами"
  - test: "Решить по T-16-17 (повтор подписанного запроса) и WR-02 (встраивание во фрейм): исправлять или принять"
    expected: "Зафиксированное решение"
    why_human: "Принятие риска делает разработчик"
  - test: "После разрешённой отправки ветки проверить задание integration в CI"
    expected: "Набор проходит и укладывается в предел задания"
    why_human: "Внешний сервис; push исполнителям был запрещён"
behavior_unverified_items:
  - truth: "Во время отправки мутации кнопка показывает «Запись…», все кнопки мутаций отключены (план 16-05)"
    test: "Задержать ответ POST /internal-api/journal/trades, нажать запись, затем дать ответ с успехом, отказом и обрывом сети"
    expected: "Пока запрос идёт, все кнопки мутаций отключены и повторная отправка невозможна; после любого исхода и повторного чтения кнопки снова включены"
    why_human: "Тесты отрисовывают представление с заданным pending; цикл write в journal-client.tsx ни один тест не исполняет"
  - truth: "?receipt= предвыбирает доступную квитанцию и переводит фокус на select (план 16-05)"
    test: "Открыть /internal/journal?receipt=<id> через шлюз"
    expected: "Квитанция выбрана, фокус на select, запрос записи не отправлен"
    why_human: "Фокус проверяет только e2e на release-стеке, который в этой проверке не запускался"
  - truth: "Кнопки исправления только при correctable; фокус переходит на заголовок панели и возвращается на триггер (план 16-06)"
    test: "С клавиатуры открыть и закрыть панели отмены и смены режима, подтвердить исправление"
    expected: "Фокус на заголовке панели, после закрытия на триггере, после успеха на сообщении"
    why_human: "Переходы фокуса проверяет только e2e на release-стеке, который в этой проверке не запускался"
  - truth: "Полный набор typecheck, lint, unit, интеграционные тесты на Docker и сборка зелёные, e2e журнала и методологии проходят локально и входят в verify:release (план 16-07)"
    test: "На release-стеке выполнить tests/e2e/journal-gateway.spec.ts и tests/e2e/methodology.spec.ts (playwright.phase06.config.ts, NEXT_DIST_DIR=.next-e2e)"
    expected: "Все тесты проходят в обоих проектах на текущем коде"
    why_human: "Интеграционная часть и включение в verify:release подтверждены; e2e после плана 16-10 не запускались (test-results/.last-run.json датирован 06:05, до изменений 16-10)"
---

# Phase 16: Paper-Trading Journal — отчёт о верификации

**Цель фазы:** The operator validates the whole value loop without wagering — recording simulated trades against immutable receipts and reading honest bankroll, drawdown, ROI, and yield statistics with append-only corrections.
**Проверено:** 2026-11-29T11:54:53Z (код проверен на `cb121dc`; до `aa31cf7` менялись только файлы `.planning`)
**Статус:** human_needed
**Повторная проверка:** да, после планов 16-10 и 16-11

## Краткий вывод

Три критерия успеха ROADMAP и требования JRN-01..JRN-04 выполнены. Из двух прежних пробелов один закрыт, второй закрыт частично:

1. **Красный интеграционный гейт — закрыт.** Четырём тестам калибровки задан тайм-аут, гонка в `calibration-runtime.test.ts` исправлена, полный прогон исполнителя зелёный.
2. **WR-01 против D-21 — закрыт в приложении; часть о триггере принята исключением.** API отклоняет отмену, смену режима и новую запись после переноса начавшегося матча. Триггер `guard_paper_trade` по-прежнему принимает прямую SQL-вставку в этом случае; truth 08-3 засчитан как PASSED (override).

Первый проход этой повторной проверки дал `gaps_found`, 68/77. После добавления override пробелов не осталось. Статус `human_needed`: есть пункты проверки человеком и четыре truth без проверки поведения.

## Источники свидетельств

| Свидетельство | Как получено |
|---|---|
| `vitest run --project unit`: 99 файлов, 1881 из 1881 | запущено в этой проверке на `cb121dc` |
| web: 16 файлов, 565 из 565 | запущено в этой проверке |
| ESLint `apps/api/src/modules/journal` и `packages/domain/src/journal`: код 0 | запущено в этой проверке |
| Сценарии переноса на собранном `packages/domain/dist` (собран после последней правки исходника) | запущено в этой проверке |
| `pnpm test:integration:docker` на `3d6a60c`: 90 файлов, 896 из 896 | сообщено исполнителем 16-11. Косвенно подтверждено кэшем Vitest (`results.json`, изменён 11:23:08Z): для всех 90 существующих интеграционных файлов записан проход, сумма длительностей 1538 с. Кэш не содержит числа тестов и объединяет результаты разных запусков |
| typecheck, lint, сборка на `3d6a60c` | только сообщение исполнителя; в этой проверке сборки запрещены |
| После `3d6a60c` изменения только в `.planning` | `git diff --stat 3d6a60c..HEAD` |
| e2e на release-стеке | не запускались после 16-10; свидетельства для текущего кода нет |

## Goal Achievement

### Критерии успеха ROADMAP

| # | Критерий | Статус | Свидетельство |
|---|---|---|---|
| SC1 | Запись симулированной сделки по неизменяемой квитанции, flat и дробный Келли не больше 1/4 | VERIFIED | `kelly.ts`, CHECK миграции, `journal.repository.ts:305-326, 373-382`; unit запущены, `journal-api` и `journal-tracer` прошли в гейте |
| SC2 | Кривые банкролла и юнитов, просадка, ROI, yield, знаменатели с возвратами, ворота выборки, исключение pending и void | VERIFIED | регрессия: в `statistics.ts` изменён только расчёт `correctable`; unit и web запущены |
| SC3 | Только добавление и исправления замещением (тест отклонения изменения в CI), пометка симуляции без глаголов пополнения и вывода, нет утечки в публичные модели | VERIFIED | триггер и `mutation-rejection.test.ts` не менялись; задание `integration` в `.github/workflows/ci.yml` настроено; `responsible-copy`, `journal-isolation` запущены. Риск тайм-аута CI см. Advisory |

### Пробел 1: полная проверка

| Пункт `missing` прошлой проверки | Результат | Свидетельство |
|---|---|---|
| Хранить `kickoffAtRecord` и отказывать после сохранённого или текущего времени | выполнен | `journal.repository.ts:379`; `admission.ts:176-178, 193`; `statistics.ts:314` |
| Правило новой записи по матчу с прежним наступившим временем | выполнен | `admission.ts:137-152, 163`; CTE `sightings` в обоих запросах (`journal.repository.ts:167-180, 245-259`) |
| Тест переноса начавшегося матча | выполнен | `journal-api.test.ts`, тесты с префиксом `reschedule:` (строки 863-1033), unit-тесты домена |
| Явное решение о честном переносе и защита в триггере | закрыт override в части триггера | защита в триггере отсутствует и принята исключением; P-01 о честном переносе принят планировщиком и отдельно не подтверждён |

Прогон доменных правил (прежнее начало 2026-12-01 18:00Z, сейчас 19:00Z, новое 2026-12-08):

```text
cancel, started then moved (stored key)            FIXTURE_STARTED
cancel, stored key only, no history                FIXTURE_STARTED
new record, started then moved                     FIXTURE_STARTED
move seen before K1: new record before and after   ok
move seen before K1: cancel before K1              ok
move seen before K1: cancel after K1 (P-01)        FIXTURE_STARTED
successor stored K2, cancel after K1               ok
row without key, started then moved                FIXTURE_STARTED
unreadable stored kickoff                          FIXTURE_STARTED
row without key and no history at all              ok   (ограничение)
new record, moved with no history at all           ok   (ограничение)
```

Две последние строки достижимы только без единого свидетельства о прежнем времени. Писатели синхронизации (`fixtures-sync.service.ts:241`, `workers/data-sync/src/jobs/fixtures.ts:299`) добавляют строку `FixtureProvenance` вместе с обновлением матча, поэтому на обычном пути история есть. Остальные принятые ограничения перечислены в `docs/journal-operator.md`, раздел «Перенос матча»: ранний `lastUpdated`, дедупликация ответа, потеря раннего свидетельства, прямая SQL-вставка.

Тест о двух SQL-запросах не изменён: в diff `journal-api.test.ts` с `7f03839` нет удалённых строк. `.skip`, `.only`, `.todo` в трёх изменённых тестовых файлах журнала не найдены. `git diff 7f03839..HEAD -- packages/database/prisma` пуст.

### Пробел 2: полная проверка

| Проверка | Результат |
|---|---|
| Тайм-аут `120_000` у четырёх названных тестов, по одной изменённой строке в файле | подтверждено `git diff -U0 7f03839` |
| `vitest.config.ts` и проверки не менялись | подтверждено |
| Вне плана: `calibration-runtime.test.ts` (quick 261129-gee) | после `completed` задание перечитывается; проверки не менялись |
| Полный набор зелёный | сообщено исполнителем, косвенно подтверждено кэшем Vitest; unit и web повторены здесь |

### Truths планов

| ID | Truth (сокращённо) | Статус | Свидетельство |
|---|---|---|---|
| 01-1..01-7 | Трассирующий путь, same-origin, 404 без подписи, источник коэффициента, миграция, нет субъекта, CLV-гард | VERIFIED (7) | регрессия: артефакты и связи проходят, unit, web и гейт зелёные |
| 02-1..02-7 | Отбор, f*, ставка Келли, статусы, исключения, ворота, кривые | VERIFIED (7) | unit запущены; 02-1 дополнен правилом переноса |
| 02-8 | Исправление только для действующей записи до начала матча и расчёта; цепочки сохраняют всё | VERIFIED | раньше FAILED; `admission.ts:186-196`, unit запущены, `reschedule:` прошли в гейте |
| 03-1..03-5 | Защищённые пути, CSRF-матрица, изоляция, CLV-гард | VERIFIED (5) | регрессия; изменение `server.mjs` (cookie, `fa8d12d`) защищённые префиксы не затронуло |
| 04-1..04-5, 04-7 | Два запроса, головной расчёт, единый отбор, ставка, идемпотентность, нет CLI | VERIFIED (6) | `journal.service.ts:136-151` не менялся; гейт зелёный |
| 04-6 | Отмена и смена режима только до начала матча и расчёта | VERIFIED | раньше FAILED; `journal.repository.ts:357-364` под advisory lock |
| 05-1..05-4, 05-6..05-11, 05-13, 05-14 | Состояния страницы, форма, тексты, ссылка, переносы | VERIFIED (12) | web запущены; изменены две строки текста |
| 05-5 | Во время отправки «Запись…», кнопки отключены | PRESENT_BEHAVIOR_UNVERIFIED | цикл отправки тестами не исполняется |
| 05-12 | `?receipt=` предвыбирает и переводит фокус | PRESENT_BEHAVIOR_UNVERIFIED | фокус только в e2e |
| 06-1..06-9, 06-11 | Серии, ворота, кривые, таблица, история | VERIFIED (10) | регрессия; web запущены |
| 06-10 | Кнопки только при correctable, фокус и отправка | PRESENT_BEHAVIOR_UNVERIFIED | фокус только в e2e |
| 07-1 | Overflow backstop | insufficient_spec | прогон известен только из SUMMARY 16-07 |
| 07-2 | Long-text backstop мобильного select | insufficient_spec | ручная проверка не выполнялась |
| 07-3 | Gateway backstop в браузере | insufficient_spec | прогон известен только из SUMMARY 16-07 |
| 07-4 | Accessibility backstop | insufficient_spec | прогон известен только из SUMMARY 16-07 |
| 07-5 | Инструкция оператора | VERIFIED | `docs/journal-operator.md`; устаревшая строка WR-03 и неполный порядок действий IN-10 |
| 07-6 | Полный гейт зелёный, e2e проходят локально и входят в `verify:release` | PRESENT_BEHAVIOR_UNVERIFIED | раньше FAILED; гейт зелёный и включение подтверждены, e2e на текущем коде не запускались |
| 08-1, 08-2, 08-4 | Append-only, слот, клиент Prisma | VERIFIED (3) | миграция и схема не менялись |
| 08-3 | Триггер отклоняет вставку после начала матча, результата, расчёта и при неверной квитанции | PASSED (override) | перенесённый начавшийся матч триггер принимает; остальные ветви доказаны прямым SQL. Override: правило соблюдает приложение, миграция заморожена (D-20); `Vlad (выбор поручен ассистенту: «реши сам»)`, 2026-11-29T11:53:58Z |
| 09-1, 09-2 | Методология, словарь | VERIFIED (2) | unit запущены |
| 10-1 | Каждая новая строка хранит `kickoffAtRecord` | VERIFIED | `journal.repository.ts:312-313, 364, 379`; `cancelTerms` строки 98-101 |
| 10-2 | После сохранённого или текущего времени отмена и замена отклоняются, `correctable` false | VERIFIED | unit запущены; `reschedule:` прошли в гейте |
| 10-3 | Новая запись отклоняется после прежнего времени без заранее увиденного расписания, и без прежних сделок | VERIFIED | `admission.ts:149-152`; тесты обеих форм провайдера; пути JSON совпадают с `normalize.ts` обоих провайдеров |
| 10-4 | Честный перенос до прежнего времени | VERIFIED | unit и `reschedule:` (строки 901, 951, 972) |
| 10-5 | Строка без ключа судится по времени и истории; нечитаемое значение запрещает исправление | VERIFIED | unit; строки 885, 919, 1005 |
| 10-6 | Вывод результата не меняется, слот занят | VERIFIED | расчёт статуса в `statistics.ts` не менялся |
| 10-7 | Чтение двумя запросами, миграции не менялись | VERIFIED | пустой diff `prisma`; тест о двух запросах |
| 11-1 | Явные тайм-ауты четырёх тестов | VERIFIED | diff |
| 11-2 | Гейт без e2e зелёный на коде после 16-10 | VERIFIED | см. «Источники свидетельств»: интеграции и сборка не повторялись здесь |
| 11-3 | Только одноразовые контейнеры, чужие ресурсы не удаляются | VERIFIED | `verify-release-integration.mjs` создаёт контейнеры с уникальными именами и удаляет только их. Условие «при нехватке места не начинать» не наступало; о действиях во время прогонов известно из SUMMARY |

**Score:** 69/77 (3 критерия ROADMAP и 66 из 74 truths планов, из них 1 PASSED (override)). FAILED: 0. Present, behavior-unverified: 4. Abstain (insufficient_spec): 4.

### Применённый override (truth 08-3)

| Проверка записи | Результат |
|---|---|
| Обязательные поля `must_have`, `reason`, `accepted_by`, `accepted_at` | заполнены |
| Совпадение с truth 16-08 №3 | 100% слов override есть в truth, 81,5% слов truth есть в override (не совпали идентификаторы в скобках); порог 80% пройден |
| Неоднозначность | нет: следующий по близости из 74 truths даёт 40,9% |
| Область действия | только truth 08-3; фактическое отклонение одно: триггер не видит прежнее время начала |
| Происхождение | запись добавил оркестратор. По его сообщению, на вопрос «Как закрыть пробел с триггером: Принять исключение или Новая миграция?» пользователь ответил «реши сам», и оркестратор выбрал исключение. Выбор сделал ассистент по поручению, а не пользователь лично; верификатор переписку независимо не видел |

Текст записи верификатор не менял. Override не подтверждает P-01..P-04 (хотя P-04 касается того же триггера) и не принимает другие риски.

Уточнение к `reason`: фраза «Обойти его можно только прямой SQL-вставкой» шире фактов. Это верно для разрыва между триггером и приложением, но само приложение тоже может принять новую запись после переноса начавшегося матча в задокументированных случаях: ранний `lastUpdated` провайдера, дедупликация ответа, потеря раннего свидетельства, отсутствие истории расписания (T-16-33, T-16-37, T-16-38), а прежнее время проверяется по часам API до вставки и триггером не перепроверяется. Эти случаи override не покрывает; они вынесены в пункт 5 проверки человеком. Защита уровня базы остаётся в `deferred-items.md`.

### Решения P-01..P-04

Отдельного подтверждения пользователя нет. Ему было сказано: «Запуск исполнения я буду считать их принятием, если не скажете иначе», после чего он попросил выполнить планы. Считать ли это подтверждением, верификатор не решает. Эта формулировка не покрывала триггерную часть truth 08-3: она решена отдельно записью override (см. выше). `16-10-SUMMARY.md`, `STATE.md`, `16-UI-SPEC.md` и `16-SECURITY.md` по-прежнему описывают решения или связанные риски как не подтверждённые.

### Запреты (judgment-tier)

Вердикты не являются авторитетными: каждый запрет требует решения человека (`unverified-prohibition — human review recommended`).

| Запрет | Оценка | Основание |
|---|---|---|
| 16-01: не записывать и не переписывать, когда исход может быть известен; не принимать коэффициент, ставку, время | прежнее нарушение через API устранено; остаются задокументированные ограничения (неполная история расписания, прямой SQL) | см. пробел 1 |
| 16-01: не сохранять личность оператора, не передавать данные за контур | соблюдён | регрессия, гард изоляции |
| 16-02, 16-06: нет yield и ROI ниже порога и общих итогов | соблюдён | код показа не менялся |
| 16-02, 16-06: не скрывать проигранные, заменённые, отменённые сделки | соблюдён | история не менялась |
| 16-03: нет публичного показа и использования результатов журнала | соблюдён | `journal-isolation.test.ts` запущен |
| 16-05: Келли не совет; без денежного словаря и поощряющих цветов | соблюдён | копирайт-гард запущен |
| 16-10: не менять миграцию и схему | соблюдён | пустой diff |
| 16-10: не менять приём коэффициентов, расчёт, синхронизацию, приём результатов | соблюдён | в диапазоне `3b9a7e7..9557eb2` этих файлов нет; изменения `odds` и `settlement-pipeline` пришли отдельным коммитом `16d0547` |
| 16-10: не записывать override, не объявлять 08-3 и P-01..P-04 принятыми без решения пользователя | соблюдён планом | исполнители override не записывали; он добавлен после проверки по поручению пользователя; P-01..P-04 «ожидают подтверждения» |

### Advisory (New Scope, Unevidenced)

| # | Находка | Категория | Почему не блокирует |
|---|---|---|---|
| 1 | Предел 25 минут задания `integration` в CI меньше локальной длительности около 27,6 минуты; код фазы на CI не прогонялся | other | прогона на раннере нет |
| 2 | После переноса начавшегося матча приём коэффициентов вне журнала снова открыт | other | вне объёма фазы; влияние на расчёт не прогонялось |

## Required Artifacts

`verify.artifacts`: планы 16-01..16-09 прошли (код 0), 16-10 4 из 4, 16-11 4 из 4.

| Артефакт | Назначение | Статус |
|---|---|---|
| `packages/domain/src/journal/admission.ts` | `journalKickoffReached`, `isJournalTradeFrozen`, отбор и исправления | VERIFIED, используется репозиторием, сервисом и `statistics.ts` |
| `apps/api/src/modules/journal/journal.repository.ts` | запись `kickoffAtRecord`, чтение истории расписания | VERIFIED |
| `tests/integration/journal-api.test.ts` | проверки переноса на PostgreSQL | VERIFIED |
| `docs/journal-operator.md` | раздел «Перенос матча» | VERIFIED с замечаниями WR-03 и IN-10 |
| четыре файла `tests/integration/*calibration*` | явные тайм-ауты | VERIFIED |
| остальные артефакты планов 16-01..16-09 | см. прошлую проверку | VERIFIED (регрессия) |

## Key Link Verification

`verify.key-links`: все планы прошли (код 0). Новые связи: репозиторий -> `admission.ts` (под advisory lock), `statistics.ts` -> `isJournalTradeFrozen`, репозиторий -> `FixtureProvenance`, `package.json` -> `verify-release-integration.mjs`. Статус WIRED.

## Data-Flow Trace (Level 4)

| Данные | Источник | Статус |
|---|---|---|
| История расписания | три писателя (`fixtures-sync.service.ts`, `jobs/fixtures.ts`, `provider-fixture-resolver.ts`) сохраняют `raw` провайдера в `FixtureProvenance`; поля `utcDate` и `fixture.date` совпадают с CTE | FLOWING |
| `kickoffAtRecord` | факты, прошедшие отбор под блокировкой, или цель исправления -> `PaperTrade.receipt` -> оба запроса | FLOWING |
| Серии, список квитанций, цепочки | как в прошлой проверке | FLOWING |

## Behavioral Spot-Checks

| Поведение | Команда | Результат | Статус |
|---|---|---|---|
| Весь unit-проект | `pnpm exec vitest run --project unit` | 1881 из 1881 | PASS |
| Web | `pnpm --filter @bet-stats/web test` | 565 из 565 | PASS |
| Исправление и запись после переноса начавшегося матча отклоняются | временный скрипт на `dist` | `FIXTURE_STARTED` | PASS |
| Прямая SQL-вставка после переноса отклоняется | чтение миграции (Docker запрещён) | проверки прежнего времени нет | FAIL, принято override |
| Интеграционные тесты | не запускались | — | SKIP |
| e2e | не запускались | — | SKIP |

## Probe Execution

Фаза не объявляет probe-скриптов; шаг не применяется.

## Test Quality Audit

| Тесты | Требования | Отключённые | Круговые | Замечание |
|---|---|---|---|---|
| `journal-admission`, `journal-statistics` | JRN-01, JRN-03 | 0 | не найдено | значения и порядок отказов; по сводке 16-10 были красными до кода, порядок коммитов `test` -> `fix` подтверждён |
| `journal-api` (`reschedule:`) | JRN-01, JRN-03 | 0 | не найдено | строки `FixtureProvenance` создаёт сам тест; форма совпадает с боевой |
| `journal-view.test.ts` | JRN-02, JRN-03 | 0 | не найдено | эффекты клиента не покрыты |
| калибровка | гейт | 0 | не проверялось | изменены только тайм-ауты и повторное чтение задания |
| `journal-gateway.spec.ts` | JRN-01..04 | 0 | не найдено | не входит в GitHub CI, после 16-10 не запускался |

## Requirements Coverage

ID во frontmatter планов (16-10: JRN-01, JRN-03; 16-11: все четыре) и в `REQUIREMENTS.md` (строки 69-72 и 129-132) совпадают; осиротевших требований нет.

| Требование | Планы | Описание | Статус | Свидетельство и замечание |
|---|---|---|---|---|
| JRN-01 | 01-05, 07, 08, 10, 11 | запись симулированной сделки по неизменяемой квитанции, flat и Келли не больше 1/4 | SATISFIED | SC1; защита времени в базе неполна (08-3) |
| JRN-02 | 02, 04-07, 09, 11 | кривые, просадка, ROI, yield, знаменатели, ворота, исключения | SATISFIED | SC2; отображение в браузере на текущем коде не перепроверено |
| JRN-03 | 01, 02, 04-11 | только добавление с замещением; пометка симуляции и словарь | SATISFIED | SC3; `TRUNCATE` не запрещён (IN-04) |
| JRN-04 | 01, 03, 05, 07, 11 | нет утечки в публичные модели и контур приватности | SATISFIED | `journal-isolation` запущен |

После первого прохода оркестратор вернул в `REQUIREMENTS.md` все четыре в `Gaps Found` (`aa31cf7`). По тексту требований они выполнены; когда менять отметку при статусе `human_needed`, решает оркестратор. Пометка ROADMAP «journal shows CLV per trade» не реализована намеренно (D-18).

### Decision Coverage

All trackable CONTEXT.md decisions are honored by shipped artifacts (25/25).

## Anti-Patterns Found

Маркеров `TBD`, `FIXME`, `XXX`, `TODO`, `HACK` в изменённых и журнальных файлах не найдено.

| Файл | Строка | Находка | Уровень |
|---|---|---|---|
| миграция `20261128_phase16_paper_trades` | 80-86 | триггер не видит прежнее время начала (08-3) | принято override |
| `infra/operator-gateway/server.mjs`, `apps/web/next.config.ts` | — | WR-02: нет `X-Frame-Options` и `frame-ancestors` | WARNING |
| `docs/journal-operator.md` | 125 | WR-03: исправленный дефект cookie назван действующим | WARNING |
| `docs/journal-operator.md` | раздел «Перенос матча» | IN-10: отмена или замена до синхронизации сохраняет старое время и может закрыть матч; порядок действий неполон | WARNING |
| `journal-labels.ts`, `model-card.ts` | — | IN-11: часть текстов обещает действие «до начала матча» без учёта прежнего времени | Info |
| `apps/web/app/methodology/page.tsx` | 169 | IN-01: «советом.Финансовые» | WARNING |
| `16-SECURITY.md` T-16-17 | — | повтор подписанного запроса после отмены добавляет сделку | WARNING, открыт |
| `16-REVIEW-DISPOSITION.md` | — | WR-01 числится `open`, хотя новый обзор считает его закрытым на уровне приложения | Info |
| прочие IN и `16-UI-REVIEW.md` | — | см. отчёты | Info / WARNING |

Суждение по WR-02 прежнее: буквально D-03 и truth 01-2 выполнены, цель обходится кликджекингом; в браузере не воспроизводилось.

## Требуется проверка человеком

### 1. Миграция постоянной базы
**Test:** Свежая резервная копия до первого запуска стека с новым кодом, затем `pnpm --filter @bet-stats/database exec prisma migrate deploy`, пересборка образов шлюза, web и api, перезапуск шлюза; открыть `/internal/journal` через шлюз.
**Expected:** Миграция `20261128_phase16_paper_trades` применена, журнал открывается с пометкой симуляции, запись и отмена проходят.
**Why human:** Изменение постоянной базы с односторонней миграцией требует подтверждения.

### 2. Мобильный список и темы
**Test:** На телефоне или в эмуляции раскрыть список квитанций с длинными названиями; пройти страницу в светлой, тёмной и forced-colors темах.
**Expected:** Пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны.
**Why human:** Нативный список и читаемость графика не проверяются автоматически.

### 3. Принять или отклонить ограничения
**Test:** Отменённые и перенесённые матчи остаются «в ожидании» и занимают слот; нет постраничного вывода; нет CLV.
**Expected:** Явное решение по каждому пункту.
**Why human:** Решения приняты агентом по поручению.

### 4. Ужесточения планировщика (планы 16-01..16-09)
**Test:** (1) смена режима проходит полный отбор D-05; (2) отказы `FIXTURE_NOT_SCHEDULED`, `RECEIPT_NOT_SETTLEABLE`, `RECEIPT_DATA_UNAVAILABLE`; (3) отказы `TRADE_NOT_FOUND`, `TRADE_NOT_CORRECTABLE`, `TRADE_ALREADY_SUPERSEDED`; (4) `x-operator-actor` не пересылается.
**Expected:** Явное решение по каждому; отклонённое заводится как пробел.
**Why human:** Этих ограничений нет в CONTEXT.md.

### 5. Решения P-01..P-04 и поправка UI-SPEC
**Test:** Подтвердить или отклонить правила переноса матча, две изменённые строки интерфейса и принятые ими риски (T-16-32..T-16-34, T-16-37, T-16-38).
**Expected:** Зафиксированное решение.
**Why human:** Отдельного подтверждения нет; D-05 и D-21 перенос не описывают; override по truth 08-3 эти решения не подтверждает.

### 6. Edge probe и запреты judgment
**Test:** Разобрать четыре пункта edge probe JRN-01..JRN-04 и таблицу запретов выше.
**Expected:** Каждый отмечен как покрытый тестами или заведён как пробел.
**Why human:** Проба не классифицировала случаи; запреты требуют суждения.

### 7. Повторный прогон e2e
**Test:** `tests/e2e/journal-gateway.spec.ts` и `tests/e2e/methodology.spec.ts` на release-стеке на текущем коде.
**Expected:** Все тесты проходят в обоих проектах (truths 07-1, 07-3, 07-4, 07-6; фокус из 05-12 и 06-10).
**Why human:** В этой проверке Docker и сборки запрещены.

### 8. Блокировка кнопок во время отправки
**Test:** Задержать ответ записи и проверить кнопки при успехе, отказе и обрыве сети.
**Expected:** Все мутации отключены на время запроса и включаются после него.
**Why human:** Цикл отправки не покрыт тестами.

### 9. Открытые вопросы безопасности
**Test:** Решить по T-16-17 и WR-02: исправлять или принять.
**Expected:** Зафиксированное решение.
**Why human:** Принятие риска делает разработчик.

### 10. Задание integration на CI
**Test:** После разрешённой отправки ветки проверить задание `integration`.
**Expected:** Набор проходит и укладывается в предел задания.
**Why human:** Внешний сервис; push исполнителям был запрещён.

## Сводка пробелов

Открытых пробелов нет. Truth 08-3 принят как PASSED (override), прочие must-have не имеют статуса FAILED. Фаза не получает `passed`, пока открыты пункты проверки человеком, четыре truth без проверки поведения и четыре backstop со статусом insufficient_spec.

---

_Verified: 2026-11-29T11:54:53Z_
_Verifier: Claude (gsd-verifier)_
