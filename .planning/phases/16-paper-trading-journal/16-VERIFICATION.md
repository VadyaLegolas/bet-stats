---
phase: 16-paper-trading-journal
verified: 2026-11-29T05:52:00Z
status: gaps_found
score: 56/67 must-haves verified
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
  - "tests/e2e/journal-gateway.spec.ts"
  - "tests/e2e/methodology.spec.ts"
  - "tests/helpers/journal-seed.ts"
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
covered_digest: "v4:sha256:24bf49884149e41fabd64ad6b7b1c15f9709f296f058d322b21b4cda81555d4a"
behavior_unverified: 3
overrides_applied: 0
decision_coverage:
  honored: 25
  total: 25
  not_honored: []
gaps:
  - truth: "После начала матча запись, смена режима и отмена невозможны (D-21; планы 16-02, 16-04, 16-08; запрет плана 16-01)"
    status: failed
    reason: "Все временные правила сравнивают время только с текущим Fixture.kickoffUtc, а синхронизация матчей перезаписывает это поле. Если у начавшегося матча провайдер ставит новую будущую дату и результата ещё нет, доменные правила снова разрешают отмену, смену режима и новую запись по старым предматчевым коэффициентам. Воспроизведено на собранном домене."
    artifacts:
      - path: "packages/domain/src/journal/admission.ts"
        issue: "Строки 130 и 150: единственная временная проверка это now < kickoffAt (текущее значение)"
      - path: "packages/domain/src/journal/statistics.ts"
        issue: "Строка 309: correctable считается по текущему kickoffAt"
      - path: "packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql"
        issue: "Строки 80-86: триггер читает текущий Fixture.kickoffUtc"
      - path: "apps/api/src/modules/journal/journal.repository.ts"
        issue: "Строка 298: время начала на момент записи в квитанции сделки не сохраняется"
      - path: "workers/data-sync/src/jobs/fixtures.ts"
        issue: "Строка 283 (также apps/api/src/modules/fixtures/fixtures-sync.service.ts:217,232): kickoffUtc и status перезаписываются безусловно (вне объёма фазы, но это источник сценария)"
    missing:
      - "Сохранять kickoffAtRecord в PaperTrade.receipt (JSONB, миграция не нужна) и отказывать в исправлении и в correctable, если наступило сохранённое или текущее время начала"
      - "Правило для новой записи по матчу, у которого раньше уже наступало известное время начала (например, по истории FixtureProvenance)"
      - "Тест на перенос начавшегося матча на будущую дату"
      - "Явное решение: запрещать ли отмену матча, честно перенесённого до начала, после старой даты; защита в триггере возможна только новой миграцией"
  - truth: "Полный набор typecheck, lint, unit, интеграционные тесты на Docker и сборка зелёные (план 16-07)"
    status: failed
    reason: "pnpm test:integration:docker: 866 прошли, 4 упали с тайм-аутом 5000 мс в файлах калибровки. Падения воспроизведены на d5939dd (до фазы), тестовые файлы калибровки фаза не меняла; остальные части гейта зелёные, e2e по SUMMARY прошли."
    artifacts:
      - path: "tests/integration/calibration-full-loop.test.ts"
        issue: "Строка 143: тайм-аут 5000 мс"
      - path: "tests/integration/calibration-schema.test.ts"
        issue: "Строка 220: тайм-аут 5000 мс"
      - path: "tests/integration/forecast-calibration-api.test.ts"
        issue: "Строка 351: тайм-аут 5000 мс"
      - path: "tests/integration/calibration-fit-data-parity.test.ts"
        issue: "Строка 83: тайм-аут 5000 мс"
    missing:
      - "Явные тайм-ауты этих четырёх тестов (отдельная quick-задача) и повторный полный прогон, либо override с решением разработчика"
