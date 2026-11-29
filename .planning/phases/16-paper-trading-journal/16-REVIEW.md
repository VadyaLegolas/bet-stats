---
phase: 16-paper-trading-journal
reviewed: 2026-11-29T05:33:15Z
depth: standard
files_reviewed: 52
files_reviewed_list:
  - apps/api/src/app.module.ts
  - apps/api/src/modules/journal/journal.controller.ts
  - apps/api/src/modules/journal/journal.module.ts
  - apps/api/src/modules/journal/journal.repository.ts
  - apps/api/src/modules/journal/journal.service.ts
  - apps/web/app/globals.css
  - apps/web/app/internal-api/journal/[[...path]]/route.test.ts
  - apps/web/app/internal-api/journal/[[...path]]/route.ts
  - apps/web/app/internal/journal/journal-charts.tsx
  - apps/web/app/internal/journal/journal-client.tsx
  - apps/web/app/internal/journal/journal-entry-form.tsx
  - apps/web/app/internal/journal/journal-labels.ts
  - apps/web/app/internal/journal/journal-series.tsx
  - apps/web/app/internal/journal/journal-trades.tsx
  - apps/web/app/internal/journal/journal-types.ts
  - apps/web/app/internal/journal/journal-view.test.ts
  - apps/web/app/internal/journal/journal-view.tsx
  - apps/web/app/internal/journal/page.tsx
  - apps/web/app/internal/operations/page.tsx
  - apps/web/app/methodology/page.tsx
  - apps/web/components/design-tokens.test.ts
  - apps/web/src/security/operator-proxy-authorization.ts
  - docs/journal-operator.md
  - infra/operator-gateway/security.mjs
  - infra/operator-gateway/server.mjs
  - package.json
  - packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql
  - packages/database/prisma/schema.prisma
  - packages/domain/src/index.ts
  - packages/domain/src/journal/admission.ts
  - packages/domain/src/journal/contract.ts
  - packages/domain/src/journal/kelly.ts
  - packages/domain/src/journal/policy.ts
  - packages/domain/src/journal/statistics.ts
  - packages/domain/src/methodology/model-card.ts
  - tests/e2e/journal-gateway.spec.ts
  - tests/e2e/methodology.spec.ts
  - tests/helpers/journal-seed.ts
  - tests/integration/journal-api.test.ts
  - tests/integration/journal-schema.test.ts
  - tests/integration/journal-tracer.test.ts
  - tests/integration/migration-empty.test.ts
  - tests/integration/mutation-rejection.test.ts
  - tests/integration/operator-gateway.test.ts
  - tests/unit/inner-pages-design-ui.test.tsx
  - tests/unit/journal-admission.test.ts
  - tests/unit/journal-isolation.test.ts
  - tests/unit/journal-kelly.test.ts
  - tests/unit/journal-statistics.test.ts
  - tests/unit/model-card.test.ts
  - tests/unit/operator-gateway.test.ts
  - tests/unit/responsible-copy.test.ts
findings:
  critical: 0
  warning: 2
  info: 9
  total: 11
  necessity: 0
status: issues_found
---

# Фаза 16: отчёт о проверке кода

**Проверено:** 2026-11-29T05:33:15Z
**Глубина:** standard
**Файлов в объёме:** 52
**Статус:** issues_found

## Summary

Проверен операторский журнал симуляции: доменные правила, репозиторий и API, миграция `PaperTrade`, web-прокси, шлюз, страница журнала, методология и инструкция оператору. Критических дефектов не подтверждено. Прослежены идемпотентность и гонки записи (advisory lock, уникальный слот, ответ по сохранённым строкам), подпись прокси и проверка источника, строгий разбор команды и ответа, расчёт Келли, выбор головной квитанции расчёта: ошибок в этих путях не найдено.

Два предупреждения касаются гарантий, которые фаза объявляет, но обеспечивает не полностью: неизменность сделки после начала матча (D-21) и защита записей от чужой страницы (D-03).

Ограничения проверки:

- Тесты, сборка, Docker и база не запускались. Все выводы получены чтением кода.
- Производственные файлы прочитаны полностью или по диффу. Тестовые файлы проверены выборочно (диффы части изменённых, `journal-seed.ts`, `journal-isolation.test.ts`, фрагменты API, schema, tracer, e2e и proxy тестов, поиск `skip`/`only`). `journal-view.test.ts`, `journal-admission.test.ts`, `journal-kelly.test.ts`, `journal-statistics.test.ts` и `model-card.test.ts` построчно не читались.
- Дефект `parseCookies` в шлюзе и «вечное ожидание» отменённых и перенесённых матчей уже отслеживаются и в счётчики не включены.
- Миграция `20261128_phase16_paper_trades` заморожена: замечания к ней требуют новой миграции.

