---
phase: 16-paper-trading-journal
verified: 2026-11-29T19:13:43Z
status: gaps_found
score: 93/97 must-haves verified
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
  - ".planning/phases/16-paper-trading-journal/16-12-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-12-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-13-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-13-SUMMARY.md"
  - ".planning/phases/16-paper-trading-journal/16-14-PLAN.md"
  - ".planning/phases/16-paper-trading-journal/16-14-SUMMARY.md"
  - "apps/api/src/app.module.ts"
  - "apps/api/src/modules/journal/journal.controller.ts"
  - "apps/api/src/modules/journal/journal.module.ts"
  - "apps/api/src/modules/journal/journal.repository.ts"
  - "apps/api/src/modules/journal/journal.service.ts"
  - "apps/web/app/faq/page.tsx"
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
  - "apps/web/app/internal/operations/gateway/route.ts"
  - "apps/web/app/internal/operations/page.tsx"
  - "apps/web/app/methodology/page.tsx"
  - "apps/web/app/page.tsx"
  - "apps/web/components/design-tokens.test.ts"
  - "apps/web/components/release-navigation.tsx"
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
  - "tests/e2e/release-accessibility.spec.ts"
  - "tests/e2e/value-scanner.spec.ts"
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
  - "tests/unit/home-page-ui.test.tsx"
  - "tests/unit/inner-pages-design-ui.test.tsx"
  - "tests/unit/journal-admission.test.ts"
  - "tests/unit/journal-isolation.test.ts"
  - "tests/unit/journal-kelly.test.ts"
  - "tests/unit/journal-statistics.test.ts"
  - "tests/unit/model-card.test.ts"
  - "tests/unit/operator-gateway.test.ts"
  - "tests/unit/primary-navigation.test.ts"
  - "tests/unit/responsible-copy.test.ts"
  - "tests/unit/scanner-guards.test.ts"
covered_digest: "v4:sha256:75fe208d00d67d316e597ccaa0de4d3656ddb07512605480efbf8451d1acfda5"
behavior_unverified: 1
overrides_applied: 1
overrides:
  - must_have: "Триггер отклоняет вставку после начала матча и после появления результата или расчёта, а также квитанцию не VALUE_CANDIDATE и снимок не ISSUED, не PRODUCTION или вида INITIAL"
    reason: "Правило переноса начавшегося матча соблюдает приложение. Недостающая проверка триггера важна только при прямой SQL-вставке, а такой доступ к базе позволяет удалить и сам триггер (T-16-32). Опубликованная миграция заморожена (D-20); пункт остаётся в deferred-items.md. Задокументированные ложные допуски самого приложения (T-16-33, T-16-37, T-16-38) этим исключением не покрываются."
    accepted_by: "Vlad (выбор поручен ассистенту: «реши сам»)"
    accepted_at: "2026-11-29T11:53:58Z"
re_verification:
  previous_status: human_needed
  previous_score: 69/77
  gaps_closed:
    - "UAT пункт 3: сделка по отменённому или перенесённому матчу без результата не остаётся навсегда в ожидании и не занимает слот (schedule-void-v1, void-final-release, 48 часов; при условии синхронизации матчей, см. отчёт)"
    - "UAT пункт 9 (WR-02): защищённые страницы операторского шлюза нельзя встроить во фрейм чужой страницы"
    - "Truths 05-12, 06-10, 07-6: проверка поведения получена прогоном e2e 18 из 18"
    - "Truths 07-1, 07-3, 07-4 (прежний insufficient_spec): backstop-тесты прошли на текущем коде"
  gaps_remaining: []
  regressions:
    - "Truth 03-4: навигация теперь ссылается на журнал (8c8f28f, по просьбе владельца)"
    - "Truth 05-13: есть вторая ссылка на журнал помимо центра операций (8c8f28f, по просьбе владельца)"