behavior_unverified_items:
  - truth: "Во время отправки мутации кнопка показывает «Запись…», все кнопки мутаций отключены (план 16-05)"
    test: "Задержать ответ POST /internal-api/journal/trades, нажать запись, затем дать ответ с успехом, отказом и обрывом сети"
    expected: "Пока запрос идёт, все кнопки мутаций отключены и повторная отправка невозможна; после любого исхода и повторного чтения кнопки снова включены"
    why_human: "Тесты отрисовывают представление с заданным pending; цикл write в journal-client.tsx (установка и сброс pending и submitting) ни один тест не исполняет"
  - truth: "?receipt= предвыбирает доступную квитанцию и переводит фокус на select (план 16-05)"
    test: "Открыть /internal/journal?receipt=<id> через шлюз"
    expected: "Квитанция выбрана, фокус на select, запрос записи не отправлен"
    why_human: "Фокус проверяет только e2e на release-стеке, который в этой проверке не запускался"
  - truth: "Кнопки исправления только при correctable; фокус переходит на заголовок панели и возвращается на триггер (план 16-06)"
    test: "С клавиатуры открыть и закрыть панели отмены и смены режима, подтвердить исправление"
    expected: "Фокус на заголовке панели, после закрытия на триггере, после успеха на сообщении"
    why_human: "Переходы фокуса проверяет только e2e на release-стеке, который в этой проверке не запускался"
---

# Phase 16: Paper-Trading Journal — отчёт о верификации

**Цель фазы:** The operator validates the whole value loop without wagering — recording simulated trades against immutable receipts and reading honest bankroll, drawdown, ROI, and yield statistics with append-only corrections.
**Проверено:** 2026-11-29T05:52:00Z
**Статус:** gaps_found
**Повторная проверка:** нет, первичная

## Краткий вывод

Три критерия успеха из ROADMAP и требования JRN-01..JRN-04 выполнены: журнал существует, связан от шлюза до PostgreSQL и показывает данные из настоящих расчётов. Не выполнены два пункта `must_haves` из планов:

1. **WR-01 (по существу дефект фазы).** Гарантия D-21 «после начала матча сделка неизменна» держится только пока `Fixture.kickoffUtc` не меняется.
2. **Гейт плана 16-07 (унаследованный долг).** Полный интеграционный набор не зелёный из-за четырёх прежних тайм-аутов калибровки.

Помимо пробелов есть пункты, требующие решения или проверки человеком (раздел «Требуется проверка человеком»).

## Источники свидетельств

| Свидетельство | Как получено |
|---|---|
| 9 unit-файлов журнала и смежных гардов: 295 из 295 | запущено в этой проверке |
| 4 web-файла (прокси, представление, токены): 369 из 369 | запущено в этой проверке |
| Воспроизведение WR-01 | запущено в этой проверке на `packages/domain/dist` |
| Повторная генерация клиента Prisma во временный каталог | запущено в этой проверке |
| `eslint src/modules/journal` в API: код 0 | запущено в этой проверке (lint web прерван лимитом 90 с, результата нет) |
| `pnpm build`, `pnpm test` (1851 unit + 565 web) на `a5403cc` | переданы вызывающей стороной; после `a5403cc` вне `.planning` изменений нет |
| Интеграционные тесты: 866 прошли, 4 упали | переданы вызывающей стороной; кэш Vitest (`results.json`, 06:13) показывает прохождение файлов `journal-api`, `journal-schema`, `journal-tracer`, `mutation-rejection`, `migration-empty`, `operator-gateway`. Docker в этой проверке не запускался |
| e2e (`journal-gateway`, список `verify:release` 74/74) | только `16-07-SUMMARY.md` и `test-results/.last-run.json` без имён тестов; за явное свидетельство не принято |

## Goal Achievement

### Критерии успеха ROADMAP