Наблюдение вне объёма фазы (в счётчики не входит, прогоном не подтверждено): `submitManualOdds` (`apps/api/src/modules/odds/odds.service.ts:61`) сверяет с началом матча только `capturedAt`, а `submittedAt` ставит текущим. Расчётный конвейер берёт все `VALUE_CANDIDATE` снимка прогноза (`packages/database/src/evaluation/settlement-pipeline.ts:279-282`), и триггер `guard_value_settlement` отклоняет снимок коэффициентов, отправленный после начала матча. Судя по коду, одна такая поздняя квитанция откатывает расчёт всего прогноза, и корректно записанные сделки по нему остаются «в ожидании». Стоит проверить отдельной задачей.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: После переноса начала матча начавшаяся сделка снова становится изменяемой

**File:** `packages/domain/src/journal/admission.ts:130-131,150-151`; `packages/domain/src/journal/statistics.ts:309`; `packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql:82-86`

**Issue:** Все временные правила (приложение и триггер) сравнивают время только с текущим `Fixture."kickoffUtc"`. Это изменяемое поле: синхронизация матчей перезаписывает его безусловно (`workers/data-sync/src/jobs/fixtures.ts:283`). Время начала, действовавшее при записи, в сделке не сохраняется. Приём результатов пишет только `FINISHED` (`packages/database/src/results-persistence.ts:69`), поэтому у прерванного или перенесённого матча нет `ResultVersion` и `fixtureSettled` равен `false`.

Сценарий: сделка записана, матч начался и был прерван (или стартовал по времени, которое провайдер позже заменил), синхронизация записала новую дату в будущем. После этого:

- `correctable` снова `true`, и отмену принимают и приложение, и триггер: проигрывающую сделку можно убрать из статистики, уже увидев часть матча;
- если статус вернулся в `SCHEDULED`, допуск разрешает и новую запись по старым предматчевым коэффициентам.

Это нарушает D-21 («после начала матча сделка неизменна, чтобы результат нельзя было подчистить задним числом») и текст инструкции (`docs/journal-operator.md:108`). Случай редкий и зависит от поведения провайдера, поэтому не BLOCKER.

**Fix:** Сохранять время начала в квитанции сделки и учитывать его при исправлении. Это не требует изменения миграции, так как `receipt` уже JSONB.

```ts
// journal.repository.ts, при создании строки
receipt: { /* ... */, kickoffAtRecord: located.kickoffAt.toISOString() },

// admission.ts, evaluateJournalCorrection (JournalCorrectionTarget дополняется recordedKickoffAt)
if (!isBefore(now, target.kickoffAt) || !isBefore(now, target.recordedKickoffAt)) return refuse("FIXTURE_STARTED");
```

То же условие нужно в `rowOf` (`correctable`). Этот вариант запрещает и отмену матча, честно перенесённого до начала, после старой даты: выбор между двумя поведениями следует принять явно (например, различать переносы по истории `FixtureProvenance`). Для новой записи отдельно нужно отказывать, если по этому матчу уже наступало ранее известное время начала. Защита на уровне триггера возможна только новой миграцией.

### WR-02: Проверка источника обходится кликджекингом, страницы оператора можно встроить во фрейм

**File:** `infra/operator-gateway/server.mjs:231-232`; `apps/web/src/security/operator-proxy-authorization.ts:63-75`

**Issue:** `isSameOriginMutation` проверяет, что POST отправлен документом с адреса шлюза. Ни шлюз, ни `apps/web/next.config.ts` не отдают `X-Frame-Options` или `Content-Security-Policy: frame-ancestors` (поиск по web, infra и API находит CSP только у маршрута логотипов). Чужая страница может встроить `/internal/journal?receipt=<id>` в прозрачный фрейм: квитанция будет предвыбрана, и один подставленный клик по кнопке записи даст POST с корректными `Origin` и `Sec-Fetch-Site: same-origin`. Cookie `operator_session` с `SameSite=Lax` уходит из фрейма как минимум для same-site страницы, например другого локального приложения на другом порту того же хоста: именно этот случай D-03 должен закрывать. Строки добавляются навсегда. Ущерб ограничен симуляцией, поэтому не BLOCKER.

**Fix:** Запретить встраивание для защищённых путей в шлюзе (и, как второй слой, в `headers()` Next для `/internal/:path*`), добавить тест.

```js
const responseHeaders = forwardHeaders(upstreamResponse.headers);
if (protectedPath) {
  responseHeaders["x-frame-options"] = "DENY";
  responseHeaders["content-security-policy"] = "frame-ancestors 'none'";
}
response.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders);
```

## Info

### IN-01: Пропущен пробел в тексте об ответственном использовании

**File:** `apps/web/app/methodology/page.tsx:169`
**Issue:** Выводится «…не являются советом.Финансовые доказательства используют…». Тест `inner-pages-design-ui` проверяет только вхождение первых двух предложений и этого не ловит.
**Fix:** Добавить пробел после «советом.» или вынести второе предложение в отдельный `<p>`.