gaps:
  - truth: "К PaperTrade обращается только модуль apps/api/src/modules/journal, модуль импортируется только из app.module.ts, а публичные страницы, навигация, сканер и страница матча не ссылаются на журнал; тест имеет красные синтетические случаи (JRN-04, D-08, D-23)"
    status: partial
    reason: "Изоляция PaperTrade и импортов выполняется. Часть «навигация не ссылается на журнал» ложна: коммит 8c8f28f добавил пункт «Журнал» в главное меню по просьбе владельца и ослабил правило в journal-isolation.test.ts. Override и изменение D-08 не записаны."
    artifacts:
      - path: "apps/web/components/release-navigation.tsx"
        issue: "Строка 11: пункт «Журнал» ведёт на /internal/operations/gateway?to=journal"
      - path: "tests/unit/journal-isolation.test.ts"
        issue: "WEB_LINK_SOURCES разрешает меню и маршрут входа"
    missing:
      - "Решение владельца: записать override (код не меняется) либо убрать пункт меню"
      - "При принятии: строка об изменении D-08 в 16-CONTEXT.md"
  - truth: "Вход в журнал - прямой адрес и ссылка «Журнал симуляции» из центра операций с целью не ниже 44px; других ссылок на журнал нет (JRN-04, D-08)"
    status: partial
    reason: "Прямой адрес и ссылка из центра операций есть. Часть «других ссылок нет» ложна по той же причине (8c8f28f). Кроме того, новый пункт меню в контейнерном окружении ведёт на адрес прослушивания Next (CR-01)."
    artifacts:
      - path: "apps/web/components/release-navigation.tsx"
        issue: "Вторая ссылка на журнал"
      - path: "apps/web/app/internal/operations/gateway/route.ts"
        issue: "Перенаправление строится из request.url и request.nextUrl, а не из Host"
    missing:
      - "То же решение, что и для truth 03-4"
      - "Если пункт меню остаётся: исправить CR-01 или записать решение отложить"
advisory:
  - finding: "Вне журнала: после переноса начавшегося матча в будущее приём коэффициентов снова принимает книги, а расчёт отбирает их по текущему времени начала"
    category: other
    reason: "Перенесено из прошлой проверки. Журнал такие квитанции отклоняет; влияние на value-расчёт выведено чтением кода. Разрешается отдельной задачей"
    evidence_status: "не прогонялось"
  - finding: "WR-04: прямой порт web не запрещает фреймы и не проверяет Host; POST синхронизации и сверки обходятся кликджекингом или подменой DNS, хотя README обещает отклонение чужих запросов"
    category: security
    reason: "Новая находка вне must-have фазы (записи журнала на порту web без подписи шлюза получают 404). Разрешается отдельной задачей или правкой README"
    evidence_status: "чтение кода (16-REVIEW.md); не прогонялось"
behavior_unverified_items:
  - truth: "Во время отправки мутации кнопка показывает «Запись…», все кнопки мутаций отключены (план 16-05)"
    test: "Задержать ответ POST /internal-api/journal/trades, нажать запись, затем дать ответ с успехом, отказом и обрывом сети"
    expected: "Пока запрос идёт, все кнопки мутаций отключены и повторная отправка невозможна; после любого исхода и повторного чтения кнопки снова включены"
    why_human: "Тесты отрисовывают представление с заданным pending; цикл write в journal-client.tsx ни один тест не исполняет. UAT пункт 8 в статусе pending"
human_verification:  # Сохранены, чтобы не потеряться; статус gaps_found имеет приоритет
  - test: "UAT пункт 2: на телефоне или в эмуляции раскрыть список квитанций с длинными названиями; пройти страницу в светлой, тёмной и forced-colors темах (truth 07-2)"
    expected: "Пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны"
    why_human: "Нативный список на мобильном автотестами не проверяется"
  - test: "UAT пункт 8: задержать ответ записи и проверить кнопки при успехе, отказе и обрыве сети (truth 05-5)"
    expected: "Все мутации отключены на время запроса и включаются после него"
    why_human: "Цикл отправки не покрыт тестами"
  - test: "CR-01: решить, исправлять ли перенаправление пунктов меню «Журнал» и «Операции»"
    expected: "Исправление или записанный отказ"
    why_human: "Открытая находка уровня critical; пункт меню добавлен по просьбе владельца вне планов фазы"
  - test: "WR-05: решить по подсказке «Отмена освободит его для новой записи по этому матчу»"
    expected: "Текст исправлен или принят"
    why_human: "Запрет обещаний (D-24) уровня judgment; при позднем объявлении новой даты запись после отмены отклоняется"
  - test: "WR-06: решить по статусам AWARDED, SUSP и INT"
    expected: "Отдельная задача или принятие; строка инструкции об «отменён» приведена в соответствие"
    why_human: "Пользователь выбирал правило, получив неточное описание статуса «отменён»"
  - test: "Подтвердить или отклонить запреты judgment планов 16-12..16-14, решения P-05 и P-06, принятые планировщиком риски T-16-42 и T-16-46"
    expected: "Явное решение по каждому"
    why_human: "unverified-prohibition — human review recommended; отдельного подтверждения нет"
  - test: "Перезапустить свой стек (шлюз, web, api), проверить заголовки фрейма через шлюз и на ближайшем реальном переносе синхронизировать прошедшие даты"
    expected: "Ответ шлюза несёт X-Frame-Options DENY и frame-ancestors 'none'; сделка по несыгранному матчу после 48 часов читается как аннулированная по расписанию"
    why_human: "Постоянное окружение и внешний провайдер; автотесты используют тестовый стек и сидированные данные"