| # | Критерий | Статус | Свидетельство |
|---|---|---|---|
| SC1 | Запись симулированной сделки по неизменяемой квитанции, flat и дробный Келли не больше 1/4 | VERIFIED | `kelly.ts` (только QUARTER и EIGHTH, f* не больше 1, округление вниз), CHECK в миграции, `journal.repository.ts:229-248`; unit-тесты запущены, `journal-api` и `journal-tracer` прошли |
| SC2 | Кривые банкролла и юнитов, просадка, ROI, yield, знаменатели с возвратами, ворота выборки, исключение pending и void | VERIFIED | `statistics.ts:130-275`, `journal-series.tsx`, `journal-charts.tsx`; тесты 29/30 сделок, push, два независимых максимума запущены |
| SC3 | Только добавление и исправления замещением (тест отклонения изменения в CI), пометка симуляции без глаголов пополнения и вывода, нет утечки в публичные модели и контур приватности | VERIFIED | Триггер `PaperTrade_guarded_append_only`, `mutation-rejection.test.ts`, задача `integration` в `.github/workflows/ci.yml:40-57` на push и pull_request; `responsible-copy` и `journal-isolation` запущены |

WR-01 не нарушает формулировку SC3: строки по-прежнему не изменяются и не удаляются, исправление остаётся видимой новой записью.

### Truths планов

