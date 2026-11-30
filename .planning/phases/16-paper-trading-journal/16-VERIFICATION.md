---
phase: 16-paper-trading-journal
verified: 2026-11-30T06:38:26Z
status: human_needed
score: 96/97 must-haves verified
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
  - "apps/web/next.config.ts"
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
  - "packages/football-data/src/providers/api-football/normalize.ts"
  - "packages/football-data/src/providers/football-data-org/normalize.ts"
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
  - "tests/unit/provider-fixture-status.test.ts"
  - "tests/unit/responsible-copy.test.ts"
  - "tests/unit/scanner-guards.test.ts"
covered_digest: "v4:sha256:0d7621d208d28678068d40d464adc9c28352948402f7bdadc4c61da9708651a0"
behavior_unverified: 0
overrides_applied: 3
overrides:
  - must_have: "Триггер отклоняет вставку после начала матча и после появления результата или расчёта, а также квитанцию не VALUE_CANDIDATE и снимок не ISSUED, не PRODUCTION или вида INITIAL"
    reason: "Правило переноса начавшегося матча соблюдает приложение. Недостающая проверка триггера важна только при прямой SQL-вставке, а такой доступ к базе позволяет удалить и сам триггер (T-16-32). Опубликованная миграция заморожена (D-20); пункт остаётся в deferred-items.md. Задокументированные ложные допуски самого приложения (T-16-33, T-16-37, T-16-38) этим исключением не покрываются."
    accepted_by: "Vlad (выбор поручен ассистенту: «реши сам»)"
    accepted_at: "2026-11-29T11:53:58Z"
  - must_have: "К PaperTrade обращается только модуль apps/api/src/modules/journal, модуль импортируется только из app.module.ts, а публичные страницы, навигация, сканер и страница матча не ссылаются на журнал; тест имеет красные синтетические случаи (JRN-04, D-08, D-23)"
    reason: "По просьбе владельца в главное меню добавлен пункт «Журнал» через вход шлюза (8c8f28f). Остальные части правила изоляции действуют и проверяются тестом."
    accepted_by: "Vlad"
    accepted_at: "2026-11-29T19:29:28Z"
  - must_have: "Вход в журнал - прямой адрес и ссылка «Журнал симуляции» из центра операций с целью не ниже 44px; других ссылок на журнал нет (JRN-04, D-08)"
    reason: "По просьбе владельца добавлен второй вход из главного меню (8c8f28f). Прежние входы сохранены."
    accepted_by: "Vlad"
    accepted_at: "2026-11-29T19:29:28Z"
re_verification:
  previous_status: human_needed
  previous_score: 95/97
  gaps_closed:
    - "Truth 05-5 (блокировка кнопок на время записи): проверка поведения добавлена в 0562798 и прошла в e2e 16 из 16"
    - "CR-01: пункты меню «Журнал» и «Операции» строят адрес по Host браузера (fd138b0); UAT пункт 11"
    - "WR-06: AWARDED, SUSP и INT читаются как CANCELLED (74c9f6d); UAT пункт 13"
    - "WR-05, подсказка под записью: больше не обещает новую запись без оговорки (4646967); UAT пункт 12. Часть находки о панели отмены не исправлена, см. human_verification"
    - "Запреты планов 16-12..16-14, P-05, P-06, T-16-42, T-16-46: решения пользователя (UAT пункт 14)"
    - "Постоянное окружение: стек перезапущен, пользователь зачёл пункт с оговорками (UAT пункт 15)"
  gaps_remaining: []
  regressions: []