---

# Phase 16: Paper-Trading Journal — отчёт о верификации

**Цель фазы:** The operator validates the whole value loop without wagering — recording simulated trades against immutable receipts and reading honest bankroll, drawdown, ROI, and yield statistics with append-only corrections.
**Проверено:** 2026-11-29T19:13:43Z (HEAD `ebdbee9`; после `7a20f0b` вне `.planning` изменений нет)
**Статус:** gaps_found
**Повторная проверка:** да, после планов 16-12, 16-13, 16-14

## Краткий вывод

Оба пробела UAT закрыты в коде. Три критерия успеха ROADMAP и требования JRN-01..JRN-04 выполнены.

Статус `gaps_found` вызван не дефектом планов 16-12..16-14: два must-have ранних планов (03-4 и 05-13) утверждают, что ссылок на журнал из навигации нет, а коммит `8c8f28f` добавил пункт «Журнал» в главное меню по просьбе владельца. Утверждения теперь ложны буквально, override не записан, и верификатор не вправе записать его за пользователя. Если владелец примет override, изменения кода для закрытия этих двух пунктов не нужны. После этого остаются пункты проверки человеком (статус был бы `human_needed`).

Этот пункт меню несёт отдельный дефект (CR-01): в контейнерном окружении он ведёт в никуда.

**This looks intentional.** Чтобы принять отклонение, добавить в `overrides:` frontmatter:

```yaml
  - must_have: "К PaperTrade обращается только модуль apps/api/src/modules/journal, модуль импортируется только из app.module.ts, а публичные страницы, навигация, сканер и страница матча не ссылаются на журнал; тест имеет красные синтетические случаи (JRN-04, D-08, D-23)"
    reason: "По просьбе владельца в главное меню добавлен пункт «Журнал» через вход шлюза (8c8f28f). Остальные части правила изоляции действуют и проверяются тестом."
    accepted_by: "{имя}"
    accepted_at: "{ISO timestamp}"
  - must_have: "Вход в журнал - прямой адрес и ссылка «Журнал симуляции» из центра операций с целью не ниже 44px; других ссылок на журнал нет (JRN-04, D-08)"
    reason: "По просьбе владельца добавлен второй вход из главного меню (8c8f28f). Прежние входы сохранены."
    accepted_by: "{имя}"
    accepted_at: "{ISO timestamp}"
```

Override не принимает CR-01.

## Источники свидетельств

| Свидетельство | Как получено |
|---|---|
| `vitest run --project unit`: 100 файлов, 1940 из 1940 | запущено в этой проверке на `ebdbee9` |
| web: 16 файлов, 586 из 586 | запущено в этой проверке |
| ESLint журнальных каталогов api, web, domain: код 0 | запущено в этой проверке |
| typecheck, lint, build, `test:integration:docker` 1003 из 1003 на `f0c3362` | отчёт 16-14; в этой проверке не повторялось |
| CI run 46287480575 на `f0c3362`: quality, integration, performance-budget, e2e-portable success; integration 17:03:59Z–17:12:43Z | проверено здесь через `gh run view` |
| Кэш Vitest: все 94 отслеживаемых интеграционных файла с пройденным результатом | прочитан здесь (до собственных прогонов дата файла 19:47:49 +01:00; полная сверка выполнена после прогона unit, который интеграционные записи не переписывает); числа тестов не содержит и объединяет разные запуски |
| e2e журнала и методологии 18 из 18 на `7a20f0b` | отчёт оркестратора; `test-results/.last-run.json` = passed, 19:46:11 +01:00, через 3 минуты после `7a20f0b`; набор тестов файл не перечисляет |
| `verify.artifacts` и `verify.key-links` по 14 планам | запущено здесь; единственный отрицательный ответ: условный артефакт 16-13 для невыбранного `void-final-no-release` |
| Docker, сборки, e2e, база разработчика | не запускались и не затрагивались |

## Goal Achievement

### Критерии успеха ROADMAP