| ID | Truth (сокращённо) | Статус | Свидетельство |
|---|---|---|---|
| 01-1 | Flat-сделка проходит шлюз, прокси, API, БД и читается как PENDING | VERIFIED | `journal-tracer` прошёл |
| 01-2 | Мутация только same-origin, иначе 403 без обращения к API | VERIFIED | `operator-proxy-authorization.ts:63-75`, `route.ts:27`; `route.test.ts` запущен. Обход через фрейм см. WR-02 |
| 01-3 | Без подписи 404, без credential 404, страница не читает данные на сервере | VERIFIED | `route.ts:20-22`, `operator.guard.ts`, `page.tsx` |
| 01-4 | Коэффициент и вероятность только из квитанции; лишний параметр даёт 400 | VERIFIED | `parseJournalCommand`, `admission.ts:101-110` |
| 01-5 | Миграция применяется на реальном PostgreSQL и создаёт триггер | VERIFIED | `migration-empty` прошёл |
| 01-6 | Субъект оператора не сохраняется; PaperTrade вне списка учебного восстановления | VERIFIED | `route.ts:35`, `backup-drill.ts:45` |
| 01-7 | CLV-гард зелёный | VERIFIED | запущен |
| 02-1 | Единый отбор квитанции с типизированными отказами | VERIFIED | `admission.ts:122-136`, тесты запущены |
| 02-2 | f* по закрытой формуле и бисекцией для азиатского гандикапа | VERIFIED | `kelly.ts:47-79`, тесты запущены |
| 02-3 | Ставка Келли, три разных отказа, flat не отклоняется | VERIFIED | `kelly.ts:86-104`, тесты запущены |
| 02-4 | Статус из головной SettlementReceipt | VERIFIED | `statistics.ts:130-152`, тесты запущены |
| 02-5 | Исключённые записи вне кривых и знаменателей, счётчики всегда | VERIFIED | `statistics.ts:260`. Счётчика «заменённые» нет (D-14 перечисляет три), такие строки видны в истории |
| 02-6 | Yield и ROI раздельно по политикам и от 30 сделок, без общих итогов | VERIFIED | `statistics.ts:237-253`, тесты запущены |
| 02-7 | Порядок кривых и два независимых максимума просадки | VERIFIED | `statistics.ts:164-231`, тесты запущены |
| 02-8 | Исправление только для действующей записи до начала матча и расчёта; цепочки сохраняют всё | **FAILED** | WR-01: после переноса начавшегося матча исправление принимается. Часть про сохранение цепочек выполнена |
| 03-1 | Защищённые пути 401, штамп хоста всегда заменяется | VERIFIED | `security.mjs`, `server.mjs:213-218`; unit запущен, integration прошёл |
| 03-2 | Матрица CSRF в тестах прокси | VERIFIED | `route.test.ts` запущен |
| 03-3 | Проверка источника не добавлена к прежним операторским POST | VERIFIED | diff шлюза и прокси, тесты операций запущены |
| 03-4 | PaperTrade только в модуле journal, нет публичных ссылок | VERIFIED | `journal-isolation.test.ts` запущен, есть красные синтетические случаи |
| 03-5 | CLV-гард зелёный с новыми корнями | VERIFIED | запущен |
| 04-1 | Полный ответ чтения двумя SQL-запросами | VERIFIED | `journal.service.ts:136-151`; `journal-api` прошёл |
| 04-2 | Итог из расчёта головной квитанции, исправление, VOID, POSTPONED | VERIFIED | `journal.repository.ts:127-156`; тесты `journal-api:306-350` прошли |
| 04-3 | Список, `?receipt=` и запись используют один отбор | VERIFIED | `journal.service.ts:73-117` |
| 04-4 | Ставку считает домен, факты Келли сохраняются | VERIFIED | `journal.repository.ts:229-248, 298` |
| 04-5 | Идемпотентность, 409, гонка даёт одну строку | VERIFIED | advisory lock и `storedAnswer`; тест гонки `journal-api:592` прошёл |
| 04-6 | Отмена и смена режима только до начала матча и расчёта | **FAILED** | WR-01, тот же корень. Остальные части (причины, 409, повторная запись) выполнены |
| 04-7 | CLI не добавляется | VERIFIED | в diff фазы нет CLI |
| 05-1 | Пометка симуляции и RiskDisclosure во всех состояниях | VERIFIED | `journal-view.tsx:77-87` |
| 05-2 | Нет квитанций: текст и ссылка, формы нет | VERIFIED | `journal-entry-form.tsx:216-225` |
| 05-3 | Состояние пустого журнала | VERIFIED | `journal-view.tsx:54-70` |
| 05-4 | Загрузка и обновление объявляются | VERIFIED | `journal-view.tsx:83-88`, тесты запущены |
| 05-5 | Во время отправки «Запись…», кнопки отключены | PRESENT_BEHAVIOR_UNVERIFIED | отрисовка проверена, цикл отправки не исполняется тестами |
| 05-6 | Любой сбой чтения даёт «Недоступно» | VERIFIED | `fetchJournal`, `journal-types.ts`; тесты запущены |
| 05-7 | Отказы по кодам на русском со следующим шагом | VERIFIED | `journal-labels.ts:234-291` |
| 05-8 | Нет ответа или 5xx: запись могла сохраниться | VERIFIED | `journalMutationMessage`, тесты запущены |
| 05-9 | Сбой обновления оставляет данные и отключает мутации | VERIFIED | `nextJournalView`, тест переходов запущен |
| 05-10 | Занятый режим отключён, выбор по умолчанию | VERIFIED | `journal-entry-form.tsx:47-80` |
| 05-11 | Нет полей коэффициента, ставки, времени; POST без тела | VERIFIED | `journal-types.ts:173-205` |
| 05-12 | Единая разметка списка; `?receipt=` предвыбирает и переводит фокус | PRESENT_BEHAVIOR_UNVERIFIED | код `journal-client.tsx:84-87` есть; фокус только в e2e |
| 05-13 | Ссылка из центра операций 44px, других нет | VERIFIED | `operations/page.tsx`, `globals.css:1927`, гард ссылок |
| 05-14 | Длинные значения переносятся | VERIFIED | `overflow-wrap: anywhere`, `min-width: 0` в блоке `.journal` |
| 06-1 | Две секции серий без общего итога | VERIFIED | `journal-view.tsx:96` |
| 06-2 | Счётчики и сумма в ожидании всегда | VERIFIED | `journal-series.tsx:26-44` |
| 06-3 | Состояния серии раздельны | VERIFIED | `journal-series.tsx:121-128`; неточности текстов см. IN-03 |
| 06-4 | Банкролл, просадка, разрезы, две кривые, таблица | VERIFIED | `journal-series.tsx:78-111` |
| 06-5 | Ниже порога «Недостаточно данных» | VERIFIED | `journal-series.tsx:56-59` |
| 06-6 | Ожидающие вне кривых, статус матча виден | VERIFIED | `journal-trades.tsx:217-230` |
| 06-7 | Правила построения кривых | VERIFIED | `journal-charts.tsx:41-56`, тесты запущены |
| 06-8 | Таблица-дубль и aria SVG | VERIFIED | `journal-charts.tsx:69-134` |
| 06-9 | Полная история цепочек | VERIFIED | `journal-trades.tsx:337-364`, `buildJournalChains` |
| 06-10 | Кнопки только при correctable, фокус и отправка | PRESENT_BEHAVIOR_UNVERIFIED | отрисовка проверена; фокус только в e2e |
| 06-11 | Переносы без обрезки, результаты не окрашены | VERIFIED | CSS и отсутствие тонов результата в `journal-trades.tsx` |
| 07-1 | Overflow backstop (320-1440, 200%) | insufficient_spec | спецификация есть; прогон известен только из SUMMARY |
| 07-2 | Long-text backstop мобильного select | insufficient_spec | автотеста нет, ручная проверка не выполнялась |
| 07-3 | Gateway backstop в браузере | insufficient_spec | спецификация есть; прогон известен только из SUMMARY. Серверные части покрыты tracer, `journal-api`, `route.test.ts` |
| 07-4 | Accessibility backstop | insufficient_spec | спецификация есть; прогон известен только из SUMMARY |
| 07-5 | Инструкция оператора | VERIFIED | `docs/journal-operator.md`: Host, same-origin, `migrate deploy`, пересборка, ограничения |
| 07-6 | Полный гейт зелёный, e2e входят в `verify:release` | **FAILED** | интеграционный набор: 4 падения. Включение `journal-gateway` в `verify:release` подтверждено |
| 08-1 | UPDATE и DELETE отклоняются, RESTRICT, уникальность, CI | VERIFIED | `journal-schema`, `mutation-rejection` прошли; CI настроен |
| 08-2 | Одна активная строка на слот, в том числе при гонке | VERIFIED | индекс, триггер; `journal-schema:298-332, 448-489` |
| 08-3 | Триггер отклоняет вставку после начала матча, результата, расчёта и при неверной квитанции | **FAILED** | WR-01: для начавшегося и перенесённого матча триггер вставку принимает. Остальные ветви доказаны прямым SQL |
| 08-4 | Клиент Prisma совпадает с заново сгенерированным | VERIFIED | 67 файлов; различия только от временного расположения (суффиксы импортов и путь `output`) |
| 09-1 | Раздел `#journal` в методологии, `model-card-v1.5.0` | VERIFIED | `methodology/page.tsx`, `model-card.test.ts` запущен; опечатка IN-01 |
| 09-2 | Словарь денежных операций запрещён, сканер не ослаблен | VERIFIED | `responsible-copy.test.ts` запущен |