advisory:
  - finding: "Вне журнала: после переноса начавшегося матча в будущее приём коэффициентов снова принимает книги, а расчёт отбирает их по текущему времени начала"
    category: other
    reason: "Перенесено из прошлых проверок. Журнал такие квитанции отклоняет; влияние на value-расчёт выведено чтением кода. Разрешается отдельной задачей"
    evidence_status: "не прогонялось"
  - finding: "WR-04: прямой порт web не запрещает фреймы и не проверяет Host; POST синхронизации и сверки обходятся кликджекингом или подменой DNS, хотя README обещает отклонение чужих запросов"
    category: security
    reason: "Вне must-have фазы (запись журнала на порту web без подписи шлюза получает 404). Разрешается отдельной задачей или правкой README"
    evidence_status: "чтение кода (16-REVIEW.md); не прогонялось"
  - finding: "IN-16: football-data.org EXTRA_TIME и PENALTY_SHOOTOUT не перечислены и роняют синхронизацию окна лиги"
    category: other
    reason: "Названия кодов взяты из перечня провайдера, примеров в репозитории нет. Повторный запуск после окончания матча проходит"
    evidence_status: "чтение кода; не прогонялось"
human_verification:
  - test: "UAT пункт 2 (отложен пользователем в бэклог 999.1, это не новая задача): на телефоне или в эмуляции раскрыть список квитанций с длинными названиями; пройти страницу в светлой, тёмной и forced-colors темах (truth 07-2)"
    expected: "Пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны"
    why_human: "Backstop-truth о нативном раскрытом списке на мобильном автотестами не проверяется; пользователь отложил проверку, но не принял truth через override"
  - test: "Новое (остаток WR-05): на записи, аннулированной по расписанию, нажать «Отменить сделку», прочитать текст панели и решить: исправить или принять"
    expected: "Для освобождаемой записи панель не обещает повторную запись, либо текущий текст принят явно"
    why_human: "Панель показывает общий cancelText («сделку можно только записать заново до начала матча»), а сервер такую запись часто отклоняет; UAT пункт 12 записан как исправленный только для подсказки под записью; запрет обещаний (D-24) уровня judgment"
---

# Phase 16: Paper-Trading Journal — отчёт о верификации

**Цель фазы:** The operator validates the whole value loop without wagering — recording simulated trades against immutable receipts and reading honest bankroll, drawdown, ROI, and yield statistics with append-only corrections.
**Проверено:** 2026-11-30T06:38:26Z (HEAD `cbb8b1f`; после `0562798` вне `.planning` изменений нет)
**Статус:** human_needed
**Повторная проверка:** да, прежний отчёт устарел после `fd138b0`, `4646967`, `74c9f6d`, `aae902e`, `0562798`

## Краткий вывод

Цель фазы в коде достигнута: три критерия успеха ROADMAP и требования JRN-01..JRN-04 выполнены. Блокирующих пробелов и регрессий не найдено.

Статус не `passed` по двум пунктам для человека:

1. Truth 07-2 (мобильный список) остаётся непроверенным. Пользователь отложил эту проверку в бэклог 999.1.
2. Новый остаток WR-05: панель отмены освобождаемой записи по-прежнему говорит о повторной записи, которую сервер часто отклонит.

Из прежних открытых пунктов остальные закрыты в `16-UAT.md` (оговорки перечислены ниже). Три прежних override перенесены без изменений текста, причин и авторов; новых не добавлено.

## Источники свидетельств

| Свидетельство | Как получено |
|---|---|
| typecheck, lint (0 ошибок), unit 1959 из 1959, web 586 из 586, 2026-11-29 | отчёт вызывающего; не повторялось |
| `pnpm test:integration:docker`: 94 файла, 1007 из 1007, 2026-11-30 | отчёт вызывающего; не повторялось |
| e2e `journal-gateway.spec.ts` 16 из 16 на `0562798` | отчёт вызывающего; `test-results/.last-run.json` = passed, 22:16:37 +01:00; в файле 8 тестов, два проекта |
| Выборочный unit-прогон (journal, статусы провайдеров, меню, шлюз, копирайт-гард, CLV-гард, методология): 10 файлов, 382 из 382 | выполнен в этой проверке |
| Web: `journal-view.test.ts` и `route.test.ts`, 271 из 271 | выполнен в этой проверке |
| `git diff 0562798 HEAD -- . ':!.planning'` пуст | выполнено |
| `verify.artifacts`, `verify.key-links` по 14 планам | выполнено; единственный отрицательный ответ: условный артефакт 16-13 для невыбранного `void-final-no-release` |
| Чтение кода: домен журнала, репозиторий, сервис, контроллер, прокси, шлюз, страница, миграция | выполнено |
| CI: последний прогон 46287480575 на `f0c3362`, success | `gh run list` |
| Интеграционный набор, e2e, сборка, Docker, постоянная база, процессы пользователя | не запускались и не затрагивались |