| # | Критерий | Статус | Свидетельство |
|---|---|---|---|
| SC1 | Запись симулированной сделки по неизменяемой квитанции, flat и Келли не больше 1/4 | VERIFIED | регрессия: `kelly.ts` и CHECK миграции не менялись; unit запущены |
| SC2 | Кривые, просадка, ROI, yield, знаменатели с возвратами, ворота, явное исключение pending и void | VERIFIED | `statistics.ts`: аннулированные по расписанию не входят в settled, pending, банкролл Келли; unit и интеграционные `void:` |
| SC3 | Только добавление с замещением (тест отклонения изменения в CI), пометка симуляции, нет утечки в публичные модели и контур приватности | VERIFIED | задание `integration` прошло в CI на `f0c3362`; `journal-isolation` и копирайт-гард зелёные. Оговорка о доступе через порт web см. Requirements Coverage |

### Пробел UAT 1: отменённые и перенесённые матчи

| Проверка | Результат | Свидетельство |
|---|---|---|
| Правило чтения | реализовано | `admission.ts` `isJournalTradeVoidedBySchedule`: опора `recordedKickoffAt ?? kickoffAt`, срок 48 часов, строго позже срока |
| Данные доходят до правила | да | `journal.repository.ts`: `resultKickoffAt` из `ResultVersion.effectiveAt` головной SCOREABLE-квитанции; единственный писатель `results-persistence.ts` пишет туда начало матча; ручная синхронизация берёт все статусы и обновляет `kickoffUtc` и `status` |
| Слот освобождается | да | `isJournalSlotReleasable` и `evaluateJournalCorrection`: только CANCEL, будущее начало, нет результата; `record()` проверяет это в транзакции записи; кнопка по признаку `releasable`; e2e `voided by the schedule` |
| Миграции, схема, приём результатов, синхронизация, расчёт | не менялись | пустой `git diff 8853551..HEAD` по `packages/database`, `packages/football-data`, `workers`, `apps/api/src/modules/fixtures` |
| Решение пользователя | записано | «Release, 48 часов»; две новые строки в `16-CONTEXT.md` под D-13 и D-21, удалённых строк нет, коммит `fb1351f` раньше кода |

Статус: **закрыт**, с границами:

1. Без синхронизации прошедших дат статус не меняется; кнопки интерфейса берут только сегодня и 7 дней. Пользователю это показано на контрольной точке.
2. Матч «запланирован» без результата ждёт без срока (P-09). Показано пользователю.
3. После отмены слот свободен, но новая запись отклоняется `FIXTURE_STARTED`, если новая дата не была видна системе до прежней (P-02). Инструкция говорит это, подсказка на странице обещает обратное (WR-05).
4. WR-06 (подтверждено чтением нормализаторов): football-data.org `AWARDED` не перечислен и вызывает `ProviderPayloadError`, из-за чего синхронизация окна лиги не проходит; API-Football `INT` становится `PAUSED`, `SUSP` вызывает ошибку. Утверждение «Отменён включает приостановленные, прерванные и технически присуждённые матчи» в инструкции и в пункте 2 контрольной точки верно лишь частично. Присуждённый матч football-data может остаться «в ожидании». Наличие кода `AWARDED` у провайдера в репозитории примерами не подтверждено.

### Пробел UAT 2: запрет фрейма

| Проверка | Результат | Свидетельство |
|---|---|---|
| Все ответы HTTP-обработчика | да | `server.mjs:196` выставляет заголовки до разбора цели (400, 401, 302, 502, 504); строка 242 накладывает на заголовки upstream |
| Upstream не ослабляет | да | `withFrameProtection`: XFO заменяется, политика дописывается; unit запущены |
| Настоящий процесс и браузер | да | группа `frame:` в интеграции (гейт, CI); e2e `another page cannot frame the journal` с положительным контролем в прогоне 18 из 18 |

Статус: **закрыт**. Действует после перезапуска или пересборки шлюза пользователем. Ответы пути upgrade и прямой порт web не защищены (первое по плану, второе WR-04); журнал на порту web данных и записей не даёт.

### Truths планов 16-12..16-14