**Score:** 56/67 (3 критерия ROADMAP и 53 из 64 truths планов). FAILED: 4 (две причины). Present, behavior-unverified: 3. Abstain (insufficient_spec): 4.

### Разбор WR-01 против D-21

Прогон доменных правил (исходное начало 2026-12-01 18:00Z, сейчас 19:00Z, новое начало 2026-12-08):

```text
cancel, stored kickoff unchanged : {"ok":false,"code":"FIXTURE_STARTED"}
cancel, kickoff moved by sync    : {"ok":true}
new record on pre-match odds after reschedule: {"ok":true, ...}
row correctable after reschedule  : true
```

Путь достижим: `fixtures.ts:283` и `fixtures-sync.service.ts:217,232` перезаписывают `kickoffUtc` и `status`, а приём результатов пишет только `FINISHED` (`results-persistence.ts`). Триггер читает то же поле. Тесты `journal-schema:260` и `journal-api` двигают время только в прошлое. Сценарий редкий и зависит от провайдера; на реальном провайдере он не наблюдался. Ущерб: отменённая сделка остаётся видимой в истории и в счётчике «Отменено оператором», но уходит из статистики.

**Это может быть принято осознанно.** D-05 определяет «не начался» по времени сервера, а планы реализованы буквально по этому правилу. Если разработчик считает «начало матча» равным текущему времени расписания, добавьте в frontmatter:

```yaml
overrides:
  - must_have: "После начала матча запись, смена режима и отмена невозможны (D-21; планы 16-02, 16-04, 16-08; запрет плана 16-01)"
    reason: "<почему допустимо, что перенос начавшегося матча снова открывает сделку>"
    accepted_by: "<имя>"
    accepted_at: "<ISO timestamp>"
```