`methodology.spec.ts` в последний раз прогонялся на `7a20f0b` (18 из 18 вместе с прежним составом журнала). Страница методологии, `model-card.ts` и эта спецификация после этого не менялись. Локальная ветка опережает `origin/main` на 25 коммитов: изменения после `f0c3362` (шлюз, маршрут входа, `next.config.ts`, нормализаторы, тексты, тесты, README) в CI не проверялись. Миграция и `mutation-rejection.test.ts` после этого коммита не менялись.

## Goal Achievement

### Критерии успеха ROADMAP

| # | Критерий | Статус | Свидетельство |
|---|---|---|---|
| SC1 | Запись симулированной сделки по неизменяемой квитанции, flat и Келли не больше 1/4 | VERIFIED | `policy.ts`: доли только 0.25 и 0.125; `parseJournalCommand` и CHECK миграции не принимают другие; `recordTerms` берёт коэффициент и вероятность из квитанции; интеграционные `record:` |
| SC2 | Кривые, просадка, ROI, yield, знаменатели с возвратами, ворота, явное исключение pending и void | VERIFIED | `statistics.ts`: в расчёт идут только SETTLED, push входит в `stakedUnits`, ворота 30, счётчики всех статусов; unit запущены |
| SC3 | Только добавление с замещением (тест отклонения изменения в CI), пометка симуляции, словарь без пополнений и выводов, нет утечки в публичные модели и контур приватности | VERIFIED | триггер `PaperTrade_guarded_append_only`; `rejects PaperTrade mutation and removal as immutable`, CI на `f0c3362`; пометка во всех состояниях `JournalView`; копирайт-гард и `journal-isolation` запущены. Оговорка о доступе через порт web: Requirements Coverage |

### Truths планов 16-01..16-11