| ID | Truth (сокращённо) | Статус | Свидетельство |
|---|---|---|---|
| 12-1 | Защищённые пути несут оба заголовка во всех видах ответа | VERIFIED | `server.mjs`, `frame:` |
| 12-2 | То же для публичных и кодированных путей и 400; upgrade не менялся | VERIFIED | `frame:`, код |
| 12-3 | Upstream не ослабляет, прочие заголовки сохранены | VERIFIED | unit запущены |
| 12-4 | Браузерная проверка записана | VERIFIED | `journal-gateway.spec.ts:327` |
| 12-5 | Префиксы, аутентификация, подпись, WebSocket не изменены планом | VERIFIED | код; новые префиксы добавлены отдельными слияниями по просьбе пользователя |
| 13-1 | Выбор человека до кода, записан | VERIFIED | 16-13-SUMMARY, сообщение оркестратора |
| 13-2 | CONTEXT дополнен, прежние строки сохранены | VERIFIED | diff +2/-0, порядок коммитов |
| 13-3 | [void-final-no-release] открытый пункт о слоте | не применяется | выбран `void-final-release`; в счёт не входит |
| 13-4 | Несыгранный в срок матч: VOIDED/SCHEDULE вне всех показателей | VERIFIED | unit запущены; `void:` в гейте |
| 13-5 | До срока и без сведения о переносе сделка ждёт | VERIFIED | unit; `void: a match moved past the window...` |
| 13-6 | Позже окна аннулирована даже при расчёте; в окне рассчитывается | VERIFIED | `void: a match played after the window...` |
| 13-7 | Releasable только отменяется; после отмены слот свободен | VERIFIED | unit запущены; трассирующий `void:` (slotRevision 1, 2, 3); новая запись проходит по обычному отбору |
| 13-8 | Статус при чтении, система строк не меняет | VERIFIED | пустой diff замороженных путей |
| 13-9 | Два SQL-запроса | VERIFIED | прежний тест не изменён, в гейте пройден |
| 14-1 | Страница называет причину и срок, часы из API | VERIFIED | `journal-trades.tsx` `notesOf`, `journal-labels.ts`; web запущены |
| 14-2 | Releasable: только отмена, из браузера через шлюз | VERIFIED | `Row`, `isCorrectable`; e2e |
| 14-3 | Методология `model-card-v1.6.0` без обещаний | VERIFIED | `model-card.ts`; unit запущены |
| 14-4 | Инструкция объясняет правило, синхронизацию, ограничения, перезапуск, слот | VERIFIED | `docs/journal-operator.md`; неточности WR-06 и IN-10 |
| 14-5 | Восемь записей истории изменений, прочие проверки целы | VERIFIED | diff 1/1, `expect(` 50 |
| 14-6 | Полный гейт и e2e зелёные после 16-12 и 16-13 | VERIFIED | пять команд на `f0c3362`, e2e на `7a20f0b`; между ними вне `.planning` только README. Не один коммит, а один код |
| 14-7 | Только одноразовые контейнеры, чужое не удалялось | VERIFIED | по отчёту 16-14, независимо не проверялось; 52 новых тома не удалены |

### Truths планов 16-01..16-11

| ID | Статус | Замечание |
|---|---|---|
| 01-1..01-7, 02-1..02-3, 02-5..02-7, 03-1, 03-2, 03-5, 04-1, 04-3..04-5, 04-7 | VERIFIED | регрессия |
| 02-4, 02-8, 04-2, 04-6 | VERIFIED (в редакции 16-13) | к статусам добавлено аннулирование по расписанию; к D-21 добавлено исключение отмены; изменение выбрано пользователем и записано в CONTEXT |
| 03-3 | VERIFIED | ограничение на изменения фазы; проверки источника на POST синхронизации и сверки добавлены позже отдельными слияниями по просьбе пользователя |
| 03-4 | FAILED (частично) | меню ссылается на журнал |
| 05-1..05-4, 05-6..05-11, 05-14 | VERIFIED | изменённые тексты в редакции 16-14 |
| 05-5 | PRESENT_BEHAVIOR_UNVERIFIED | цикл отправки не исполняется тестами |
| 05-12 | VERIFIED | e2e: предвыбор и фокус на select |
| 05-13 | FAILED (частично) | есть вторая ссылка |
| 06-1..06-5, 06-7..06-9, 06-11 | VERIFIED | регрессия |
| 06-6, 06-10 | VERIFIED (в редакции 16-14) | новый текст об ожидании; releasable-строка имеет кнопку отмены |
| 07-1, 07-3, 07-4 | VERIFIED | backstop-тесты в прогоне 18 из 18; UAT пункт 7 |
| 07-2 | insufficient_spec | UAT пункт 2 pending |
| 07-5, 07-6 | VERIFIED | в инструкции устаревшая строка WR-03 |
| 08-1, 08-2, 08-4 | VERIFIED | миграция и схема не менялись |
| 08-3 | PASSED (override) | перенесён без изменений; принят `Vlad (выбор поручен ассистенту: «реши сам»)`, 2026-11-29T11:53:58Z |
| 09-1 | VERIFIED (в редакции 16-14) | версия `model-card-v1.6.0`, запись v1.5.0 сохранена |
| 09-2, 11-1..11-3 | VERIFIED | регрессия |
| 10-1, 10-3, 10-5, 10-7 | VERIFIED | регрессия |
| 10-2, 10-4, 10-6 | VERIFIED (в редакции 16-13) | 10-6 прямо отменён пробелом UAT 3; в 10-2 и 10-4 действует исключение отмены |

