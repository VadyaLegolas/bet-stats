---
phase: 16-paper-trading-journal
reviewed: 2026-11-29T21:38:16Z
depth: standard
files_reviewed: 12
files_reviewed_list:
  - apps/web/app/internal/journal/journal-labels.ts
  - apps/web/app/internal/journal/journal-view.test.ts
  - apps/web/app/internal/operations/gateway/route.ts
  - apps/web/next.config.ts
  - docs/journal-operator.md
  - infra/operator-gateway/server.mjs
  - packages/football-data/src/providers/api-football/normalize.ts
  - packages/football-data/src/providers/football-data-org/normalize.ts
  - tests/e2e/journal-gateway.spec.ts
  - tests/integration/operator-gateway.test.ts
  - tests/unit/primary-navigation.test.ts
  - tests/unit/provider-fixture-status.test.ts
findings:
  critical: 0
  warning: 4
  info: 16
  total: 20
  necessity: 0
status: issues_found
---

# Фаза 16: отчёт о проверке кода (инкрементальная, после исправлений)

**Проверено:** 2026-11-29T21:38:16Z
**Глубина:** standard
**Файлов в объёме:** 12 (изменения от `7c4e1d1` до `HEAD`, без `.planning`)
**Статус:** issues_found

## Summary

Проверены исправления CR-01 (адрес перехода на шлюз и штамп домашнего адреса), WR-05 (подсказка освобождения слота) и WR-06 (статусы провайдеров), настройка `allowedDevOrigins` и новые тесты. CR-01 и WR-06 в описанной части исправлены, критических замечаний не осталось. WR-05 исправлен частично: текст панели отмены не менялся.

Новое предупреждение WR-07 появилось вместе с исправлением CR-01: маршрут перехода теперь отправляет `operator_token` на то имя хоста, которое пришло в заголовке `Host`. Ещё два новых замечания уровня Info: неточная строка инструкции о входе (IN-15) и неотображаемые статусы дополнительного времени (IN-16).

**Принятые решения пользователя (в счётчики не входят):** порт web 3000 доступен из сети без пароля; `/internal/operations/gateway` выдаёт `operator_token` без проверки вызывающего. WR-07 к этим решениям не отнесён: он о том, **куда** уходит токен, и затрагивает сайты вне доверенной сети.

### Статус прежних замечаний

| ID | Статус | Проверка по коду |
|----|--------|------------------|
| CR-01 | **исправлено** | `route.ts:21-34` берёт имя хоста из `Host`; при штампе `x-operator-gateway-host`, без учётных данных или при непригодном `Host` отвечает относительным `Location` без токена. Шлюз ставит штамп на защищённые пути (`server.mjs:239`), `/internal/operations` к ним относится (`security.mjs:6`), middleware в `apps/web` нет. В контейнерном окружении web не получает `OPERATOR_BASIC_*` (`docker-compose.operator.yml:40-47`) и уходит в относительную ветку. Тесты `primary-navigation.test.ts:52-78` передают `Host` и штамп. Остаток в инструкции вынесен в IN-15, побочное следствие в WR-07 |
| WR-03 | остаётся | `docs/journal-operator.md:126` не менялась |
| WR-04 | остаётся | `next.config.ts` не добавляет заголовки против фрейма, `operator-proxy-authorization.ts:87-94` не менялся, `README.md:216` по-прежнему обещает отклонение чужих запросов |
| WR-05 | остаётся (сужено) | `releaseNote` (`journal-labels.ts:157`) теперь называет условие и согласуется с `admission.ts:166-170`. `cancelText` (`journal-labels.ts:169`) не менялся |
| WR-06 | **исправлено** | `AWARDED` читается как `CANCELLED` (`football-data-org/normalize.ts:13-15`), `SUSP` и `INT` тоже (`api-football/normalize.ts:20-21`); есть `provider-fixture-status.test.ts`. Ручная синхронизация использует football-data.org и на `AWARDED` больше не падает. Для API-Football изменение действует только на нормализацию (см. «Ограничения проверки»). Статусы дополнительного времени вынесены в IN-16 |
| IN-01..IN-14 | остаются | Соответствующие места проверены по текущему коду, поведение не менялось |

Закрытые ранее WR-01 и WR-02 остаются закрытыми: `admission.ts` не менялся, шлюз по-прежнему ставит защиту от фрейма (`server.mjs:208,254`).

Новые замечания: WR-07, IN-15, IN-16.

### Ограничения проверки