| ID | Статус | Свидетельство и замечание |
|---|---|---|
| 01-1..01-7 | VERIFIED | трассирующий тест в интеграционном прогоне; код прокси, сервиса, миграции; CLV-гард запущен; `PaperTrade` нет в таблицах учебного восстановления |
| 02-1..02-8 | VERIFIED (02-4, 02-8 в редакции 16-13) | `admission.ts`, `kelly.ts`, `statistics.ts`; unit запущены; к статусам добавлено аннулирование по расписанию, к D-21 исключение отмены |
| 03-1, 03-2, 03-5 | VERIFIED | `security.mjs`, `isSameOriginMutation`, `route.test.ts` запущен |
| 03-3 | VERIFIED | ограничение на изменения фазы; проверки источника на POST синхронизации и сверки добавлены позже отдельными слияниями по просьбе пользователя |
| 03-4 | PASSED (override) | меню ссылается на журнал; принят `Vlad`, 2026-11-29T19:29:28Z; остальные правила изоляции проверяет тест |
| 04-1..04-7 | VERIFIED (04-2, 04-6 в редакции 16-13) | `journal.repository.ts`, `journal.service.ts`; интеграционный прогон (два SQL-запроса, конкурентные записи, исправления); CLI нет |
| 05-1..05-4, 05-6..05-11, 05-14 | VERIFIED | `journal-view.tsx`, `journal-entry-form.tsx`, `journal-client.tsx`, `journal-types.ts`, `journal-labels.ts`, стили `.journal`; web-тесты запущены |
| 05-5 | VERIFIED (было: поведение не проверено) | тест `every write control stays disabled until a delayed write is answered`: новая запись и отмена; успех, отказ 409, обрыв сети; кнопки отключены до конца ответа и повторного чтения, затем восстановлены. Отказ и обрыв подставлены браузером; вручную не проверялось |
| 05-12 | VERIFIED | предвыбор и фокус на select в e2e |
| 05-13 | PASSED (override) | есть второй вход из меню; принят `Vlad`, 2026-11-29T19:29:28Z; ссылка центра операций на месте |
| 06-1..06-11 | VERIFIED (06-6, 06-10 в редакции 16-14) | `journal-series.tsx`, `journal-charts.tsx`, `journal-trades.tsx`; web-тесты; фокус панели в e2e |
| 07-1, 07-3, 07-4 | VERIFIED | backstop-тесты входят в прогон 16 из 16 |
| 07-2 | insufficient_spec | UAT пункт 2 skipped, отложен в 999.1; в счёт не входит |
| 07-5 | VERIFIED | `docs/journal-operator.md`; строка «Шлюз перестал отвечать» устарела (WR-03) |
| 07-6 | VERIFIED | прогоны на текущем коде из отчёта вызывающего, сборка по записям UAT 12 и 13; методология e2e см. оговорку выше |
| 08-1, 08-2, 08-4 | VERIFIED | миграция и схема не менялись после `13c04f6`; `journal-schema.test.ts` |
| 08-3 | PASSED (override) | триггер читает только текущий `kickoffUtc`; принят `Vlad (выбор поручен ассистенту: «реши сам»)`, 2026-11-29T11:53:58Z |
| 09-1, 09-2 | VERIFIED (09-1 в редакции 16-14) | `model-card-v1.6.0`, запись v1.5.0 сохранена; копирайт-гард запущен |
| 10-1..10-7 | VERIFIED (10-2, 10-4, 10-6 в редакции 16-13) | `journalKickoffReached`, `isJournalTradeFrozen`, `kickoffAtRecord`; интеграционные `reschedule:`; 10-6 отменён пробелом UAT 3 |
| 11-1..11-3 | VERIFIED | тайм-ауты 120 000 мс на месте; 11-3 по отчётам, независимо не проверяется |

### Truths планов 16-12..16-14

| ID | Статус | Свидетельство |
|---|---|---|
| 12-1..12-3 | VERIFIED | `server.mjs` ставит заголовки до разбора цели и накладывает на ответ upstream; `withFrameProtection`; unit и `frame:` |
| 12-4 | VERIFIED | `another page cannot frame the journal` в прогоне 16 из 16 |
| 12-5 | VERIFIED | план их не менял; `fd138b0` позже изменил только значение `x-operator-gateway-origin`, штамп `x-operator-gateway-host`, префиксы, аутентификация и upgrade прежние |
| 13-1, 13-2 | VERIFIED | записи в SUMMARY и CONTEXT (регрессия) |
| 13-3 | не применяется | выбран `void-final-release` |
| 13-4..13-9 | VERIFIED | `isJournalTradeVoidedBySchedule`, `isJournalSlotReleasable`, `evaluateJournalCorrection`; unit запущены; интеграционные `void:` |
| 14-1, 14-2 | VERIFIED | `notesOf`, `Row`, часы из `policy`; web и e2e `voided by the schedule`. Остаток WR-05 касается панели отмены, не этих формулировок |
| 14-3..14-5 | VERIFIED | `model-card.ts`, инструкция, спецификация методологии |
| 14-6 | VERIFIED | прогоны на текущем коде; методология e2e см. оговорку выше |
| 14-7 | VERIFIED | по отчёту 16-14, независимо не проверялось |

**Score:** 96/97 (3 критерия ROADMAP и 93 из 94 применимых truths, из них 3 PASSED (override)). FAILED: 0. Present, behavior-unverified: 0. Abstain (insufficient_spec): 1.

Чтобы принять 07-2 без проверки на телефоне, нужен override с решением пользователя. Верификатор его не добавляет.

### Изменения после прошлой проверки