**Score:** 93/97 (3 критерия ROADMAP и 90 из 94 применимых truths, из них 1 PASSED (override)). FAILED: 2. Present, behavior-unverified: 1. Abstain (insufficient_spec): 1.

### Решения пользователя из UAT (перенесены)

| Пункт | Решение |
|---|---|
| 1 | pass с оговоркой: на постоянной базе запись и отмена не выполнялись |
| 3 | исправить вечное ожидание (выполнено); отсутствие постраничного вывода и CLV принято |
| 4 | ужесточения планировщика приняты |
| 5 | приняты P-01, P-02, P-03; P-04 решён override. Позже контрольная точка 16-13 ввела исключение из P-01, о чём в вопросе было сказано |
| 6 | крайние случаи и запреты judgment планов 01..11 приняты; косвенные пути (копии, логи) отдельно не проверялись |
| 7 | pass |
| 9 | исправить WR-02 (выполнено); T-16-17 принят |
| 10 | pass |
| 2, 8 | pending |
| вне UAT | маршрут с `operator_token` на порту web оставить («Оставить») |

### Запреты планов 16-12..16-14 (judgment-tier)

Вердикты не авторитетны: каждый помечен `unverified-prohibition — human review recommended`.

| Запрет | Оценка | Основание |
|---|---|---|
| 12: не менять префиксы, Basic, cookie, подпись, upgrade | соблюдён планом | префиксы расширены отдельными слияниями |
| 12: не трогать процессы разработчика | по SUMMARY соблюдён | независимо не проверяется |
| 13: не менять миграции и схему | соблюдён | пустой diff |
| 13: не менять приём, синхронизацию, расчёт; не писать POSTPONED/CANCELLED | соблюдён | пустой diff |
| 13: не добавлять строк без действия оператора | соблюдён | новых писателей нет, строка создаётся только в `record()` |
| 13: не реализовывать до ответа | соблюдён | порядок коммитов |
| 14: без денежных глаголов, советов, обещаний, срочности | под вопросом | копирайт-гард зелёный, но `releaseNote` обещает новую запись (WR-05) |
| 14: не менять правило, API, миграции, приём | соблюдён | коммиты 16-14 касаются web, текстов, тестов, документов |
| 14: не менять `ci.yml`, `vitest.config.ts`, тайм-ауты; без push | соблюдён | пустой diff; `origin/main` = `f0c3362` отправлен другой сессией пользователя. Повтор e2e шёл с `--global-timeout=2400000` в командной строке, тайм-ауты тестов не менялись |

### Угрозы T-16-39..T-16-54 (в `16-SECURITY.md` их нет)

| ID | Severity | Disposition | Оценка | Основание |
|---|---|---|---|---|
| T-16-39 | high | mitigate | closed | заголовки в `server.mjs`, `frame:`, e2e |
| T-16-40 | high | mitigate | closed | заголовки не зависят от пути; тесты `%6A`, `%2F` |
| T-16-41 | medium | mitigate | closed | замена XFO и дописанная политика, unit |
| T-16-42 | low | accept | accepted (только планировщик) | записан в deferred-items; e2e показал 404 |
| T-16-43 | medium | mitigate | closed в документах | инструкция требует перезапуска; сам перезапуск за пользователем |
| T-16-44 | high | mitigate | closed | только CANCEL, будущее начало, нет результата, проверка в транзакции; unit и `void:` |
| T-16-45 | medium | accept | accepted | показан на контрольной точке, описан в инструкции |
| T-16-46 | medium | accept | accepted (только планировщик) | отдельного подтверждения нет |
| T-16-47 | low | mitigate | closed | `isBefore`, unit |
| T-16-48 | medium | mitigate | closed | версия правила, `voidReason`, policy, история изменений |
| T-16-49 | low | mitigate | closed | одна колонка, гарды, два запроса |
| T-16-50 | medium | mitigate | closed с остатком | часы из API и константы; остатки WR-05, WR-06 |
| T-16-51 | medium | mitigate | closed | `releasable` с сервера, повторная проверка и триггер |
| T-16-52 | medium | mitigate | closed с остатком | копирайт-гард; WR-05 он не ловит |
| T-16-53 | high | mitigate | closed по отчёту | свидетельство только SUMMARY 16-14 |
| T-16-54 | medium | mitigate | closed | настройки гейта не менялись; ослабление `journal-isolation` сделано коммитом `8c8f28f` вне планов по просьбе владельца |
| T-16-SC | high | mitigate | closed | зависимости не менялись (в `apps/web/package.json` только команда start из `75c3e96`) |