- Тесты, сборка, Docker, база и серверы не запускались. Все выводы получены чтением кода. WR-07 прогоном не проверялся, защиты браузера от обращений к локальной сети не оценивались.
- Добавленных `.only`, `.skip`, `.todo`, `.fixme` в диффе поиск не нашёл.
- Вне объёма и в счётчики не входит: в текущей связке воркера матчи API-Football проходят через `resolveProviderFixture` (`workers/data-sync/src/jobs/fixtures.ts:215,256-260`), который пишет ссылку и provenance, но не `Fixture.status`. Поэтому статусы `SUSP` и `INT` этого провайдера в статус матча сейчас не попадают.
- Отложенный пункт о процент-кодированных путях (`isProtectedPath` не декодирует путь) не перепроверялся.

## Narrative Findings (AI reviewer)

## Warnings

### WR-03: Инструкция называет действующим уже исправленный дефект шлюза

**File:** `docs/journal-operator.md:126`

**Issue:** Строка «Шлюз перестал отвечать» по-прежнему утверждает, что некорректная процент-последовательность в cookie завершает процесс шлюза и что дефект «исправляется отдельно». `parseCookies` оборачивает `decodeURIComponent` в `try`/`catch` (`infra/operator-gateway/server.mjs:176-180`). Оператор пойдёт по ложному следу и не станет искать настоящую причину.

**Fix:**

```markdown
| Шлюз перестал отвечать | Работает ли процесс (контейнер) шлюза и что в его журнале; перезапустите стек |
```

### WR-04: Защита порта web от чужих сайтов обходится фреймом и подменой DNS

**File:** `apps/web/src/security/operator-proxy-authorization.ts:87-94`; `apps/web/next.config.ts:10-23`; `README.md:216`

**Issue:** `isCrossOriginBrowserRequest` сравнивает `Origin` с `Host` самого запроса. Открытый порт принят пользователем, но README обещает, что «запросы чужих сайтов из браузера отклоняются», а это неверно в двух случаях:

- Web не отдаёт `X-Frame-Options` и `frame-ancestors` (заголовки есть только в шлюзе). Чужая страница может встроить `http://localhost:3000/fixtures` или `/internal/reconciliation` и подставить клик: POST уйдёт из самого приложения с `Sec-Fetch-Site: same-origin` и расходует квоту провайдера или записывает решение.
- При подмене DNS (rebinding) `Origin` и `Host` оба равны домену атакующего, проверка проходит. Скрипт читает очередь сверки, отправляет решения и запускает синхронизацию без участия пользователя.

Новый `allowedDevOrigins` ни одного из этих случаев не касается.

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

Для rebinding без штампа шлюза сверять имя хоста с списком разрешённых (`localhost`, IP-адреса, имя машины и имена из переменной окружения), общим с WR-07. Если это не делается, убрать из README обещание об отклонении чужих запросов.

### WR-05: Подсказка освобождения слота обещает новую запись, которую сервер обычно отклонит

**File:** `apps/web/app/internal/journal/journal-labels.ts:169`; `apps/web/app/internal/journal/journal-trades.tsx:144`; `packages/domain/src/journal/admission.ts:166-170,179-180`

**Issue:** Сама подсказка (`releaseNote`) исправлена. Но кнопка «Отменить сделку» под такой записью открывает панель с прежним `cancelText`: «Отменить отмену нельзя: сделку можно только записать заново до начала матча». У освобождаемой записи текущее начало всегда впереди, поэтому перед необратимым подтверждением оператор читает, что повторная запись возможна до этого начала. По `journalKickoffReached` она пройдёт, только если новое расписание было видно системе до прежнего времени, и только при статусе «запланирован». Панель и подсказка противоречат друг другу на одном экране.

**Fix:** Для отмены освобождаемой записи показывать отдельный текст без обещания повторной записи.

```ts
cancelReleasableText: "Отмена добавит новую запись и освободит слот. Прежняя запись останется в истории и не войдёт в статистику. Отменить отмену нельзя; новая запись по этому матчу может быть отклонена.",
```

```tsx
<p>{cancel ? (row.releasable ? JOURNAL_TRADES_COPY.cancelReleasableText : JOURNAL_TRADES_COPY.cancelText) : JOURNAL_TRADES_COPY.modeText}</p>
```

### WR-07: Переход на шлюз отправляет `operator_token` на любое имя из заголовка `Host`

**File:** `apps/web/app/internal/operations/gateway/route.ts:4-12,21,34`

**Issue:** `browserHostname` принимает любое разбираемое имя, и маршрут отвечает `307` на `http://<это имя>:8080/...?operator_token=...`. До исправления CR-01 адрес строился из `request.nextUrl.hostname` (адрес прослушивания или `localhost`), то есть имя, управляемое посторонним, туда не попадало. Теперь при подмене DNS страница внешнего сайта, имя которого указывает на машину оператора, открывает `http://evil.example:3000/internal/operations/gateway`, и бессрочный токен уходит на `evil.example:8080`. Куда указывает это имя на момент перехода, решает владелец домена: токен достаётся либо его серверу, либо локальный шлюз выдаёт cookie `operator_session` под чужим именем, и проверка источника (`Origin` равен `Host`) такие запросы пропускает.