| Изменение | Результат | Остаток |
|---|---|---|
| `fd138b0` (CR-01) | `route.ts` берёт имя хоста из `Host`; при штампе шлюза, без учётных данных или с непригодным `Host` отвечает относительным `Location` без токена; unit запущены | WR-07: токен уходит на любое имя из `Host`; риск принят пользователем 2026-11-30 (R-16-07). IN-15: неточная строка инструкции о входе |
| `4646967` (WR-05) | `releaseNote` называет условие новой записи | `cancelText` не менялся; панель освобождаемой записи показывает его (`journal-trades.tsx:144`). Эта часть была названа в исходной находке; `journal-view.test.ts` закрепляет прежний текст |
| `74c9f6d` (WR-06) | AWARDED, SUSP, INT читаются как CANCELLED; unit запущены | Названия AWARDED и SUSP на реальных ответах не проверялись. По 16-REVIEW.md, статус API-Football в `Fixture.status` текущей связкой воркера не попадает |
| `0562798` | тест задержанной записи, прикладной код не менялся | нет |

### Проверки человеком из планов и UAT

| Источник | Тема | Результат и оговорка |
|---|---|---|
| 07 human-check 1, UAT 1 | Миграция на постоянной базе | pass («зачесть»); запись и отмена на постоянной базе не выполнялись |
| 07 human-check 2, UAT 2 | Мобильный список и темы | skipped, бэклог 999.1; на ПК только автотесты. Остаётся в human_verification |
| 07 human-check 3, UAT 3 | Отменённые матчи, постраничный вывод, CLV | pass; ожидание исправлено; отсутствие постраничного вывода и CLV принято. Нужна синхронизация; «запланированный» матч без результата ждёт без срока |
| 07 human-check 4, UAT 4 | Ужесточения планировщика | pass |
| 07 human-check 5, UAT 6 | Edge probe и запреты 01..11 | pass; копии и логи отдельно не проверялись |
| UAT 5 | P-01..P-04, риски переноса | pass |
| UAT 7 | e2e на release-стеке | pass; позднее перекрыт прогоном 16 из 16 |
| UAT 8 | Задержанная запись | pass по автотесту; вручную не проверялось |
| UAT 9 | T-16-17 и WR-02 | pass; WR-02 исправлен, T-16-17 принят |
| UAT 10 | Задание integration в CI | pass на `f0c3362` |
| UAT 11 | Переходы из меню | pass на ПК; с другого устройства и в контейнерах вручную не проверялось |
| UAT 12 | WR-05 | pass для подсказки под записью; панель отмены см. human_verification. Примечание о неперезапущенной e2e-спецификации снято прогоном 16 из 16 |
| UAT 13 | WR-06 | pass; на реальных ответах провайдеров не проверялось |
| UAT 14 | Запреты 12..14, P-05, P-06, T-16-42, T-16-46 | pass; подтверждено до повторного обзора, указавшего на остаток WR-05 |
| UAT 15 | Перезапуск, заголовки, реальный перенос | pass («Зачесть»); заголовки после входа на запущенном приложении не смотрелись, аннулирование на реальном переносе не проверялось |

### Запреты (judgment-tier)

Все запреты планов подтверждены пользователем (UAT 6 и 14). Один требует повторного взгляда по новым данным: запрет плана 14 на обещания в текстах журнала (D-24) против `cancelText` на освобождаемой записи. Пометка: `unverified-prohibition — human review recommended`. Прочие запреты 10 и 12..14 регрессии не показали: миграция и схема не менялись, новых писателей `PaperTrade` нет. Приём статусов провайдеров изменён `74c9f6d` позже планов по решению пользователя.

### Угрозы

`16-SECURITY.md` по-прежнему не содержит строк T-16-39..T-16-54 (есть только принятые риски R-16-05 и R-16-06). По прежней оценке и текущему коду они закрыты или приняты: T-16-39..41, 43..45, 47..49, 51, 53, 54 closed; T-16-42 и T-16-46 accepted пользователем; T-16-50 и T-16-52 closed с остатком WR-05 (панель отмены). Открытых угроз уровня high из этих планов нет. Принятые вне реестра: `operator_token` на открытом порту web и R-16-07.