Открытых угроз уровня high из этих планов нет. Вне реестра: принятый риск `operator_token`, WR-04, CR-01. `16-SECURITY.md` нужно дополнить.

### Deferred Items

Позднейших фаз, покрывающих открытые пункты, нет.

### Advisory (New Scope, Unevidenced)

| # | Находка | Категория | Почему не блокирует |
|---|---|---|---|
| 1 | После переноса начавшегося матча приём коэффициентов вне журнала снова открыт | other | вне объёма фазы, не прогонялось (перенесено) |
| 2 | WR-04: порт web без защиты от фрейма и подмены DNS | security | вне must-have фазы, не прогонялось |

Прежний пункт о тайм-ауте CI снят: задание `integration` прошло за 8 минут 44 секунды при пределе 25 минут.

## Required Artifacts

| Артефакт | Статус | Замечание |
|---|---|---|
| `security.mjs`, `server.mjs` (`withFrameProtection`) | VERIFIED | существует, подключён |
| `policy.ts`, `admission.ts`, `statistics.ts`, `contract.ts` | VERIFIED | используются репозиторием, сервисом, разбором web |
| `journal.repository.ts`, `journal.service.ts` | VERIFIED | |
| `journal-labels.ts`, `journal-trades.tsx`, `journal-client.tsx`, `journal-view.tsx`, `journal-types.ts` | VERIFIED | |
| `model-card.ts`, `docs/journal-operator.md` | VERIFIED | замечания WR-03, WR-06, IN-10 |
| тесты 16-12..16-14 | VERIFIED | |
| `deferred-items.md` «слот остаётся занят» | не применяется | условие `void-final-no-release` |
| артефакты 16-01..16-11 | VERIFIED | `verify.artifacts` код 0 |

## Key Link Verification

`verify.key-links`: все 14 планов, код 0. Статус WIRED.

## Data-Flow Trace (Level 4)

| Данные | Источник | Статус |
|---|---|---|
| `voidReason`, `releasable` | `Fixture`, `ResultVersion`, `PaperTrade.receipt` -> `classify`/`rowOf` -> API -> строгий разбор -> страница | FLOWING |
| `scheduleVoidWindowHours` | `JOURNAL_SCHEDULE_VOID_RULE` -> policy ответа -> тексты | FLOWING |
| серии и банкролл Келли | `classifyAll(facts, now)` | FLOWING |

## Behavioral Spot-Checks

| Поведение | Команда | Результат | Статус |
|---|---|---|---|
| Unit-проект (включая `schedule void`, `slot release`, frame headers) | `pnpm exec vitest run --project unit` | 1940 из 1940 | PASS |
| Web | `pnpm --filter @bet-stats/web test` | 586 из 586 | PASS |
| Интеграционные и e2e | не запускались | свидетельства выше | SKIP |
| CR-01 | чтение кода: `next/dist/server/lib/router-utils/resolve-routes.js:117` строит initURL из `opts.hostname`; `next start --hostname 0.0.0.0`; у сервиса web в compose нет `OPERATOR_BASIC_*` | `Location` на `0.0.0.0:3000` по коду | не прогонялось |

## Probe Execution

Фаза не объявляет probe-скриптов; шаг не применяется.

## Test Quality Audit

| Тесты | Требования | Отключённые | Замечание |
|---|---|---|---|
| `journal-admission`, `journal-statistics` | JRN-01..03 | 0 | границы срока; по SUMMARY проверены внесением искажений |
| `journal-api` (`void:`) | JRN-01..03 | 0 | прежние тесты не изменены (0 удалённых строк) |
| `operator-gateway` (`frame:`) | JRN-01, JRN-03 | 0 | настоящий процесс |
| `journal-gateway.spec.ts` | JRN-01..04 | 0 | положительный контроль фрейма; не входит в GitHub CI |
| `journal-view.test.ts` | JRN-02, JRN-03 | 0 | закрепляет текст WR-05 и `SUSPENDED` (IN-14) |
| `journal-isolation` | JRN-04 | 0 | правило ссылок ослаблено по просьбе владельца |

