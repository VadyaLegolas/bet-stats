---
phase: 16-paper-trading-journal
reviewed: 2026-11-29T18:59:04Z
depth: standard
files_reviewed: 29
files_reviewed_list:
  - README.md
  - apps/api/src/modules/journal/journal.repository.ts
  - apps/api/src/modules/journal/journal.service.ts
  - apps/api/src/modules/reconciliation/reconciliation.controller.ts
  - apps/api/src/modules/reconciliation/reconciliation.service.ts
  - apps/web/app/faq/page.tsx
  - apps/web/app/internal-api/fixtures/results-sync/route.ts
  - apps/web/app/internal-api/fixtures/sync/route.ts
  - apps/web/app/internal-api/reconciliation/[[...path]]/route.ts
  - apps/web/app/internal/journal/journal-client.tsx
  - apps/web/app/internal/journal/journal-labels.ts
  - apps/web/app/internal/journal/journal-trades.tsx
  - apps/web/app/internal/journal/journal-types.ts
  - apps/web/app/internal/journal/journal-view.test.ts
  - apps/web/app/internal/journal/journal-view.tsx
  - apps/web/app/internal/operations/gateway/route.ts
  - apps/web/app/page.tsx
  - apps/web/components/release-navigation.tsx
  - apps/web/src/security/operator-proxy-authorization.ts
  - docs/journal-operator.md
  - infra/operator-gateway/security.mjs
  - infra/operator-gateway/server.mjs
  - packages/domain/src/journal/admission.ts
  - packages/domain/src/journal/contract.ts
  - packages/domain/src/journal/policy.ts
  - packages/domain/src/journal/statistics.ts
  - packages/domain/src/methodology/model-card.ts
  - tests/e2e/journal-gateway.spec.ts
  - tests/unit/primary-navigation.test.ts
findings:
  critical: 1
  warning: 4
  info: 14
  total: 19
  necessity: 0
status: issues_found
---

# Фаза 16: отчёт о проверке кода (инкрементальная, после аннулирования по расписанию)

**Проверено:** 2026-11-29T18:59:04Z
**Глубина:** standard
**Файлов в объёме:** 29 (изменения от `9889e82` до `HEAD`)
**Статус:** issues_found

## Summary

Проверены правило `schedule-void-v1` и освобождение слота (домен, API, web), защита шлюза от встраивания во фрейм и новые защищённые префиксы, проверка источника на web-прокси, проверка тела решений сверки, пункт «Журнал» в меню, тексты и инструкция оператору. В правиле аннулирования, порядке статусов, расчёте банкролла Келли и согласованности `releasable` между доменом, строгим разбором ответа, клиентом и триггером базы дефектов расчёта не подтверждено. `ResultVersion.effectiveAt`, на который опирается правило, заполняется временем начала матча (`packages/database/src/results-persistence.ts`).

Главное новое замечание: переход по пунктам «Журнал» и «Операции» строится из адреса, на котором слушает Next, а не из адреса браузера. В контейнерном окружении и с других устройств он ведёт в никуда (CR-01).

**Принятый пользователем риск (упоминается один раз, в счётчики не входит):** порт web доступен из сети без пароля, включая `/internal/operations/gateway`, который выдаёт `operator_token`, то есть весь операторский раздел.

### Статус прежних замечаний

| ID | Статус | Основание |
|----|--------|-----------|
| WR-01 | закрыт ранее, остаётся закрытым | Освобождение слота разрешает только отмену, при будущем начале и без результата (`admission.ts:219-221`), что совпадает с условиями триггера. Прежние остаточные ограничения (прямой SQL, доверие `lastUpdated`) не менялись |
| WR-02 | **закрыт** | Шлюз ставит `X-Frame-Options: DENY` и `frame-ancestors 'none'` на все ответы HTTP-обработчика (`server.mjs:196,242`, `security.mjs:47-55`). Действует после перезапуска или пересборки шлюза. Порт web без шлюза не защищён, это отдельное замечание WR-04 |
| WR-03 | открыт | `docs/journal-operator.md:126` не менялась |
| IN-01..IN-09 | открыты | Соответствующие места не менялись; номера строк обновлены |
| IN-10 | открыт, сужен | Синхронизация прошедших и дальних дат теперь описана; порядок действий в строке 144 не исправлен |
| IN-11 | открыт, сужен | `appendOnlyNote` и методология упоминают исключение, но прежнее время начала в них и в других текстах не названо |
| IN-12 | открыт | Комментарий и дублированный SQL не менялись |