### Deferred Items

Позднейших фаз вехи, покрывающих открытые пункты, нет (фаза 16 последняя). Бэклог 999.1 фазой вехи не является, поэтому truth 07-2 оставлен в human_verification.

### Advisory (New Scope, Unevidenced)

| # | Находка | Категория | Почему не блокирует |
|---|---|---|---|
| 1 | После переноса начавшегося матча приём коэффициентов вне журнала снова открыт | other | вне объёма фазы, не прогонялось (перенесено) |
| 2 | WR-04: порт web без защиты от фрейма и подмены DNS | security | вне must-have фазы, не прогонялось |
| 3 | IN-16: статусы дополнительного времени роняют синхронизацию лиги | other | вне must-have фазы, не прогонялось |

## Required Artifacts

| Артефакт | Статус | Замечание |
|---|---|---|
| артефакты 16-01..16-12 и 16-14 | VERIFIED | `verify.artifacts` код 0 |
| артефакты 16-13 | VERIFIED (6 из 6 применимых) | `deferred-items.md` «слот остаётся занят» относится к невыбранному варианту |
| домен журнала, модуль API, прокси, страница журнала | VERIFIED | существуют, содержательны, подключены (`JournalModule` в `app.module.ts`) |
| `docs/journal-operator.md` | VERIFIED | замечания WR-03, IN-10, IN-15 |

## Key Link Verification

`verify.key-links`: все 14 планов, код 0. Статус WIRED. Цепочка шлюз, прокси, контроллер, репозиторий, триггер подтверждена также чтением кода.

## Data-Flow Trace (Level 4)

| Данные | Источник | Статус |
|---|---|---|
| сделки, серии, кривые, цепочки | `PaperTrade`, `ValueReceipt`, `SettlementReceipt`, `ValueSettlement` -> `queryTrades` -> домен -> API -> строгий разбор -> страница | FLOWING |
| доступные квитанции и предпросмотр | `queryReceiptFacts` -> `evaluateJournalAdmission`, `previewJournalStakes` -> форма | FLOWING |
| `voidReason`, `releasable`, срок | `Fixture`, `ResultVersion`, `JOURNAL_SCHEDULE_VOID_RULE` -> `classify`, `rowOf`, `policy` -> страница | FLOWING |

## Behavioral Spot-Checks

| Поведение | Команда | Результат | Статус |
|---|---|---|---|
| Правила домена, статусы провайдеров, меню, изоляция, копирайт- и CLV-гарды | `pnpm exec vitest run --project unit tests/unit/journal ...` | 382 из 382 | PASS |
| Представление и прокси журнала | `pnpm --filter @bet-stats/web exec vitest run app/internal/journal internal-api/journal` | 271 из 271 | PASS |
| Интеграционный набор и e2e | не запускались здесь | отчёт вызывающего | SKIP |

## Probe Execution

Фаза не объявляет probe-скриптов; шаг не применяется.

## Test Quality Audit

| Тесты | Требования | Отключённые | Замечание |
|---|---|---|---|
| `journal-admission`, `journal-statistics`, `journal-kelly` | JRN-01..03 | 0 | границы правил |
| `journal-api`, `journal-schema`, `mutation-rejection`, `journal-tracer` | JRN-01..04 | 0 | настоящий PostgreSQL |
| `journal-gateway.spec.ts` | JRN-01..04 | 0 | не входит в GitHub CI |
| `journal-view.test.ts` | JRN-02, JRN-03 | 0 | закрепляет `cancelText` (остаток WR-05) и `SUSPENDED` (IN-14) |
| `journal-isolation` | JRN-04 | 0 | правило ссылок ослаблено по просьбе владельца |

## Requirements Coverage

Все 14 планов объявляют только JRN-01..JRN-04, и каждый ID учтён. Осиротевших требований нет. В `REQUIREMENTS.md` они всё ещё отмечены `Gaps Found` и без галочек; это устарело относительно кода, файл не менялся.