## Requirements Coverage

Планы 16-12..16-14 объявляют JRN-01..JRN-04; осиротевших требований нет. Отметки `Gaps Found` в `REQUIREMENTS.md` устарели относительно кода; файл не менялся.

| Требование | Статус | Свидетельство и замечание |
|---|---|---|
| JRN-01 | SATISFIED | SC1; защита времени переноса в базе неполна (override 08-3) |
| JRN-02 | SATISFIED | SC2; аннулированные по расписанию исключены явно |
| JRN-03 | SATISFIED | SC3; исправления только новыми строками; `TRUNCATE` не запрещён (IN-04) |
| JRN-04 | SATISFIED с оговоркой | данные журнала не попадают в публичные read-модели и контур приватности. Доступ: любой, кто достаёт до порта web, получает операторский вход, включая журнал (принятый пользователем риск, по чтению кода). Правило ссылок D-08 нарушено по просьбе владельца (пробелы выше) |

## Anti-Patterns Found

Маркеров `TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER` в файлах, изменённых с прошлой проверки, и добавленных `.only`, `.skip`, `.todo`, `.fixme` не найдено.

### Оценка 16-REVIEW.md относительно must-have

| Находка | Нарушает must-have | Уровень для фазы | Основание |
|---|---|---|---|
| CR-01 | нет | WARNING, требует решения; не блокирует цель | подтверждена чтением кода. Вход через `:8080/internal/journal` и ссылка центра операций (относительная) работают. Страдает пункт меню вне планов фазы: в контейнере всегда, с другого устройства при локальном запуске с передачей токена на `localhost` этого устройства. Строка инструкции о пункте меню для контейнера неверна. Файл изменён после прошлой проверки; открытая critical может остановить шаг ship |
| WR-03 | нет (неточность в артефакте 07-5) | WARNING | `docs/journal-operator.md`, «Шлюз перестал отвечать» |
| WR-04 | нет | Advisory | порт web, не журнал |
| WR-05 | под вопросом запрет 14 об обещаниях | WARNING, человеку | слот освобождается, обещанная новая запись часто невозможна; отмена необратима |
| WR-06 | нет буквально; неточность в 14-4 | WARNING, человеку | см. пробел UAT 1, пункт 4 |
| IN-01..IN-14 | нет | Info | см. обзор |

### Устаревшие записи планирования

| Файл | Что устарело |
|---|---|
| `16-UAT.md` | пробелы 3 и 9 числятся `failed`, статус `testing` |
| `16-SECURITY.md` | нет T-16-39..T-16-54; WR-02 назван ожидающим исправления |
| `16-REVIEW-DISPOSITION.md` | WR-01 и WR-02 числятся `open`, обзор считает их закрытыми |
| `deferred-items.md` | пункты «Гейт плана 16-14 не пройден» и «Требует решения пользователя» не обновлены |
| `16-14-SUMMARY.md` | coverage D5 `fail`, тело ниже обновления описывает остановку |
| `ROADMAP.md` | планы 16-12..16-14 названы planned в строке счётчика |

## Требуется проверка человеком

1. **UAT 2, мобильный список и темы.** Пункты списка различимы, полный текст под полем, линии кривых видны. Нативный список автотестами не проверяется.
2. **UAT 8, блокировка кнопок.** Задержать ответ записи; все мутации отключены до ответа и включаются после успеха, отказа и обрыва сети.
3. **CR-01.** Исправлять перенаправление меню или записать отказ.
4. **WR-05.** Исправить или принять подсказку об освобождении слота.
5. **WR-06.** Решить по `AWARDED`, `SUSP`, `INT` и строке инструкции.
6. **Запреты 16-12..16-14, P-05, P-06, T-16-42, T-16-46.** Явные решения.
7. **Постоянное окружение.** Перезапустить стек, проверить заголовки через шлюз; на реальном переносе синхронизировать прошедшие даты и убедиться, что сделка аннулируется.

## Сводка пробелов

Два пробела с одной причиной: пункт «Журнал» в главном меню противоречит must-have 03-4 и 05-13. Изменение сделано по просьбе владельца, поэтому рекомендуется принять override и дописать изменение D-08 в `16-CONTEXT.md`; планирование нового цикла для этого не требуется. CR-01 решается отдельно. Пробелы UAT 3 и 9 закрыты.

---

_Verified: 2026-11-29T19:13:43Z_
_Verifier: Claude (gsd-verifier)_