### Разбор красного интеграционного гейта

Это не регрессия фазы. Если фаза принимается без исправления тайм-аутов:

```yaml
overrides:
  - must_have: "Полный набор typecheck, lint, unit, интеграционные тесты на Docker и сборка зелёные (план 16-07)"
    reason: "4 тайм-аута 5000 мс в тестах калибровки воспроизводятся на d5939dd; исправление отдельной quick-задачей"
    accepted_by: "<имя>"
    accepted_at: "<ISO timestamp>"
```

Учтите, что задача `integration` в CI запускает тот же набор; проходит ли он на раннере CI, здесь не проверялось.

### Запреты (judgment-tier)

Вердикты ниже не являются авторитетными: каждый запрет требует решения человека.

| Запрет | Оценка | Основание |
|---|---|---|
| 16-01: не записывать и не переписывать, когда исход может быть известен; не принимать от оператора коэффициент, ставку, время | **нарушается в сценарии WR-01**; вторая часть соблюдена | см. разбор |
| 16-01: не сохранять личность оператора, не передавать данные за контур | соблюдён | `route.ts`, гард изоляции |
| 16-02, 16-06: не выдавать yield и ROI ниже порога и общие итоги | соблюдён | `splitOf`, двойные ворота в `journal-series.tsx` |
| 16-02, 16-06: не скрывать проигранные, заменённые, отменённые сделки | соблюдён | полная история; нечитаемая строка роняет чтение целиком |
| 16-03: не показывать данные журнала публично | соблюдён | `journal-isolation.test.ts` |
| 16-03: не использовать результаты журнала для отбора и прогнозов | соблюдён | PaperTrade читает только модуль journal |
| 16-05: Келли не совет | соблюдён | тексты `kellyNotAdvice`, раздел методологии |
| 16-05: без денежного словаря, валюты, срочности, поощряющих цветов | соблюдён | копирайт-гард, CSS |

## Required Artifacts

`verify.artifacts` по планам 16-01..16-09: 32 из 32 прошли. Уровни 2 и 3 подтверждены чтением кода.

| Артефакт | Назначение | Статус |
|---|---|---|
| `packages/domain/src/journal/{policy,contract,admission,kelly,statistics}.ts` | правила и DTO | VERIFIED, экспортированы из барреля, используются API |
| `apps/api/src/modules/journal/*` | API под `OperatorGuard` | VERIFIED, подключён в `app.module.ts` |
| миграция `20261128_phase16_paper_trades` и модель `PaperTrade` | хранение только на добавление | VERIFIED |
| `apps/web/app/internal-api/journal/[[...path]]/route.ts` | подписанный прокси | VERIFIED |
| `apps/web/app/internal/journal/*` | страница | VERIFIED |
| `infra/operator-gateway/{security,server}.mjs` | защищённые префиксы, штамп хоста | VERIFIED |
| `docs/journal-operator.md`, раздел `#journal` методологии | документация | VERIFIED |

## Key Link Verification

`verify.key-links`: 28 из 28 прошли. Основная цепочка проверена вручную: `journal-client` -> `/internal-api/journal` -> прокси с проверкой подписи -> `JournalController` -> `JournalService` -> `createPrismaJournalRepository` -> `PaperTrade`; статус WIRED.

## Data-Flow Trace (Level 4)

| Отображаемое | Источник | Статус |
|---|---|---|
| Серии, кривые, разрезы | `buildJournalSeries` по строкам `queryTrades` (`PaperTrade`, головная `SettlementReceipt`, `ValueSettlement`) | FLOWING |
| Список квитанций и предпросмотр | `queryReceiptFacts` и `previewJournalStakes` | FLOWING |
| История цепочек | `buildJournalChains` | FLOWING |

## Behavioral Spot-Checks

| Поведение | Команда | Результат | Статус |
|---|---|---|---|
| Домен, изоляция, тексты, шлюз | `vitest run --project unit` по 9 файлам | 295 passed | PASS |
| Прокси, представление, токены | `vitest run` в `apps/web` по путям журнала и операций | 369 passed | PASS |
| Исправление после переноса начавшегося матча отклоняется | временный скрипт на `dist` | принято | FAIL |
| Клиент Prisma актуален | `prisma generate` во временный каталог и сравнение | совпадает | PASS |
| Интеграционные и e2e тесты | не запускались (Docker запрещён условиями) | — | SKIP |