Новые замечания: CR-01, WR-04, WR-05, WR-06, IN-13, IN-14.

### Ограничения проверки

- Тесты, сборка, Docker, база и серверы не запускались. Все выводы получены чтением кода, включая установленный Next 16.3.3 для CR-01.
- Из тестовых файлов выборочно прочитаны три (указаны в списке), остальные тестовые файлы объёма не читались. Добавленных `.only`, `.skip`, `.todo`, `.fixme` в диффе тестов поиск не нашёл.
- Отложенный пункт о процент-кодированных путях (`isProtectedPath` не декодирует путь): по коду Next 16.3.3 в production статический обработчик находится по декодированному пути, но рендер сопоставляет исходный и отвечает 404, а динамические маршруты сравнивают литеральный префикс как есть. Обхода новых префиксов чтением кода не найдено; прогоном это не проверялось, в счётчики не входит.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Пункты меню «Журнал» и «Операции» перенаправляют на адрес прослушивания Next вместо адреса браузера

**File:** `apps/web/app/internal/operations/gateway/route.ts:11-18`; `apps/web/components/release-navigation.tsx:11`; `infra/docker-compose.operator.yml` (окружение `web`); `docs/journal-operator.md:15`

**Issue:** В Next 16.3.3 `request.url` и `request.nextUrl` обработчика строятся не из заголовка `Host`, а из параметров запуска сервера: `next/dist/server/lib/router-utils/resolve-routes.js:117` берёт `opts.hostname || 'localhost'` и порт. `experimental.trustHostHeader` не задан. Следствия:

- **Контейнерное окружение.** Web запускается `next start --hostname 0.0.0.0` и не получает `OPERATOR_BASIC_USERNAME` и `OPERATOR_BASIC_PASSWORD`. Срабатывает ветка `route.ts:12-13`: `new URL(pathname, request.url)` даёт `Location: http://0.0.0.0:3000/internal/journal`. Шлюз передаёт `Location` без изменений, а порт 3000 наружу не опубликован. Пункт главного меню не открывается.
- **Локальный запуск с другого устройства.** `next dev` идёт без `--hostname`, поэтому `hostname` равен `localhost`. Удалённый браузер уходит на `http://localhost:8080/internal/journal?operator_token=...`, то есть на свою же машину; токен оператора получает то, что слушает там порт 8080. То же происходит при переходе из шлюза по сети.
- Инструкция (строка 15) обещает работающий переход и чтение имени и пароля из `.env`, что для контейнера неверно.

Ветка перехода для «Операций» существовала до фазы, но пункт «Журнал», параметр `?to=journal` и описание добавлены в этом объёме. `tests/unit/primary-navigation.test.ts:35-46` проверяет только порт и путь и не передаёт `Host`, поэтому дефект не ловится.

**Fix:** За шлюзом отвечать относительным `Location`, на прямом порту брать имя хоста из `Host`.