Затронут локальный запуск, где web получает учётные данные; контейнерное окружение токен не выдаёт. Принятое решение «не проверять вызывающего» касается тех, кто достаёт до порта 3000 по доверенной сети; здесь доступ получает внешний сайт через браузер оператора. Тест `primary-navigation.test.ts` случай чужого имени не проверяет.

**Fix:** Выдавать токен только для адресов, которые посторонний не может перенаправить на эту машину: IP-литералы, `localhost`, имя машины и явно перечисленные имена. IP-адреса сети и VPN продолжат работать.

```ts
import { isIP } from "node:net";
import { hostname as machineName } from "node:os";

/** A name an outside site can point at this machine must never receive the token. */
function isOwnAddress(hostname: string): boolean {
  const bare = hostname.replace(/^\[|\]$/g, "");
  return isIP(bare) !== 0 || bare === "localhost" || bare === machineName().toLowerCase();
}

if (request.headers.has("x-operator-gateway-host") || !secret || !username || !password || !hostname || !isOwnAddress(hostname)) {
  return new NextResponse(null, { status: 307, headers: { location: pathname } });
}
```

Добавить тест: `Host: evil.example:3000` получает относительный `Location` без токена.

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
**Issue:** Схема для разбора `Host` берётся из самого `Origin`. Эта функция используется и в `isCrossOriginBrowserRequest`.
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
**Issue:** Проверяется только принадлежность `supersedesDecisionId` случаю. Замена уже заменённого решения (кнопка «Исправить решение» есть у каждого) нарушает уникальность `supersedesDecisionId` и даёт необработанную ошибку 500. `approve` и `manual-link` без `supersedesDecisionId` по-прежнему принимаются для уже разрешённого случая и создают вторую действующую запись. Оба поведения существовали до фазы.
**Fix:**

```ts
if (command.supersedesDecisionId !== undefined && current.decisions.some((d) => d.supersedesDecisionId === command.supersedesDecisionId)) throw new ConflictException("Review case changed");
if (current.status === "RESOLVED" && command.supersedesDecisionId === undefined) throw new ConflictException("Review case changed");
```

### IN-14: Список «остановленных» статусов в web расходится с доменным

**File:** `apps/web/app/internal/journal/journal-labels.ts:200`; `packages/domain/src/journal/admission.ts:87`; `apps/web/app/internal/journal/journal-view.test.ts:1049`
**Issue:** Web обещает аннулирование и для `SUSPENDED`, а `JOURNAL_VOIDING_FIXTURE_STATUSES` содержит только `POSTPONED` и `CANCELLED`. Нормализаторы провайдеров `SUSPENDED` не записывают, но если такое значение окажется в базе, обещание не выполнится. Тест закрепляет расхождение.
**Fix:** Использовать доменную константу вместо отдельного списка и убрать `SUSPENDED` из теста.

### IN-15: Инструкция обещает вход без пароля там, где токен не выдаётся

**File:** `docs/journal-operator.md:15`; `apps/web/app/internal/operations/gateway/route.ts:25-27`; `infra/docker-compose.operator.yml:40-47`
**Issue:** «Приложение на порту 3000 берёт имя и пароль оператора из окружения (`.env`) и выдаёт бессрочный токен, поэтому вводить их не нужно» верно только для локального запуска при переходе с порта 3000. В контейнерном окружении web этих переменных не получает, а для браузера, пришедшего через шлюз, токен не выдаётся ни в одном окружении: имя и пароль спрашивает шлюз.
**Fix:** Дописать: «Так происходит только в локальном запуске при переходе с порта 3000. Через шлюз и в контейнерном окружении имя и пароль спрашивает шлюз».

### IN-16: Статусы дополнительного времени и серии пенальти по-прежнему роняют синхронизацию лиги

**File:** `packages/football-data/src/providers/football-data-org/normalize.ts:4-17`; `apps/api/src/modules/fixtures/fixtures-sync.service.ts:191-206`
**Issue:** `EXTRA_TIME` и `PENALTY_SHOOTOUT` не перечислены. Ручная синхронизация запрашивает все статусы, а настроенные соревнования включают `CL` с плей-офф: такой матч в окне вызовет `ProviderPayloadError`, и часть окна не сохранится, хотя запрос из лимита потрачен. Повторный запуск после окончания матча проходит. Названия кодов взяты из опубликованного перечня провайдера, в репозитории их примеров нет.
**Fix:**

```ts
case "IN_PLAY":
case "EXTRA_TIME":
case "PENALTY_SHOOTOUT": return "IN_PLAY";
```

Добавить случаи в `tests/unit/provider-fixture-status.test.ts`.

---

_Проверено: 2026-11-29T21:38:16Z_
_Рецензент: Claude (gsd-code-reviewer)_
_Глубина: standard_