## Probe Execution

Фаза не объявляет probe-скриптов (`probe-*.sh`) в планах; шаг не применяется.

## Test Quality Audit

| Тесты | Требования | Отключённые | Круговые | Уровень утверждений |
|---|---|---|---|---|
| `journal-admission`, `journal-kelly`, `journal-statistics` | JRN-01..03 | 0 | генераторов эталонов не найдено | значения; происхождение математическое |
| `journal-api`, `journal-schema`, `journal-tracer`, `mutation-rejection` | JRN-01..04 | 0 | не найдено | значения и поведение |
| `journal-isolation`, `route.test.ts`, `responsible-copy` | JRN-03, JRN-04 | 0 | не найдено | поведение |
| `journal-view.test.ts` | JRN-02, JRN-03 | 0 | не найдено | отрисовка и чистые функции; эффекты клиента не покрыты |
| `journal-gateway.spec.ts` | JRN-01..04 | 0 | не найдено | поведение; не входит в GitHub CI |

## Requirements Coverage

Все четыре ID объявлены во frontmatter планов; в `REQUIREMENTS.md` фазе 16 сопоставлены ровно они; осиротевших требований нет.

| Требование | Планы | Статус | Замечание |
|---|---|---|---|
| JRN-01 | 01, 02, 03, 04, 05, 07, 08 | SATISFIED | момент записи после переноса матча см. WR-01 |
| JRN-02 | 02, 04, 05, 06, 07, 09 | SATISFIED | браузерное отображение подтверждено unit-тестами отрисовки; e2e не перезапускались |
| JRN-03 | 01, 02, 04, 05, 06, 07, 08, 09 | SATISFIED | только добавление выполнено; `TRUNCATE` не запрещён (IN-04) |
| JRN-04 | 01, 03, 05, 07 | SATISFIED | прямых и импортных утечек нет |

Отметка «Complete» в `REQUIREMENTS.md` соответствует тексту требований; решение D-21 из CONTEXT выполнено не полностью. Пометка ROADMAP «journal shows CLV per trade» не реализована намеренно (D-18); критерии успеха её не требуют.

### Decision Coverage

All trackable CONTEXT.md decisions are honored by shipped artifacts (25/25). Это эвристика по тексту; нарушение D-21 из WR-01 она не обнаруживает.

## Anti-Patterns Found

Маркеров `TBD`, `FIXME`, `XXX`, `TODO` в файлах фазы не найдено; заглушек не найдено.

| Файл | Строка | Находка | Уровень |
|---|---|---|---|
| `admission.ts`, миграция | 130, 150; 83 | WR-01 | BLOCKER по must-have (в обзоре кода WARNING) |
| `infra/operator-gateway/server.mjs`, `apps/web/next.config.ts` | 232 | WR-02: нет `X-Frame-Options` и `frame-ancestors`, подтверждено чтением | WARNING |
| `apps/web/app/methodology/page.tsx` | 169 | IN-01: «советом.Финансовые» без пробела, подтверждено diff | WARNING |
| `16-SECURITY.md` T-16-17 | — | повтор подписанного запроса после отмены в пятиминутном окне добавляет сделку | WARNING, открыт |
| прочие IN-02..IN-09 и находки `16-UI-REVIEW.md` | — | см. отчёты | Info / WARNING |

**Суждение по WR-02.** Буквально must-have 01-2 и D-03 выполнены: POST, вызванный кликом внутри фрейма, действительно отправлен самой страницей. Цель D-03 (чужая страница не вызывает запись) при этом обходится кликджекингом; в браузере это не воспроизводилось. Пробелом не засчитано, рекомендуется исправить вместе с WR-01.

Вне объёма фазы: дефект `parseCookies` в шлюзе (процесс падает от некорректной cookie) отслеживается в `deferred-items.md`. Наблюдение обзора о поздней ручной квитанции, способной откатить расчёт прогноза, здесь не проверялось.