```ts
const relative = (location: string) => new NextResponse(null, { status: 307, headers: { location } });
const search = new URLSearchParams(request.nextUrl.searchParams);
search.delete("to");
const query = search.size > 0 ? `?${search}` : "";

// Behind the gateway the browser is already authenticated and must stay on its origin.
if (request.headers.has("x-operator-gateway-host")) return relative(`${pathname}${query}`);
if (!secret || !username || !password) return relative(`${pathname}${query}`);

// request.nextUrl.hostname is the bind address of the server, not the address the browser used.
const host = request.headers.get("host");
const hostname = host ? new URL(`http://${host}`).hostname : request.nextUrl.hostname;
```

Тесты: запрос с `Host: 192.168.1.5:3000` должен уходить на `192.168.1.5:8080`; запрос со штампом шлюза должен получать относительный `Location` без токена.

## Warnings

### WR-03: Инструкция называет действующим уже исправленный дефект шлюза

**File:** `docs/journal-operator.md:126`

**Issue:** Строка «Шлюз перестал отвечать» по-прежнему утверждает, что некорректная процент-последовательность в cookie завершает процесс шлюза и что дефект «исправляется отдельно». `parseCookies` оборачивает `decodeURIComponent` в `try`/`catch` (`infra/operator-gateway/server.mjs:164-168`). Оператор пойдёт по ложному следу и не станет искать настоящую причину. Файл в этом объёме менялся, а строка осталась.

**Fix:**

```markdown
| Шлюз перестал отвечать | Работает ли процесс (контейнер) шлюза и что в его журнале; перезапустите стек |
```

### WR-04: Защита порта web от чужих сайтов обходится фреймом и подменой DNS

**File:** `apps/web/src/security/operator-proxy-authorization.ts:87-94`; `apps/web/next.config.ts:3-17`; `README.md:216`

**Issue:** `isCrossOriginBrowserRequest` сравнивает `Origin` с `Host` самого запроса. Открытый порт принят пользователем, но README обещает, что «запросы чужих сайтов из браузера отклоняются», а это неверно в двух случаях:

- Web не отдаёт `X-Frame-Options` и `frame-ancestors` (заголовки добавлены только в шлюзе). Чужая страница может встроить `http://localhost:3000/fixtures` или `/internal/reconciliation` и подставить клик: POST уйдёт из самого приложения с `Sec-Fetch-Site: same-origin` и расходует квоту провайдера или записывает решение.
- При подмене DNS (rebinding) `Origin` и `Host` оба равны домену атакующего, проверка проходит. Скрипт читает очередь сверки, отправляет решения и запускает синхронизацию без участия пользователя.

**Fix:** Запретить встраивание на всех ответах web и принимать мутации только с известным `Host`.

```ts
// next.config.ts
async headers() {
  return [{ source: "/:path*", headers: [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  ] }];
},
```

Для rebinding без штампа шлюза сверять имя хоста с списком разрешённых (`localhost`, `127.0.0.1`, IP-адреса и имена из переменной окружения). Если это не делается, убрать из README обещание об отклонении чужих запросов.

### WR-05: Подсказка освобождения слота обещает новую запись, которую сервер обычно отклонит

**File:** `apps/web/app/internal/journal/journal-labels.ts:157,169`; `apps/web/app/internal/journal/journal-trades.tsx:224`; `packages/domain/src/journal/admission.ts:166-180`

**Issue:** `releaseNote`: «Отмена освободит его для новой записи по этому матчу». Освобождаемая запись всегда имеет прошедшее сохранённое начало, а `journalKickoffReached` пропустит новую запись только если новое расписание увидено до этого прежнего времени. Иначе после отмены придёт `FIXTURE_STARTED`; нужен ещё статус «запланирован». `cancelText` в той же панели тоже говорит, что сделку «можно только записать заново до начала матча». Оператор принимает необратимое действие по неверному обещанию: если данные провайдера потом исправятся, отменённая сделка уже не рассчитается (`docs/journal-operator.md:212`). Инструкция (строка 203) описывает это верно; пункт открыт в `deferred-items.md`.

**Fix:** Изменить текст и ожидания тестов.

```ts
releaseNote: "Запись ещё занимает слот своего режима. Отмена освободит слот, но новая запись по этому матчу возможна, только если новое расписание было видно системе до прежнего времени начала.",
```

Для отмены `releasable`-записи показывать отдельный текст панели без обещания повторной записи. Лучший вариант: вычислять на сервере, пройдёт ли матч отбор, и показывать подсказку по этому признаку.

### WR-06: Обещание об аннулировании присуждённых и приостановленных матчей не выполняется, а синхронизация окна может падать целиком

**File:** `docs/journal-operator.md:209`; `packages/football-data/src/providers/football-data-org/normalize.ts:4-16`; `packages/football-data/src/providers/api-football/normalize.ts:13-23`

**Issue:** Инструкция утверждает: «Отменён» включает приостановленные, прерванные и технически присуждённые матчи. По коду:

- football-data.org: `AWARDED` не перечислен и вызывает `ProviderPayloadError`. Исключение возникает внутри `map`, поэтому ручная синхронизация, описанная в той же инструкции, отмечает всю лигу `failed` и не сохраняет ни одного матча окна. Запрос из лимита при этом потрачен. Сделки по перенесённым матчам этого окна остаются «в ожидании», сколько бы раз синхронизацию ни повторяли.
- API-Football: `INT` превращается в `PAUSED` (правило его не аннулирует), а `SUSP` вызывает ошибку.

Сами коды `AWARDED` и `SUSP` взяты из опубликованных перечней статусов провайдеров, в репозитории их примеров нет. Нормализаторы в этом объёме не менялись, но от них теперь зависит правило аннулирования и новый текст инструкции.

**Fix:** Добавить `AWARDED` в ветку `CANCELLED` (и решить, как отображать `EXTRA_TIME`, `PENALTY_SHOOTOUT`, `SUSP`), покрыть контрактными тестами и привести строку 209 в соответствие с фактическим отображением.

## Info

### IN-01: Пропущен пробел в тексте об ответственном использовании

**File:** `apps/web/app/methodology/page.tsx:169`
**Issue:** Выводится «…не являются советом.Финансовые доказательства используют…».
**Fix:** Добавить пробел после «советом.» или вынести второе предложение в отдельный `<p>`.

### IN-02: Текст отказа `RECEIPT_NOT_SETTLEABLE` может советовать действие, которое не поможет

**File:** `apps/web/app/internal/journal/journal-labels.ts:251`; `packages/domain/src/journal/admission.ts:183`
**Issue:** Один код объединяет позднюю отправку коэффициентов и позднее время отсечки прогноза. Во втором случае повторный ввод коэффициентов по тому же прогнозу ничего не изменит.
**Fix:** Дополнить текст: «если не помогает, нужен новый прогноз», либо разделить коды.

### IN-03: Тексты состояний серии неточны в части случаев

**File:** `apps/web/app/internal/journal/journal-labels.ts:81,83`; `packages/domain/src/journal/statistics.ts:271-272`
**Issue:** Серия только из аннулированных сделок показывает «ни одна ещё не получила итог»; после появления аннулирования по расписанию это достижимо чаще. Серия только из заменённых записей показывает «В этой серии записей нет», хотя её строки видны в истории.
**Fix:** «Нет ни одной рассчитанной сделки», «Нет действующих записей».

### IN-04: `PaperTrade` не защищена от `TRUNCATE`

**File:** `packages/database/prisma/migrations/20261128_phase16_paper_trades/migration.sql:116-117`
**Issue:** Построчный триггер не срабатывает на `TRUNCATE`.
**Fix:** Новой миграцией добавить `BEFORE TRUNCATE ... FOR EACH STATEMENT`.

### IN-05: Учебное восстановление не сверяет новую незаменимую таблицу

**File:** `workers/data-sync/src/jobs/backup-drill.ts:45`; `docs/journal-operator.md:221`
**Issue:** `PaperTrade` не входит в `DRILL_CANONICAL_TABLES`. Ограничение задокументировано.
**Fix:** Отдельной задачей добавить таблицу и обновить тесты.

### IN-06: Проверка источника не сравнивает схему

**File:** `apps/web/src/security/operator-proxy-authorization.ts:72-79`
**Issue:** Схема для разбора `Host` берётся из самого `Origin`. Теперь эта функция используется и в `isCrossOriginBrowserRequest`.
**Fix:** При появлении TLS штамповать в шлюзе внешний origin целиком и сравнивать его с `Origin`.

### IN-07: Бюджет транзакции записи больше тайм-аута прокси

**File:** `apps/api/src/modules/journal/journal.repository.ts:42-43`; `apps/web/app/internal-api/journal/[[...path]]/route.ts:7`
**Issue:** 5 с ожидания плюс 8 с выполнения превышают 9 с прокси: клиент может получить `JOURNAL_UNAVAILABLE`, а строка сохранится позже.
**Fix:** Уложить `maxWait + timeout` в бюджет прокси.

### IN-08: Мёртвый код, дублирование и неточный комментарий