| Требование | Планы | Статус | Свидетельство и замечание |
|---|---|---|---|
| JRN-01 | 01, 02, 03, 04, 05, 07, 08, 10, 11, 12, 13, 14 | SATISFIED | SC1; защита времени переноса в базе неполна (override 08-3) |
| JRN-02 | 02, 04, 05, 06, 07, 09, 11, 13, 14 | SATISFIED | SC2; CLV в журнале нет, пользователь принял (UAT 3), хотя строка зависимостей ROADMAP его упоминает |
| JRN-03 | 01, 02, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14 | SATISFIED | SC3; исправления только новыми строками; `TRUNCATE` не запрещён (IN-04); остаток WR-05 в тексте панели |
| JRN-04 | 01, 03, 05, 07, 11, 14 | SATISFIED с оговоркой | данные не попадают в публичные read-модели и контур приватности. Доступ: через открытый порт web любой в сети, а по R-16-07 и внешний сайт при подмене DNS, может получить операторский вход, включая журнал; оба риска принял пользователь. Пункт меню принят overrides 03-4 и 05-13 |

## Anti-Patterns Found

Маркеров долга `TBD`, `FIXME`, `XXX` в файлах, менявшихся с начала фазы, нет: единственное совпадение это код статуса провайдера `"TBD"` в `api-football/normalize.ts`. Маркеров `TODO`, `HACK`, `PLACEHOLDER` и отключённых тестов (`.only`, `.skip`, `.todo`, `.fixme`) не найдено.

### Открытые находки 16-REVIEW.md

| Находка | Нарушает must-have | Уровень |
|---|---|---|
| WR-03: инструкция называет действующим исправленный дефект cookie (`docs/journal-operator.md`) | нет (неточность в артефакте 07-5) | WARNING |
| WR-04 | нет | Advisory |
| WR-05, остаток: `cancelText` | под вопросом запрет об обещаниях | WARNING, человеку |
| WR-07 | нет | риск принят (R-16-07) |
| IN-01..IN-16 | нет | Info |

### Устаревшие записи планирования

| Файл | Что устарело |
|---|---|
| `REQUIREMENTS.md` | JRN-01..JRN-04 в статусе `Gaps Found` |
| `16-SECURITY.md` | нет T-16-39..T-16-54; WR-02 назван ожидающим исправления |
| `deferred-items.md` | пункты о гейте 16-14, подсказке освобождения слота и решении по `operator_token` не обновлены; пункт о cookie-дефекте инструкции ещё актуален (WR-03) |
| `16-14-SUMMARY.md` | coverage D5 `fail`, часть тела описывает остановку |
| `ROADMAP.md` | планы 16-12..16-14 названы planned в строке счётчика |

## Требуется проверка человеком

### 1. Мобильный список и темы (truth 07-2, отложено в 999.1)

**Test:** на телефоне или в эмуляции раскрыть список квитанций с длинными названиями; пройти страницу в светлой, тёмной и forced-colors темах.
**Expected:** пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны.
**Why human:** нативный раскрытый список автотестами не проверяется. Пользователь отложил проверку; выбор: выполнить позже или принять truth через override.

### 2. Текст панели отмены освобождаемой записи (новое, остаток WR-05)

**Test:** на записи, аннулированной по расписанию, нажать «Отменить сделку» и прочитать панель.
**Expected:** текст не обещает повторную запись, либо принят явно.
**Why human:** подсказка над кнопкой говорит, что новая запись возможна только при заранее известной новой дате, а панель перед необратимым подтверждением говорит «сделку можно только записать заново до начала матча». Исправление: отдельный текст панели при `releasable`.

## Сводка пробелов

Открытых пробелов нет, регрессий не найдено. Truths 03-4, 05-13 и 08-3 приняты как PASSED (override). Фаза не получает `passed` из-за двух пунктов выше: отложенной проверки truth 07-2 и решения по остатку WR-05.

---

_Verified: 2026-11-30T06:38:26Z_
_Verifier: Claude (gsd-verifier)_