## Требуется проверка человеком

Эти пункты остаются открытыми и после закрытия пробелов.

### 1. Миграция постоянной базы
**Test:** Свежая резервная копия, затем `pnpm --filter @bet-stats/database exec prisma migrate deploy`, пересборка образов шлюза, web и api, перезапуск шлюза; открыть `/internal/journal` через шлюз.
**Expected:** Миграция `20261128_phase16_paper_trades` применена, журнал открывается с пометкой симуляции, запись и отмена проходят.
**Why human:** Изменение постоянной базы с односторонней миграцией требует подтверждения. Копию нужно сделать до первого запуска стека с новым кодом: миграция применяется автоматически.

### 2. Мобильный список и темы
**Test:** На телефоне или в эмуляции раскрыть список квитанций с длинными названиями команд; пройти страницу в светлой, тёмной и forced-colors темах.
**Expected:** Пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны.
**Why human:** Нативный раскрытый список и читаемость графика не проверяются автоматически (truth 07-2).

### 3. Принять или отклонить ограничения
**Test:** Отменённые и перенесённые матчи остаются «в ожидании» и занимают слот; длинные списки без постраничного вывода; журнал не показывает CLV.
**Expected:** Явное решение по каждому пункту.
**Why human:** Решения приняты агентом по поручению.

### 4. Принять или отклонить ужесточения планировщика
**Test:** (1) смена режима проходит полный отбор D-05; (2) отказы `FIXTURE_NOT_SCHEDULED`, `RECEIPT_NOT_SETTLEABLE`, `RECEIPT_DATA_UNAVAILABLE`; (3) отказы `TRADE_NOT_FOUND`, `TRADE_NOT_CORRECTABLE`, `TRADE_ALREADY_SUPERSEDED`; (4) `x-operator-actor` не пересылается.
**Expected:** Явное решение по каждому; отклонённое заводится как пробел.
**Why human:** Этих ограничений нет в CONTEXT.md.

### 5. Edge probe и запреты judgment
**Test:** Разобрать четыре пункта edge probe JRN-01..JRN-04 и таблицу запретов выше.
**Expected:** Каждый отмечен как покрытый тестами или заведён как пробел.
**Why human:** Проба не классифицировала случаи; запреты без проверочного дескриптора требуют суждения.

### 6. Повторный прогон e2e журнала
**Test:** На release-стеке выполнить `tests/e2e/journal-gateway.spec.ts` (`playwright.phase06.config.ts`, с `NEXT_DIST_DIR=.next-e2e`) после освобождения места на диске C:.
**Expected:** Все тесты проходят в обоих проектах (truths 07-1, 07-3, 07-4; фокус из 05-12 и 06-10).
**Why human:** В этой проверке Docker и сборки были запрещены.

### 7. Блокировка кнопок во время отправки
**Test:** Задержать ответ записи и проверить кнопки при успехе, отказе и обрыве сети.
**Expected:** Все мутации отключены на время запроса и включаются после него.
**Why human:** Цикл отправки не покрыт тестами.

### 8. Открытые вопросы безопасности
**Test:** Решить по T-16-17 (повтор подписанного запроса) и WR-02 (встраивание во фрейм): исправлять или принять.
**Expected:** Зафиксированное решение.
**Why human:** Принятие риска делает разработчик.

## Сводка пробелов

Два независимых корня:

1. **Изменяемое время начала матча** (truths 02-8, 04-6, 08-3 и запрет 16-01). Исправление небольшое: сохранять время начала в `receipt` и учитывать его в правилах исправления и записи, добавить тест; защита в триггере требует новой миграции. Альтернатива: осознанный override.
2. **Красный интеграционный гейт** (truth 07-6). Унаследован; явные тайм-ауты четырёх тестов калибровки или override.

Фаза 16 последняя в цепочке, поэтому отложить эти пункты на более позднюю фазу ROADMAP нельзя.

---

_Verified: 2026-11-29T05:52:00Z_
_Verifier: Claude (gsd-verifier)_