### IN-02: Текст отказа `RECEIPT_NOT_SETTLEABLE` может советовать действие, которое не поможет

**File:** `apps/web/app/internal/journal/journal-labels.ts:244`; `packages/domain/src/journal/admission.ts:133`
**Issue:** Один код объединяет две причины: отправка коэффициентов не раньше начала матча и `forecastCutoff` не раньше начала (матч перенесён на более раннее время). Во втором случае повторный ввод коэффициентов по тому же прогнозу ничего не изменит.
**Fix:** Дополнить текст: «если не помогает, нужен новый прогноз», либо разделить коды.

### IN-03: Тексты состояний серии неточны в части случаев

**File:** `apps/web/app/internal/journal/journal-labels.ts:80,82`; `packages/domain/src/journal/statistics.ts:262-263`
**Issue:** Серия только из аннулированных сделок показывает «ни одна ещё не получила итог», хотя в истории у них стоит итог «Аннулирована». Серия только из заменённых записей (после смены режима) показывает «В этой серии записей нет», хотя её строки видны в истории.
**Fix:** Уточнить формулировки: «нет ни одной рассчитанной сделки», «нет действующих записей».

### IN-04: `PaperTrade` не защищена от `TRUNCATE`

**File:** `packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql:116-117`
**Issue:** Построчный триггер `BEFORE INSERT OR UPDATE OR DELETE` не срабатывает на `TRUNCATE`, поэтому гарантия «только добавление» им обходится. Это соответствует букве D-20 и общему подходу проекта (в миграциях `TRUNCATE` не запрещён).
**Fix:** При желании добавить новой миграцией триггер `BEFORE TRUNCATE ... FOR EACH STATEMENT`.

### IN-05: Учебное восстановление не сверяет новую незаменимую таблицу

**File:** `docs/journal-operator.md:132` (список в `workers/data-sync/src/jobs/backup-drill.ts:45`)
**Issue:** `PaperTrade` не входит в `DRILL_CANONICAL_TABLES`: потеря строк при восстановлении не будет замечена по счётчикам. Ограничение задокументировано.
**Fix:** Отдельной задачей добавить таблицу в список и обновить тесты.

### IN-06: Проверка источника не сравнивает схему

**File:** `apps/web/src/security/operator-proxy-authorization.ts:69-71`
**Issue:** Схема для разбора штампа `Host` берётся из самого `Origin`, поэтому `http://host` совпадает со шлюзом, доступным как `https://host` на портах по умолчанию. Риск мал и возможен только за TLS-терминатором.
**Fix:** Если появится TLS, штамповать в шлюзе настроенный внешний origin целиком и сравнивать его с `Origin`.

### IN-07: Бюджет транзакции записи больше тайм-аута прокси

**File:** `apps/api/src/modules/journal/journal.repository.ts:42-43`; `apps/web/app/internal-api/journal/[[...path]]/route.ts:6-7`
**Issue:** Ожидание 5 с плюс выполнение 8 с превышают 9 с прокси: клиент может получить `JOURNAL_UNAVAILABLE`, а строка сохранится позже. Текст «Запись могла сохраниться» и идемпотентность это покрывают, но обновление сразу после ответа может ещё не показать строку.
**Fix:** Уложить `maxWait + timeout` в бюджет прокси, например 2000 и 6000 мс.

### IN-08: Мёртвый код, дублирование и неточный комментарий

**File:** `packages/domain/src/journal/contract.ts:28,224`; `packages/domain/src/journal/policy.ts:13`; `apps/web/app/internal/journal/journal-entry-form.tsx:41,48-50,74-78,139-148`; `apps/web/app/internal/journal/journal-trades.tsx:80-86,100-109`
**Issue:** `JournalTradesSnapshot` нигде не используется. `defaultKellyFraction` не читается, а web задаёт `QUARTER` вручную. Компонент `Choice` и сборка текста предпросмотра повторены в двух файлах. Комментарий «коды в порядке проверки» неверен для `SLOT_OCCUPIED`: для новой записи он выдаётся до правил допуска (`journal.repository.ts:73,275`).
**Fix:** Удалить неиспользуемое, вынести общие `Choice` и текст предпросмотра, поправить комментарий.

### IN-09: Журнал отдаёт беттинговую аналитику без регионального и возрастного гейта

**File:** `apps/api/src/modules/journal/journal.controller.ts:14`
**Issue:** Чтение возвращает коэффициенты, вероятности и ставки Келли только под `OperatorGuard`, тогда как квитанции value и сканер закрыты `EligibilityGuard`. D-02 требует именно `OperatorGuard`, а ограничения проекта говорят о региональных ограничениях без исключения для оператора. Это вопрос решения, а не доказанный дефект.
**Fix:** Зафиксировать исключение для операторского контура в CONTEXT или добавить `EligibilityGuard`.

---

_Проверено: 2026-11-29T05:33:15Z_
_Рецензент: Claude (gsd-code-reviewer)_
_Глубина: standard_