**File:** `packages/domain/src/journal/contract.ts:29,234`; `packages/domain/src/journal/policy.ts:13`; `apps/web/app/internal/journal/journal-entry-form.tsx:41,139`; `apps/web/app/internal/journal/journal-trades.tsx:101`
**Issue:** `JournalTradesSnapshot` и `defaultKellyFraction` не используются, web задаёт `QUARTER` вручную; компонент `Choice` повторён; комментарий о порядке проверки кодов неверен для `SLOT_OCCUPIED`.
**Fix:** Удалить неиспользуемое, вынести общий `Choice`, поправить комментарий.

### IN-09: Журнал отдаёт беттинговую аналитику без регионального и возрастного гейта

**File:** `apps/api/src/modules/journal/journal.controller.ts:14`
**Issue:** Чтение защищено только `OperatorGuard`. Это вопрос решения, а не доказанный дефект.
**Fix:** Зафиксировать исключение для операторского контура в CONTEXT или добавить `EligibilityGuard`.

### IN-10: Порядок действий при переносе в инструкции неполон

**File:** `docs/journal-operator.md:144`; `apps/api/src/modules/journal/journal.repository.ts:101,318,384`
**Issue:** «Новая строка сохранит новое время» верно только если синхронизация уже записала новое время в матч. Если отменить или сменить режим до синхронизации, строка сохранит прежнее время.
**Fix:** Первым шагом поставить синхронизацию с окном, включающим новую дату, и проверку нового времени в журнале.

### IN-11: Тексты интерфейса не отражают прежнее время начала

**File:** `apps/web/app/internal/journal/journal-labels.ts:42,71,169`; `packages/domain/src/methodology/model-card.ts:241`
**Issue:** Подсказка формы, пометка append-only, текст отмены и методология говорят «до начала матча», хотя матч с будущим временем начала может быть уже закрыт из-за прежнего.
**Fix:** Дополнить: «прежнее время начала тоже учитывается», обновить ожидания тестов.

### IN-12: Неточный комментарий об отмене и дублированный SQL истории расписания

**File:** `apps/api/src/modules/journal/journal.repository.ts:98-101,170-183,250-264`
**Issue:** Комментарий `cancelTerms` говорит о времени «of the trade it closes», а `target.kickoffAt` это текущее время матча. Для отмены освобождаемой записи разница существенна: сохраняется именно новое время. CTE `sightings` повторён в двух запросах.
**Fix:** «It stores the current kickoff of the fixture»; вынести общий фрагмент CTE.

### IN-13: Проверка решений сверки не учитывает уже заменённые решения и закрытые случаи

**File:** `apps/api/src/modules/reconciliation/reconciliation.service.ts:117-121`
**Issue:** Проверяется только принадлежность `supersedesDecisionId` случаю. Замена уже заменённого решения (кнопка «Исправить решение» есть у каждого) нарушает уникальность `supersedesDecisionId` и даёт необработанную ошибку 500. `approve` и `manual-link` без `supersedesDecisionId` по-прежнему принимаются для уже разрешённого случая и создают вторую действующую запись. Оба поведения существовали до изменения.
**Fix:**

```ts
if (command.supersedesDecisionId !== undefined && current.decisions.some((d) => d.supersedesDecisionId === command.supersedesDecisionId)) throw new ConflictException("Review case changed");
if (current.status === "RESOLVED" && command.supersedesDecisionId === undefined) throw new ConflictException("Review case changed");
```

### IN-14: Список «остановленных» статусов в web расходится с доменным

**File:** `apps/web/app/internal/journal/journal-labels.ts:200`; `packages/domain/src/journal/admission.ts:87`; `apps/web/app/internal/journal/journal-view.test.ts:1049`
**Issue:** Web обещает аннулирование и для `SUSPENDED`, а `JOURNAL_VOIDING_FIXTURE_STATUSES` содержит только `POSTPONED` и `CANCELLED`. Канонические статусы провайдеров `SUSPENDED` не включают, но если такое значение окажется в базе, обещание не выполнится. Тест закрепляет расхождение.
**Fix:** Использовать доменную константу вместо отдельного списка и убрать `SUSPENDED` из теста.

---

_Проверено: 2026-11-29T18:59:04Z_
_Рецензент: Claude (gsd-code-reviewer)_
_Глубина: standard_
