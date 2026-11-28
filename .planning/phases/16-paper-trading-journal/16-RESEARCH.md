# Phase 16: Paper-Trading Journal - Research

**Researched:** 2026-11-28
**Domain:** операторский журнал симулированных сделок поверх неизменяемых квитанций (NestJS, PostgreSQL/Prisma, Next.js, HMAC-шлюз, дробный Келли)
**Confidence:** HIGH по кодовой базе, MEDIUM по поведению браузеров (CSRF)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

Пользователь велел решать всё самому («реши все сам», 2026-11-28): все решения приняты по рекомендации.

#### Ввод сделки
- **D-01:** Ввод через форму в браузере на `/internal/journal`. POST идёт **без тела**: параметры (`valueReceiptId`, режим ставки, доля Келли, при исправлении `supersedesPaperTradeId` и код причины) передаются в query, которую уже покрывает HMAC-подпись (`queryDigest`). Схему подписи не менять. Значения только идентификаторы и перечисления, без свободного текста. — **Reversibility:** reversible — форма маршрута внутреннего API.
- **D-02:** В `infra/operator-gateway/security.mjs` в `protectedPrefixes` добавляются `/internal/journal` и `/internal-api/journal`. Новый web-прокси повторяет образец `internal-api/operations` (fail-closed, 404); проверку подписи обобщить, а не копировать. API: модуль `apps/api/src/modules/journal` под `OperatorGuard`.
- **D-03:** Мутации защищаются от CSRF: браузер кэширует Basic-auth и может отправить его с чужого сайта, а подпись ставит сам шлюз. Мутирующий запрос принимается только при same-origin (`Origin` / `Sec-Fetch-Site`). Планировщик обязан внести это в threat model и покрыть тестом.
- **D-04:** CLI в этой фазе не требуется.

#### Что можно записать
- **D-05:** Только квитанция с исходом `VALUE_CANDIDATE`, не перекрытая более новой, со снимком прогноза `ISSUED`, production, вида `PRE_MATCH` или `LINEUP_CONFIRMED`; матч ещё не начался (по времени сервера) и не рассчитан. Причина ограничения по виду: расчёт берёт только эти виды (`results-sync.service.ts`, `workers/data-sync/src/jobs/results.ts`), сделка по `INITIAL` навсегда осталась бы «в ожидании». Каждый отказ типизирован и имеет русский текст.
- **D-06:** Коэффициент и вероятность берутся только из квитанции и её снимка коэффициентов. Оператор их не вводит и не меняет.
- **D-07:** Не больше одной активной сделки на (матч, рынок, выбор, режим ставки). Один и тот же выбор можно записать один раз как flat и один раз как Келли, для сравнения. Повтор того же запроса идемпотентен (детерминированный id), конфликт возвращает 409. Гонка параллельных запросов закрывается ограничением в БД.
- **D-08:** Страница сама показывает список квитанций, доступных для записи (тот же отбор D-05), и принимает `?receipt=<id>` для предвыбора. Из публичных страниц (сканер, страница матча, навигация) ссылки на журнал **не добавляются**; строки журнала ссылаются наружу на `/fixtures/{id}` и квитанцию. Вход в журнал: прямой адрес и ссылка из центра операций.

#### Банкролл и ставки
- **D-09:** Версионированный конфиг `journal-policy-v1`: стартовый виртуальный банкролл 100 условных юнитов, flat-ставка 1 юнит, доли Келли ¼ (по умолчанию) и ⅛. Другие значения отклоняются. Валюты нет. — **Reversibility:** costly — значения записаны в каждой сделке; новые значения требуют `journal-policy-v2`.
- **D-10:** Flat и Келли это **две независимые серии**, у каждой свой банкролл 100, свои кривые, просадка, ROI и yield. Общего итога по двум сериям нет.
- **D-11:** Ставка Келли = доля × f* × реализованный банкролл серии на момент записи (старт плюс прибыль уже рассчитанных активных сделок). Открытые позиции не вычитаются, их сумма показывается отдельно. f*, банкролл-основа, доля и ставка сохраняются в квитанции сделки и позже не пересчитываются. Расчёт на `decimal.js`, ставка округляется вниз до 4 знаков; f* ≤ 0, нулевая после округления ставка или банкролл ≤ 0 дают отказ.
- **D-12:** f* для 1X2, тотала, обе забьют и точного счёта: `(p·o − 1)/(o − 1)`. Для АГ f* максимизирует ожидаемый логарифм по пятиисходной разбивке из квитанции (`WIN, HALF_WIN, PUSH, HALF_LOSS, LOSS`); это детерминированная чистая функция (бисекция по производной), которая на целых и половинных линиях совпадает с закрытой формулой. Версия `kelly-v1`. Келли подписывается как описание модели, не совет.

#### Расчёт и статистика
- **D-13:** Результат сделки выводится **при чтении** из последней неперекрытой `ValueSettlement` по `valueReceiptId`: прибыль = ставка × сохранённая `profitUnits` (она на 1 юнит). Свой расчёт исхода в журнале не пишется. Нет расчёта: «в ожидании» (включая перенос). `SettlementReceipt` с `NON_SCORED` (отмена, void): «аннулирована». Исправление результата матча меняет статистику через новую строку расчёта, сама сделка не меняется.
- **D-14:** «В ожидании», «аннулированные» и отменённые оператором сделки исключены из кривых и ставочных знаменателей; их счётчики видны всегда. Push (`PUSH`) входит в знаменатель со своей ставкой и нулевой прибылью, как в `flat-one-unit-v2`; число push и половинных исходов показывается рядом со знаменателем.
- **D-15:** Yield = прибыль / сумма рассчитанных ставок (то же определение, что в ведомости результатов). ROI в журнале = прибыль / стартовый банкролл, с подписью «на стартовый банкролл» и формулой на странице. Внутри серии yield и ROI считаются **раздельно по политикам расчёта** (`flat-one-unit-v1` и `v2`), без общего показателя по ним (продолжение Phase 14 D-16).
- **D-16:** Кривая банкролла и просадка включают все рассчитанные сделки серии (это один виртуальный журнал в общих юнитах), с видимой подписью о включённых политиках. «Кривая в юнитах»: накопленная `profitUnits` на ставку 1, без учёта размера ставки. Порядок точек: время начала матча, затем время записи, затем id. Показываются максимальная и текущая просадка (в юнитах и в процентах от пика).
- **D-17:** Ворота выборки: yield и ROI показываются при 30 и более рассчитанных сделках в разрезе (константа в `journal-policy-v1`); ниже ворот видны суммы и текст «Недостаточно данных: N из 30». Кривые и просадка показываются всегда как факты, с тем же предупреждением о малой выборке.
- **D-18:** CLV в журнале **не читается и не считается**: Phase 13 D-05 и `tests/unit/clv-evaluation-only.test.ts` запрещают модулям с `journal` в пути достигать CLV-кода и наблюдений закрытия. Строка сделки может ссылаться на ведомость результатов, где CLV уже показан. Это расходится с пометкой в ROADMAP («journal shows CLV per trade»); критерии успеха и JRN-01..04 CLV не требуют. Гард не ослаблять.
- **D-19:** Кривые дублируются таблицей или текстовыми значениями (доступность, не только цвет). Пустой журнал, «ничего не рассчитано» и «данные недоступны» это три разных явных состояния.

#### Исправления
- **D-20:** `PaperTrade` только на добавление: триггер БД запрещает UPDATE и DELETE (тест на реальном PostgreSQL в CI), FK `Restrict` на `ValueReceipt`, `supersedesPaperTradeId` уникален. — **Reversibility:** one-way — опубликованную миграцию нельзя редактировать, только добавить следующую.
- **D-21:** Исправление это новая строка: отмена сделки или смена режима/доли Келли (ставка пересчитывается на момент исправления). Код причины из закрытого набора: ошибка ввода, не та квитанция, передумал. Разрешено только до начала матча и до расчёта; после начала матча сделка неизменна, чтобы результат нельзя было подчистить задним числом.
- **D-22:** История показывает всю цепочку: заменённые и отменённые строки видны с пометкой и причиной, в статистику входит только активный конец цепочки.

#### Изоляция и тексты
- **D-23:** Данные журнала не попадают в публичные DTO и read-модели, сканер, ведомость и контур приватности. Тест по графу импортов: только модуль `journal` и его репозиторий обращаются к `PaperTrade`.
- **D-24:** Постоянная пометка «Симуляция: реальные ставки не делаются и деньги не участвуют», плюс общий дисклеймер и 18+. Все тексты на русском; сырые коды не показываются. Набор `tests/unit/responsible-copy.test.ts` расширяется на журнал: запрещены пополнение, вывод, снятие, депозит, кошелёк, баланс счёта, а также уже действующие основы (гарантии, срочность, советы, «лучшие»). Слово «прибыль» в словаре сканера запрещено: для журнала использовать «результат в юнитах», не ослабляя проверку сканера.
- **D-25:** `/methodology` получает раздел о журнале: что симуляция, `journal-policy-v1`, Келли `kelly-v1`, определения yield, ROI, просадки, что исключено и ворота выборки.

### Claude's Discretion
Имена маршрутов и DTO, структура таблицы `PaperTrade` сверх указанного, форма детерминированного id, коды отказов, графики (Recharts или простой SVG), вёрстка (с учётом урока 14-09 про 320 px), точные русские формулировки.

### Deferred Ideas (OUT OF SCOPE)
- CLV по сделкам в журнале: нужно отдельное решение о границе CLV (Phase 13 D-05).
- Настраиваемый стартовый банкролл, пополнения-корректировки и сброс банкролла.
- Разрезы по рынкам и лигам, win rate, средний коэффициент, серия неудач.
- Ссылки «записать в журнал» из сканера и страницы матча.
- CLI для записи сделок, экспорт.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Описание (REQUIREMENTS.md) | Что в исследовании это поддерживает |
|----|----------------------------|-------------------------------------|
| JRN-01 | Операторская запись симулированной сделки по неизменяемой квитанции, flat и дробный Келли с потолком ¼ | Паттерны 1 (отбор), 2 (схема и цепочки), 3 (Келли), 5 (прокси и same-origin) |
| JRN-02 | Кривые банкролла и юнитов, просадка, ROI, yield, push-aware знаменатели, ворота выборки, исключение pending и void | Паттерн 4 (разрешение статуса от головной `SettlementReceipt`), статистика, ловушки 1, 2, 5 |
| JRN-03 | Только добавление с supersession, маркировка симуляции, русский словарь без пополнений и выводов | Паттерн 2 (триггер), ловушки 8, 11 |
| JRN-04 | Данные журнала не попадают в публичные read-модели и контур приватности | Паттерн 6 (гард изоляции), ловушки 7, 10 |
</phase_requirements>

## Summary

Фаза целиком строится на уже имеющемся: `ValueReceipt` и `ValueSettlement` как источники, `OperatorGuard` и HMAC-шлюз как контур доступа, триггеры PostgreSQL как гарантия неизменяемости, `decimal.js` из домена для денег. Новых пакетов не нужно: Recharts не установлен в `apps/web`, поэтому графики делаются простым SVG с таблицей-дублем (это разрешено в «Claude's Discretion»).

Проверка утверждений CONTEXT.md против кода нашла три места, где буквальное следование даст дефект. Первое: D-13 в буквальном виде неверен. После исправления результата с `FINISHED` на `VOID` старая `ValueSettlement` остаётся «последней неперекрытой» и показывает выигрыш; статус надо определять от головной `SettlementReceipt` (проверено прогоном на реальном PostgreSQL). Второе: «не перекрытая более новой» (D-05) нельзя проверять только по `supersedesValueReceiptId`, потому что боевой код это поле не пишет; нужно определение сканера «последняя квитанция на (матч, рынок, выбор)». Третье: частичный уникальный индекс «одна активная сделка» в append-only таблице невозможен, поэтому ограничение D-07 строится цепочкой по слоту (номер ревизии слота, уникальный индекс, триггер с advisory lock).

Отдельно: боевой приём результатов пишет только `FINISHED`, поэтому состояние «аннулирована» сейчас достижимо лишь на тестовых данных, а отменённый или перенесённый матч оставит сделку «в ожидании» бессрочно. Это не противоречит решениям, но это надо честно показать в интерфейсе и согласовать с пользователем. Переход `POSTPONED` -> `FINISHED` в расчётном конвейере падает (существующий дефект вне объёма фазы).

**Primary recommendation:** чистый домен `packages/domain/src/journal` (политика, отбор, Келли, статистика) плюс один модуль API с единственным доступом к `PaperTrade`; статус сделки выводить от головной `SettlementReceipt`; same-origin проверять в web-прокси по штампу хоста от шлюза.

## Проверка утверждений CONTEXT.md

| Утверждение | Вердикт | Доказательство |
|-------------|---------|----------------|
| D-01: query покрыт подписью и для POST | Подтверждено | `infra/operator-gateway/security.mjs:43-45`: ``const queryDigest = createHash("sha256").update(new URLSearchParams(pairs).toString(), "utf8").digest("base64url");`` и ``const payload = `${subject}\n${timestamp}\n${method.toUpperCase()}\n${pathname}\n${queryDigest}`;``. Та же каноническая строка в `apps/web/app/internal-api/operations/[[...path]]/route.ts:35`. Тело не подписано; сам шлюз тело передаёт (`server.mjs:252` `incoming.pipe(upstreamRequest);`), отбрасывает его web-прокси (`route.ts:52`). [VERIFIED: прочитанные файлы] |
| D-02: префиксы | Подтверждено, добавить две строки | `security.mjs:3-8`: `"/internal/pipeline/replay", "/internal-api/pipeline/replay", "/internal/operations", "/internal-api/operations"`. Проверок подписи уже две копии: `route.ts:25-39` и `apps/web/src/security/operator-proxy-authorization.ts:32-50`; обобщать в последнем файле. [VERIFIED] |
| D-03: same-origin | Выполнимо, но не «наивно» | Шлюз выбрасывает `host` (`server.mjs:213` `forwardHeaders(incoming.headers, ["host", "authorization"])`), web видит хост `web:3000`, поэтому сравнивать `Origin` с хостом запроса в web нельзя. Кроме Basic есть второй «окружающий» реквизит: cookie `operator_session` (`server.mjs:200` `Path=/; HttpOnly; SameSite=Lax`), его тоже закрывает проверка origin. [VERIFIED] |
| D-05: расчёт берёт только `PRE_MATCH` и `LINEUP_CONFIRMED` | Подтверждено | `apps/api/src/modules/fixtures/results-sync.service.ts:183` и `workers/data-sync/src/jobs/results.ts:147`: `state='ISSUED' AND kind IN ('PRE_MATCH','LINEUP_CONFIRMED')`; `packages/domain/src/evaluation/settlement.ts:26`: `eligibleForecastKinds: ["LINEUP_CONFIRMED", "PRE_MATCH"],`; то же требует триггер `guard_settlement_receipt`. Рассчитывается **каждый** такой снимок, а не один на матч. [VERIFIED] |
| D-05: «не перекрытая более новой» | Уточнить определение | `value.service.ts:137-141` при вставке не задаёт `supersedesValueReceiptId`; поиск по `apps`, `workers`, `packages` нашёл только чтения (`scanner.service.ts:68`, комментарий в `backup-drill.ts:66`). Использовать `DISTINCT ON (fixtureId, market, selection) ... ORDER BY createdAt DESC, id DESC` по всем исходам (`scanner.service.ts:58-70`) **плюс** проверку указателя supersession. [VERIFIED] |
| D-12: разбивка АГ в квитанции | Подтверждено, путь вложенный | Колонка `ValueReceipt.receipt` хранит весь DTO (`value.service.ts:140` `receipt: value as never`), поэтому путь `receipt -> receipt -> extended -> breakdown` (ср. `scanner.service.ts:109` `vr.receipt #>> '{receipt,extended,edgeDefinition}'`). Блок: `extended-decision.ts:139-153`, `kind: "ASIAN_HANDICAP"`, ключи `WIN`, `HALF_WIN`, `PUSH`, `HALF_LOSS`, `LOSS`, значения строками. [VERIFIED] |
| D-13: «последняя неперекрытая `ValueSettlement`» | **Неверно в крайнем случае** | См. прогон ниже. [VERIFIED] |
| D-13: «`NON_SCORED`: аннулирована» | Верно по контракту, в боевых данных не возникает | `results-persistence.ts:69`: `VALUES (..., $6, $7, 'FINISHED', $8, $9)`; это единственный найденный писатель `ResultVersion`. Оба провайдера отдают в результаты только `FINISHED` (`api-football/client.ts:52`, `football-data-org/client.ts:64`). [VERIFIED] |
| D-18: CLV-гард | Подтверждено, строже, чем кажется | `tests/unit/clv-evaluation-only.test.ts:164`: маска `/scanner\|journal/i` по путям в `src`, `app`, `lib`, `components`; `:156-157` регулярка `/closingOddsObservation/i` по тексту корневого файла (сработает и на колонку `closingOddsObservationId`, и на комментарий); `:160` запрещены базовые имена `"clv.ts", "no-vig-clv.ts", "closing-odds.ts", "closing-odds-repository.ts", "no-vig-clv-reader.ts"`. Именованные импорты прослеживаются до модуля-определения; `import *`, side-effect и динамический импорт барреля тянут всё и дадут красный тест. [VERIFIED] |
| D-24: расширение копирайт-теста | Подтверждено | `responsible-copy.test.ts:7-13` английские шаблоны уже сканируют **все** `.ts`/`.tsx` в `apps/web/app` и `components`; русские (`:26-34`) только поверхность сканера, в том числе `profit: [ruPattern("прибыл")]`. [VERIFIED] |

### Прогон: поведение расчётов при исправлении результата

Скрипт `C:\Users\Vlad\AppData\Local\Temp\claude\e087e66da14d35b5\ff633e42-9281-455b-b5e8-ed83dd72c481\scratchpad\probe\probe.mjs`, собранный `packages/database/dist`, отдельный контейнер `postgres:18-alpine` (удалён после прогона). Вывод [VERIFIED: прогон 2026-11-28]:

```text
--- A: FINISHED then VOID correction
a r1 OK reason=RESULT_FINISHED values=1
a r2 OK reason=RESULT_VOID values=0
a settlementReceipts=[{"revision":1,"lifecycle":"FINISHED","scoreability":"SCOREABLE","supersedes":false},{"revision":2,"lifecycle":"VOID","scoreability":"NON_SCORED","supersedes":true}]
a current_value_settlements=[{"result":"WIN","profitUnits":"1.4"}]
--- B: POSTPONED then FINISHED correction
b r1 OK reason=RESULT_POSTPONED values=0
b r2 FAILED: ... Code: `P0001`. Message: `score correction requires predecessor`
b settlementReceipts=[{"revision":1,"lifecycle":"POSTPONED","scoreability":"PENDING","supersedes":false}]
b current_value_settlements=[]
--- C: control, FINISHED then FINISHED correction
c r1 OK reason=RESULT_FINISHED values=1
c r2 OK reason=RESULT_FINISHED values=1
c current_value_settlements=[{"result":"LOSS","profitUnits":"-1"}]
```

Выводы: (A) читать от головной `SettlementReceipt`; это не меняет смысл D-13, а делает его выполнимым. (B) существующий дефект конвейера (тот же запрет есть для `ValueSettlement`: миграция `20261126_phase14_extended_markets`, строка 389, `value settlement correction requires predecessor`); в боевом пути сейчас недостижим; чинить вне объёма фазы, записать в `deferred-items.md`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Аутентификация оператора, подпись | Шлюз (`infra/operator-gateway`) | Web-прокси проверяет подпись | Только шлюз знает Basic-реквизиты |
| Same-origin (CSRF) | Web-прокси (решение) | Шлюз (штамп браузерного хоста) | Браузерный `Host` виден только шлюзу |
| Допуск квитанции, коды отказов | Домен (чистая функция) | API читает факты и время сервера | Один отбор для списка и записи |
| Расчёт ставки Келли | Домен | API передаёт банкролл-основу | Детерминированность, `decimal.js` |
| Неизменяемость, одна активная сделка | PostgreSQL | API транслирует отказ в 409 | Гонки закрываются только в БД |
| Статус сделки при чтении | API (один SQL) | Домен (классификация) | Без N+1, без своего расчёта исхода |
| Кривые, просадка, ROI, yield, ворота | Домен | Web только отображает строки | Тестируемо без БД |
| Рендер, графики, тексты | Browser (client component) | Web SSR только оболочка | Данные нельзя читать на сервере страницы |

## Project Constraints (from CLAUDE.md)

Источник: `AGENTS.md` (корень) и `apps/web/AGENTS.md`.

- Весь пользовательский текст, комментарии в пользовательских компонентах и ответы агента на русском; идентификаторы, код и коммит-сообщения на английском.
- Стек: pnpm + Turborepo, Next.js/React/TypeScript, NestJS, PostgreSQL/Prisma; `strict`, `noUncheckedIndexedAccess`, ESM.
- Деньги и коэффициенты: `decimal.js`; тесты на реальном PostgreSQL, не SQLite; Vitest; не добавлять Axios, Moment, GraphQL, второй ORM.
- Неизменяемые снимки: никакой ретроспективной мутации; исправление только новой строкой.
- Ответственная игра: нет автоставок, утверждений об уверенности и скрытого риска; ограничения по региону и постоянные дисклеймеры.
- Перед web-кодом читать документацию из `apps/web/node_modules/next/dist/docs/` (Next.js с несовместимыми изменениями).
- Правки только через GSD-команды (`/gsd-execute-phase`).
- Проектные скиллы: `.claude/skills/gsd-ui-phase` и `.agents/skills/gsd-ui-phase` (служебный GSD-скилл, проектных правил в нём не искалось).

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `decimal.js` | 10.6.0 (`packages/domain/package.json:25`) | Ставки, суммы, Келли | Уже в домене [VERIFIED: package.json] |
| `@prisma/client`, `prisma`, `@prisma/adapter-pg` | 7.10.0 (`packages/database/package.json`) | Модель `PaperTrade`, миграция | Уже в проекте [VERIFIED] |
| `next` / `react` | 16.3.3 / 19.2.8 (`apps/web/package.json`) | Страница и прокси-маршрут | Уже в проекте [VERIFIED] |
| NestJS | существующая версия `apps/api` | `JournalModule` | Образец `closing-odds` |
| Vitest / Playwright | 4.1.11 / 1.62.1 (корневой `package.json`) | Тесты | Уже в проекте [VERIFIED] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Простой inline SVG | Recharts | Recharts в `apps/web` не установлен (в `dependencies` только `@bet-stats/domain`, `next`, `react`, `react-dom`) [VERIFIED: apps/web/package.json]. Две линии с таблицей-дублем не оправдывают новую зависимость. **Выбрать SVG.** |
| Репозиторий в `packages/database` | Репозиторий внутри `apps/api/src/modules/journal` | Экспорт из барреля открывает `PaperTrade` всем потребителям. **Держать в модуле** (как `scanner.service.ts`). |

**Installation:** не требуется.

## Package Legitimacy Audit

Внешние пакеты в этой фазе не устанавливаются; проверка не запускалась.

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```text
Браузер оператора (/internal/journal)
   | GET / POST (без тела, query)          Origin, Sec-Fetch-Site, Basic или cookie
   v
Шлюз :8080 -- нет реквизитов --> 401
   | срезает client x-operator-*; подписывает метод+путь+query; штампует x-operator-gateway-host
   v
Web-прокси /internal-api/journal
   | подпись неверна --> 404
   | POST и не same-origin --> 403 SAME_ORIGIN_REQUIRED
   | добавляет x-operator-credential
   v
API /internal/journal  [OperatorGuard --> 404]
   |-- GET:  SQL(квитанции-кандидаты) + SQL(сделки LATERAL головная SettlementReceipt -> ValueSettlement)
   |            --> домен: допуск, статусы, статистика --> DTO со строками
   |-- POST: разбор query --> транзакция: advisory lock --> идемпотентность
                --> факты + время сервера --> домен: допуск, Келли --> INSERT
                      |
                      v
             PostgreSQL: триггер PaperTrade (immutable, цепочка слота, до начала матча) --> 409 / 422

Параллельно (существует): приём результатов --> очередь settlement --> SettlementReceipt, ValueSettlement
```

### Recommended Project Structure
```text
packages/domain/src/journal/        policy.ts, admission.ts, kelly.ts, statistics.ts, contract.ts  (+ export из index.ts)
packages/database/prisma/           schema.prisma, migrations/20261128_phase16_paper_trades/migration.sql
packages/database/src/generated/    перегенерировать и закоммитить
apps/api/src/modules/journal/       journal.module.ts, journal.controller.ts, journal.service.ts, journal.repository.ts
apps/api/src/app.module.ts          импорт JournalModule
infra/operator-gateway/             security.mjs, server.mjs
apps/web/src/security/operator-proxy-authorization.ts   общий verifier(prefix) и isSameOriginMutation
apps/web/app/internal-api/journal/[[...path]]/route.ts
apps/web/app/internal/journal/      page.tsx (metadata), journal-view.tsx (client), journal-charts.tsx, journal-labels.ts
apps/web/app/internal/operations/page.tsx               обычная ссылка <a href="/internal/journal">
packages/domain/src/methodology/model-card.ts, apps/web/app/methodology/page.tsx
```

### Pattern 1: один отбор для списка и записи (D-05, D-08)

Чистая функция `evaluateJournalAdmission(facts)` возвращает `ok` или первый код из упорядоченного списка. Список доступных квитанций и POST используют её же.

Факты и предлагаемые коды (имена новые, это предложение):

| Условие | Код отказа |
|---------|------------|
| квитанция существует | `RECEIPT_NOT_FOUND` |
| `outcome = 'VALUE_CANDIDATE'` (`value.service.ts:18`: `"VALUE_CANDIDATE" \| "NO_VALUE" \| "INSUFFICIENT_EVIDENCE"`) | `NOT_VALUE_CANDIDATE` |
| снимок `state = 'ISSUED'` (`schema.prisma:77-80`: `BUILDING ISSUED FAILED`) | `FORECAST_NOT_ISSUED` |
| `origin = 'PRODUCTION'` (`schema.prisma:83-85`: `PRODUCTION BACKTEST`) | `FORECAST_NOT_PRODUCTION` |
| `kind` из `PRE_MATCH`, `LINEUP_CONFIRMED` (`schema.prisma:71-74`: `INITIAL PRE_MATCH LINEUP_CONFIRMED`) | `FORECAST_KIND_NOT_SETTLEABLE` |
| последняя по (матч, рынок, выбор), не перекрыта | `RECEIPT_SUPERSEDED` |
| `Fixture.status = 'SCHEDULED'` (как в сканере, `scanner.service.ts:65`) | `FIXTURE_NOT_SCHEDULED` |
| `now < kickoffUtc` по часам сервера | `FIXTURE_STARTED` |
| нет ни `ResultVersion`, ни `SettlementReceipt` по матчу | `FIXTURE_SETTLED` |
| `cutoff < kickoff` и `ManualOddsSnapshot.submittedAt < kickoff` | `RECEIPT_NOT_SETTLEABLE` |
| есть коэффициент в `ManualOddsSelection`, для АГ валидная разбивка | `RECEIPT_DATA_UNAVAILABLE` |
| Келли: f* > 0, ставка после floor4 > 0, банкролл > 0 | `KELLY_NOT_POSITIVE`, `STAKE_ROUNDS_TO_ZERO`, `BANKROLL_EXHAUSTED` |
| слот свободен / цель исправления актуальна | `SLOT_OCCUPIED`, `TRADE_ALREADY_SUPERSEDED` (409) |

Строка про `RECEIPT_NOT_SETTLEABLE`: расчётные триггеры требуют `cutoff < kickoff` и `submittedAt < kickoff`; квитанция, нарушающая это (например после переноса матча на более ранний срок), никогда не рассчитается [VERIFIED: миграции settlement].

HTTP по образцу `closing-odds.service.ts`: 400 неверный query, 404 не найдено, 409 конфликт, 422 отказ по правилам, 201 создано, 200 повтор.

Query (значения предлагаемые): `action=RECORD|CANCEL`, `valueReceiptId`, `stakeMode=FLAT|KELLY`, `kellyFraction=QUARTER|EIGHTH` (только для `KELLY`), `supersedesPaperTradeId`, `reasonCode=INPUT_ERROR|WRONG_RECEIPT|CHANGED_MIND`. Неизвестный или повторённый ключ даёт 400 (в Nest повтор ключа приходит массивом: проверять `typeof === "string"`, образец `parseCohortQuery`). Смена квитанции не является заменой: `CANCEL` с `WRONG_RECEIPT`, затем новая запись.

### Pattern 2: append-only с цепочкой по слоту (D-07, D-20, D-21, D-22)

Слот = `(fixtureId, market, selection, stakeMode)`. `market` включает линию АГ (`ASIAN_HANDICAP:-0.75`), поэтому разные линии это разные слоты.

Почему не частичный уникальный индекс: заменённую строку нельзя пометить (UPDATE запрещён), значит предикат «активна» нечем выразить.

Колонки: `id`, `fixtureId`, `valueReceiptId`, `market`, `selection`, `stakeMode`, `action`, `slotRevision`, `supersedesPaperTradeId @unique`, `correctionReason`, `policyVersion`, `kellyVersion`, `kellyFraction`, `kellyOptimalFraction`, `bankrollBasisUnits`, `stakeUnits` (`VarChar(128)`, у `CANCEL` пусто), `receipt Json`, `recordedAt Timestamptz(3)`. FK `ON DELETE RESTRICT` на `ValueReceipt`, `Fixture`, себя. `UNIQUE (fixtureId, market, selection, stakeMode, slotRevision)`. Субъект оператора **не хранить**: это персональные данные, требованиям не нужен (JRN-04).

Исправление со сменой режима это одна новая строка в слоте нового режима, ссылающаяся на старую; старый слот освобождается сам.

Детерминированный id: sha256 от `[policyVersion, action, valueReceiptId, stakeMode, kellyFraction, supersedesPaperTradeId, slotRevision]`. Ставка в id **не** входит.

Идемпотентность (проверять до расчёта ставки):
- исправление: есть строка с таким `supersedesPaperTradeId`; те же параметры дают 200 и сохранённую строку, другие 409;
- новая запись: в слоте есть активная строка с той же квитанцией и долей: 200 и сохранённая строка; иная: 409;
- после отмены слот свободен, новая запись получает следующий `slotRevision` и новый id (без ревизии в id она «воскресила» бы отменённую).

```sql
-- Предлагаемый скелет; имена новые. Образец стиля: guard_value_settlement().
CREATE OR REPLACE FUNCTION guard_paper_trade() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "PaperTrade"%ROWTYPE; v "ValueReceipt"%ROWTYPE; fx "Fixture"%ROWTYPE;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN RAISE EXCEPTION 'PaperTrade is immutable'; END IF;
  -- one lock per (fixture, market, selection) covers both stake modes, so a mode change cannot deadlock
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW."fixtureId"||':'||NEW.market||':'||NEW.selection||':paper-trade',0));
  SELECT * INTO v FROM "ValueReceipt" WHERE id=NEW."valueReceiptId";
  SELECT * INTO fx FROM "Fixture" WHERE id=NEW."fixtureId";
  -- lineage: receipt identity equals row identity, outcome VALUE_CANDIDATE, ISSUED PRODUCTION snapshot of an eligible kind
  -- time: kickoffUtc is timestamp WITHOUT time zone
  IF clock_timestamp() >= (fx."kickoffUtc" AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'paper trade after kickoff'; END IF;
  -- predecessor: exists, action RECORD, same fixture/market/selection/valueReceiptId; CANCEL keeps stakeMode
  -- slotRevision = max(slotRevision of this slot) + 1
  -- RECORD: no other unsuperseded RECORD row in the slot (excluding NEW."supersedesPaperTradeId")
  RETURN NEW;
END; $$;
CREATE TRIGGER "PaperTrade_guarded_append_only" BEFORE INSERT OR UPDATE OR DELETE ON "PaperTrade"
  FOR EACH ROW EXECUTE FUNCTION guard_paper_trade();
```

Транзакция сервиса: обычный уровень изоляции (READ COMMITTED), не Serializable. При Serializable снимок фиксируется первым оператором и ожидание блокировки даёт ошибки сериализации (разобрано в комментарии `settlement-pipeline.ts:97-112`). Ошибку вставки не разбирать по тексту: перечитать слот и вернуть 200 или 409 (образец `value.service.ts:109-114`). Часы сервиса инъектировать (`clock`), как в `closing-odds-repository.ts`.

### Pattern 3: `kelly-v1` (D-11, D-12)

- Не АГ: `p` это колонка `ValueReceipt.modelProbability`, `o` это `ManualOddsSelection.decimalOdds`; `f* = (p·o − 1)/(o − 1)`.
- АГ: `modelProbability` квитанции равна `WIN + HALF_WIN/2` (`extended-decision.ts:108,128`), подставлять её в формулу выше **нельзя**. Брать пять вероятностей; доходности на 1 ставки: `o−1`, `(o−1)/2`, `0`, `−0.5`, `−1`.
- Закрытые формулы для тестов: половинная линия `(W·o − 1)/(o − 1)`; целая линия с push `(W·b − L)/(b·(W + L))`, где `b = o − 1`.
- Края: `g'(0) = EV ≤ 0` даёт 0; при `LOSS = 0` производная может не менять знак на `[0,1]`: вернуть 1 (плечо запрещено). Концы интервала не вычислять (деление на ноль при `f = 1`).
- Валидация разбивки: ровно пять ключей, каждое значение в `[0,1]`, `|сумма − 1| ≤ 1e-9` (матрица нормируется на retained mass, `score-matrix.ts:58-59`), иначе отказ.

```typescript
// Предлагаемая реализация. Клон обязателен: forecast/config.ts:70 вызывает Decimal.set глобально.
const K = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_EVEN });
const ITERATIONS = 128;
const FRACTION_DP = 18; // quantise so that bisection and the closed form floor to the same stake

export function kellyFromOutcomes(outcomes: readonly { p: Decimal; r: Decimal }[]): Decimal {
  const slope = (f: Decimal) => outcomes.reduce((sum, { p, r }) => (p.isZero() ? sum : sum.plus(p.times(r).div(new K(1).plus(f.times(r))))), new K(0));
  if (slope(new K(0)).lte(0)) return new K(0);
  const canLoseAll = outcomes.some(({ p, r }) => r.eq(-1) && p.gt(0));
  if (!canLoseAll && slope(new K(1)).gte(0)) return new K(1);
  let low = new K(0);
  let high = new K(1);
  for (let step = 0; step < ITERATIONS; step += 1) {
    const middle = low.plus(high).div(2);
    if (slope(middle).gt(0)) low = middle; else high = middle;
  }
  return low.plus(high).div(2).toDecimalPlaces(FRACTION_DP, Decimal.ROUND_HALF_EVEN);
}
// stake = fraction.times(fStar).times(bankroll).toDecimalPlaces(4, Decimal.ROUND_DOWN)
```

### Pattern 4: статус и статистика при чтении (D-13..D-17)

Порядок классификации активного конца цепочки:
1. `action = CANCEL` -> «отменена оператором».
2. Головной `SettlementReceipt` (максимальная `revision` для пары `fixtureId` + `forecastSnapshotId` квитанции) отсутствует или `scoreability = 'PENDING'` -> «в ожидании».
3. `scoreability = 'NON_SCORED'` -> «аннулирована» (старые `ValueSettlement` игнорируются).
4. `scoreability = 'SCOREABLE'` и есть `ValueSettlement` с `settlementReceiptId` = головной -> «рассчитана»; нет -> «в ожидании».

Значения из `settlement.ts:27-33`: `ABANDONED`, `CANCELLED`, `VOID` дают `"NON_SCORED"`; `FINISHED` даёт `"SCOREABLE"`; `POSTPONED` даёт `"PENDING"`. Результат `VOID` в `ValueSettlement` допустим по CHECK (`'WIN','LOSS','VOID','HALF_WIN','HALF_LOSS','PUSH'`); триггер его сейчас не порождает, трактовать как аннулирование.

```sql
-- Один запрос, без CLV-колонок и без обращения к таблице наблюдений закрытия.
SELECT t.*, s.scoreability, vs.result, vs."profitUnits", vs."policyVersion"
FROM "PaperTrade" t
JOIN "ValueReceipt" v ON v.id = t."valueReceiptId"
LEFT JOIN LATERAL (
  SELECT sr.id, sr.scoreability FROM "SettlementReceipt" sr
  WHERE sr."fixtureId" = v."fixtureId" AND sr."forecastSnapshotId" = v."forecastSnapshotId"
  ORDER BY sr.revision DESC LIMIT 1
) s ON true
LEFT JOIN "ValueSettlement" vs ON vs."settlementReceiptId" = s.id AND vs."valueReceiptId" = v.id;
```

Статистика (чистый домен, на серию):
- результат сделки = `stakeUnits × profitUnits`; суммы на клоне с `precision: 200` (как `ExactDecimal`, `financial.ts:73`), отношения на `precision: 40`;
- разрез = серия × политика (`financial.ts:6,65`: `"flat-one-unit-v1"`, `"flat-one-unit-v2"`): число, сумма ставок, результат, yield, ROI = результат / 100, push и половинные; ворота 30 действуют на каждый разрез; неизвестная политика это жёсткая ошибка;
- кривые по порядку (`kickoffUtc`, `recordedAt`, `id`): банкролл = 100 + накопленный результат; юниты = накопленная `profitUnits`;
- просадка по кривой банкролла, пик начинается со 100: текущая = пик − банкролл; максимальная в юнитах = максимум по точкам; максимальный процент = максимум `просадка/пик` (считать отдельно, см. Open Question 5);
- банкролл-основа Келли = 100 + сумма результатов рассчитанных активных сделок серии `KELLY` обеих политик на момент записи;
- открытые позиции: сумма ставок «в ожидании» отдельно.

Состояния DTO (D-19): `EMPTY` (нет строк), `NOTHING_SETTLED`, `AVAILABLE`; `UNAVAILABLE` решает страница.

### Pattern 5: прокси, same-origin, страница (D-01..D-03)

Факты: `Sec-Fetch-Site` принимает `cross-site`, `same-origin`, `same-site`, `none`, скрипт его подделать не может, и он отправляется только на potentially trustworthy URL [CITED: developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site]. HTTP на LAN-адресе таким не является, в отличие от `localhost` и `127.0.0.0/8` [CITED: developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts]. `Origin` добавляется к same-origin POST [CITED: developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Origin]. OWASP: проверка `Origin` обязательна как запасная, отсутствие заголовков и `Origin: null` не доказывают same-origin [CITED: cheatsheetseries.owasp.org CSRF Prevention].

Решение:
- шлюз на защищённых путях ставит `x-operator-gateway-host: <incoming Host>`; имя добавить в `operatorHeaders` и в `server.mjs:19`, и в `security.mjs:9`, чтобы клиентское значение срезалось;
- web-прокси для не-GET требует: `Sec-Fetch-Site` отсутствует или равен `same-origin`; `Origin` есть, не `null`, и его host совпадает со штампом;
- подпись (формулу) не менять.

```typescript
export function isSameOriginMutation(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const origin = headers.get("origin");
  const host = headers.get("x-operator-gateway-host");
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin); // "null" throws
    return parsed.host === new URL(`${parsed.protocol}//${host}`).host;
  } catch { return false; }
}
```

Прокси: сегменты пути только из закрытого списка (`[]` для GET, `["trades"]` для POST); upstream `/internal/journal` и `/internal/journal/trades`; query передаётся как есть; тело не читается; `cache-control: private, no-store, max-age=0`. Экспорт только `GET` и `POST`; GET без побочных эффектов.

Страница: серверный `page.tsx` только с `metadata`, данные грузит client component через `/internal-api/journal` (образец `operations/page.tsx`). **Серверное чтение журнала запрещено**: при прямом обращении к web :3000 подписи нет, и SSR с `OPERATOR_CREDENTIAL` отдал бы данные без аутентификации. `?receipt=` читать в эффекте из `window.location.search`; при `useSearchParams` обязательна граница `Suspense`, иначе падает production build [CITED: `next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md`]. `GatewayHomeRedirect` оставляет `/internal/*` на шлюзе [VERIFIED: `gateway-home-redirect.tsx`]. Ссылки наружу: `/fixtures/{id}`, `/internal-api/value/{receiptId}` (как `scanner-rows.tsx`), `/scorecards`.

### Pattern 6: гард изоляции (D-23)

Новый unit-тест по образцу `clv-evaluation-only.test.ts` (с «красными» синтетическими случаями, чтобы не проходил вхолостую):
- в `apps`, `packages`, `workers` (кроме `generated`) обращения `.paperTrade`, `paperTrades`, `"PaperTrade"` есть только в `apps/api/src/modules/journal/`;
- модуль `journal` API импортируется только из `app.module.ts`; web-файлы журнала не импортируются публичными страницами;
- в `release-navigation.tsx`, `app/page.tsx`, `app/scanner`, `app/fixtures` нет строки `/internal/journal`.

Регулярка должна быть регистрозависимой с границами: `supersedesPaperTradeId` в web легитимен.

### Anti-Patterns to Avoid
- Prisma `include: { valueSettlements }` или чтение `ValueSettlement` без `select`: вернёт CLV-колонки (нарушает D-18).
- Использовать `current_value_settlements` как статус сделки (прогон A).
- Импорт из `app/scanner` в client component журнала: запрещён `scanner-guards.test.ts` (проверка 3).
- Добавлять агрегацию банкролла в `financial.ts`: `financial-evaluation.test.ts:74-77` запрещает там `bankroll` и `stake sizing`.
- Принимать от клиента коэффициент, вероятность, ставку или время.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Исход ставки | свой расчёт по счёту | `ValueSettlement.result` и `profitUnits` | D-13, один источник истины |
| Проверка доступа | третья копия verifier | обобщённая функция в `operator-proxy-authorization.ts` | D-02 |
| Десятичная арифметика | `number` | `Decimal.clone` | глобальная точность 40 |
| Одна активная сделка | проверка только в сервисе | триггер, advisory lock, unique | гонки |
| Подписи рынков и исходов | новые словари | `selectionLabelFor`, `MARKET_FAMILY_LABELS`, `financialOutcomeLabel` из `enum-labels.ts` | уже типизированы |
| Время в UI | своё форматирование | `formatInstant` | единый формат |

## Common Pitfalls

### 1. Устаревший расчёт после исправления результата
**Что:** аннулированный матч показывается выигранным. **Как избежать:** Pattern 4. **Тест:** `FINISHED` -> `VOID` даёт «аннулирована» и исключение из знаменателей.

### 2. «Вечное ожидание»
**Что:** отменённый или перенесённый матч не получает `ResultVersion`, сделка остаётся pending, слот занят. Статус матча меняет синхронизация расписания (`fixtures-sync.service.ts:217,232`). **Как:** показывать подпись по `Fixture.status` рядом с «в ожидании», статистику не менять. Дополнительный риск: квитанция, созданная с `submittedAt` после начала матча, может обрывать расчётную транзакцию всего снимка [ASSUMED: выведено из триггера `candidate timestamp must be pre-kickoff` и отсутствия проверки начала матча в `compareValue`; не воспроизводилось].

### 3. `kickoffUtc` без часового пояса
`Fixture.kickoffUtc` это `TIMESTAMP(3)` (миграция `20260828061500`, строка 76). В триггере писать `AT TIME ZONE 'UTC'`, в тестовых сидах так же (`scanner-seed.ts`).

### 4. Формула Келли для АГ и push
См. Pattern 3. **Признак:** на целой линии с push результат не совпадает с `(W·b − L)/(b·(W+L))`.

### 5. Точность `decimal.js`
Коэффициенты бывают до 107 целых и 20 дробных знаков (`odds/contract.ts:19-21`). Ставку и суммы писать через `toFixed()` без экспоненты; убедиться, что длина укладывается в `VarChar(128)`.

### 6. Существующие тесты, которые станут красными
| Файл | Что обновить |
|------|--------------|
| `tests/integration/migration-empty.test.ts:248` | `expect(migrations.at(-1)).toBe("20261126_phase14_extended_markets");` |
| `tests/unit/model-card.test.ts` | версия `model-card-v1.4.0`, `MODEL_CARD_SECTION_IDS`, список `changeHistory` |
| `tests/e2e/methodology.spec.ts` | точный список `main h2` (`sectionNames`) |
| `tests/unit/operator-gateway.test.ts` | новые защищённые пути |

### 7. CLV-гард и копирайт-гард на новых файлах
- В файлах с `journal` в пути не писать `closingOddsObservation` даже в комментариях; импортировать из барреля только именованно.
- Английский скан по всему web: нельзя `sure`, `lock` (комментарий «advisory lock» в web уронит тест), `stake size`, `stake 1`, `place the bet`.
- Русские основы с левой границей: `вывод` ловит и «выводится»; `гарант` ловит обязательный дисклеймер (добавить в approved, как `APPROVED_RU`); `уверенн` ловит «Уверенность»; `прибыл` нельзя.
- Поверхность нового скана: `apps/web/app/internal/journal`, `apps/web/app/internal-api/journal`, плюс тексты `MODEL_CARD.journal`. Страницу методологии целиком не сканировать: в разделе CLV есть «прибыли».
- Предлагаемые новые основы: `пополн`, `вывод`, `снят`, `депозит`, `кошел[её]к|кошельк`, `баланс\s+сч[её]т`; каждой нужен положительный и отрицательный пример.

### 8. Противоречие в методологии
`methodology/page.tsx:155`: «Продукт никогда не отправляет ставки и не поддерживает персонализированное распределение банка.» После журнала с Келли фразу нужно уточнить: распределения реальных денег и персональных рекомендаций нет; доля Келли в симуляции это описание модели. Там же ROI определён как совпадающий с yield; раздел журнала должен явно назвать своё определение ROI «на стартовый банкролл». Образец: блок `MODEL_CARD.journal`, id `journal` между `clv` и `responsible-use`, версия `v1.5.0`.

### 9. Same-origin за шлюзом
Сравнение с хостом запроса в web всегда провалится в compose; требование `Sec-Fetch-Site` сломает работу по HTTP вне loopback. Playwright `request` и curl не шлют `Origin`: в тестах задавать явно.

### 10. Резервные копии против D-23
`DRILL_CANONICAL_TABLES` (`backup-drill.ts:45`) не содержит новую таблицу; добавление строки в worker нарушит D-23. FK-проверка сирот берёт ключи из `pg_constraint` и покрывает `PaperTrade` сама. Не добавлять (Open Question 3).

### 11. Prisma-клиент закоммичен
`packages/database/src/generated` под git (66 файлов). После изменения схемы выполнить `prisma generate` с заданным `DATABASE_URL` (`prisma.config.ts` использует `env("DATABASE_URL")`) и закоммитить. Модели нужны обратные связи на `ValueReceipt` и `Fixture`.

### 12. Бандл и 320 px
Баррель домена попадает в client-код: верхнеуровневые `Object.freeze` помечать `/*#__PURE__*/`, в client component типы брать через `import type`. Таблицы в контейнере прокрутки (`.scroll-x`), длинные id с переносом.

## Code Examples

Скелеты в паттернах 2-5. Контроллер по образцу `closing-odds.controller.ts`: `@Controller("internal/journal")`, `@UseGuards(OperatorGuard)`, `Cache-Control` из `PRIVATE_NO_STORE`, providers `[JournalService, OperatorGuard]`. Ответ API должен укладываться в 10 с (`server.mjs:22` `upstreamTimeoutMs = 10_000`).

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| Только CSRF-токены | Fetch Metadata плюс обязательная проверка `Origin` [CITED: OWASP] | Токены и новое состояние не нужны |
| «Журнал показывает CLV» (ROADMAP) | CLV не читается (D-18) | Пометка ROADMAP устарела |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Браузер отправляет кэшированный Basic-auth в кросс-сайтовых запросах (посылка D-03) | Pattern 5 | Защита всё равно нужна из-за cookie и same-site портов |
| A2 | В plpgsql при READ COMMITTED каждый запрос после advisory lock видит свежий снимок | Pattern 2 | Гонка пропустит две активные сделки; закрывается интеграционным тестом гонки |
| A3 | Квитанция после начала матча может обрывать расчёт снимка | Ловушка 2 | Часть сделок зависнет; сам журнал от этого защищён отбором |
| A4 | Вывод формул Келли и поведение бисекции | Pattern 3 | Проверяется тестами по закрытым формулам до реализации |
| A5 | Между браузером и шлюзом нет прокси, переписывающего `Host` | Pattern 5 | Мутации будут отклоняться (fail-closed); описать в документации |

## Open Questions (RESOLVED)

Все пять вопросов закрыты решениями из `16-CONTEXT.md`. Уточнения D-03, D-11, D-13 и D-16 приняты агентом по поручению «реши все сам», пользователь их отдельно не подтверждал.

1. **Отменённые матчи остаются «в ожидании».** Известно: приём результатов пишет только `FINISHED`. Рекомендация: приём не менять в этой фазе, показать статус матча, записать в отложенное; подтвердить у пользователя на проверке фазы. Тест D-13 «аннулирована» делать на сидированных данных.
   **RESOLVED:** по D-13 (уточнение): приём результатов не меняется, показывается статус матча, «аннулирована» проверяется на сидированных данных; приём отменённых и перенесённых матчей — в Deferred Ideas. Подтверждение пользователя — человеческая проверка плана 16-07.
2. **Flat-серия при банкролле ≤ 0.** D-11 описывает отказ только для Келли. Рекомендация: flat не отклонять (буквальное прочтение), кривая может уйти ниже нуля, процент просадки тогда выше 100.
   **RESOLVED:** по D-11 (уточнение): отказ при банкролле ≤ 0 относится только к Келли, flat не отклоняется.
3. **`PaperTrade` в списке проверки восстановления.** Рекомендация: не добавлять, чтобы соблюсти D-23.
   **RESOLVED:** по D-23: таблица в список не добавляется (к `PaperTrade` обращается только модуль `journal`); сироты внешних ключей покрывает проверка по `pg_constraint`. Закреплено в `must_haves` плана 16-01.
4. **CSRF на существующих операторских POST** (backup, drill, replay): подписываются шлюзом так же, проверки origin нет [VERIFIED: `operations/route.ts:41-54`, `pipeline/replay/route.ts`]. Вне объёма; предложить отдельную quick-задачу. Не включать новую проверку для этих путей молча: это сломает существующие тесты, шлющие POST без `Origin` (`tests/integration/operator-gateway.test.ts:121`).
   **RESOLVED:** по D-03 (уточнение: проверку не добавлять молча к существующим операторским POST) и Deferred Ideas (отдельная quick-задача). Угроза T-16-16 принята в плане 16-03.
5. **Процент максимальной просадки:** отдельный максимум процента или процент в точке максимума юнитов. Рекомендация: два независимых максимума с подписью.
   **RESOLVED:** по D-16 (уточнение): два независимых максимума с подписью.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | всё | да | v24.22.0 | не нужен |
| pnpm | сборка | да | 10.34.5 | не нужен |
| Docker | интеграционные тесты | да | 29.9.3 | не нужен |
| Образ `postgres:18-alpine` | миграция, тесты | да | локально | не нужен |
| Redis | журналу не требуется | работает в compose | 8.2.1 | не нужен |

Блокирующих отсутствующих зависимостей нет. Контейнеры разработки (`football-prediction-platform-*`) тесты не трогают. Для боевого стека нужно пересобрать образы шлюза, web, api и применить миграцию; локально перезапустить шлюз.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.11 (проекты `unit`, `integration`), web Vitest, Playwright 1.62.1 |
| Config file | `vitest.config.ts`, `apps/web/vitest.config.ts` (только `app/**/*.test.ts`, `components/**/*.test.ts`; `.test.tsx` не подхватываются) |
| Quick run command | `pnpm exec vitest run --project unit tests/unit/journal-kelly.test.ts` |
| Full suite command | `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration:docker && pnpm build` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| JRN-01 | Келли: закрытые формулы, push, четвертные линии, края, floor4, отказы, доли только ¼ и ⅛ | unit | `pnpm exec vitest run --project unit tests/unit/journal-kelly.test.ts` | нет, Wave 0 |
| JRN-01 | Отбор: каждый код, порядок кодов, «более новая NO_VALUE перекрывает» | unit | `... tests/unit/journal-admission.test.ts` | нет |
| JRN-01 | Запись, повтор 200, конфликт 409, 404 без credential, лишний query 400, начало матча | integration | `pnpm exec vitest run --project integration tests/integration/journal-api.test.ts` | нет |
| JRN-01 | Гонка двух разных запросов в один слот: ровно один успех; прямой SQL в обход сервиса тоже отклоняется | integration | `... tests/integration/journal-schema.test.ts` | нет |
| JRN-01 / D-03 | Подпись, чужой `Origin`, `same-site`, `Origin: null`, без `Sec-Fetch-Site`, нет штампа | web unit | `pnpm --filter @bet-stats/web test` (`app/internal-api/journal/[[...path]]/route.test.ts`) | нет |
| JRN-01 / D-02 | Новые префиксы, 401, замена поддельного штампа хоста | unit, integration | `... tests/unit/operator-gateway.test.ts`, `... tests/integration/operator-gateway.test.ts` | да, расширить |
| JRN-02 | Знаменатели, push и половинные, ворота 29/30, разрез по политикам, порядок точек, просадка, банкролл-основа | unit | `... tests/unit/journal-statistics.test.ts` | нет |
| JRN-02 | Сквозной расчёт настоящим `createSettlementPipelineService`: v1, v2, `FINISHED`->`FINISHED`, `FINISHED`->`VOID` | integration | `... tests/integration/journal-api.test.ts` | нет |
| JRN-02 / D-19 | Три состояния и таблица-дубль (`renderToStaticMarkup`) | web unit | `pnpm --filter @bet-stats/web test` (`app/internal/journal/journal-view.test.ts`) | нет |
| JRN-03 | UPDATE и DELETE отклоняются, `RESTRICT`, уникальность supersedes | integration (CI) | `... tests/integration/mutation-rejection.test.ts` | да, расширить |
| JRN-03 / D-21, D-22 | Отмена, смена режима, повторная запись после отмены, запрет после начала и расчёта | integration | `... tests/integration/journal-api.test.ts` | нет |
| JRN-03 / D-24 | Русский словарь, постоянная пометка | unit | `... tests/unit/responsible-copy.test.ts` | да, расширить |
| JRN-04 | Изоляция доступа к `PaperTrade`, нет публичных ссылок | unit | `... tests/unit/journal-isolation.test.ts` | нет |
| D-18 | CLV-гард зелёный и видит новые корни | unit | `... tests/unit/clv-evaluation-only.test.ts` | да |
| D-25 | Раздел методологии | unit, e2e | `... tests/unit/model-card.test.ts`; `pnpm exec playwright test -c playwright.phase06.config.ts tests/e2e/methodology.spec.ts` | да, обновить |
| UI | 320 px, клавиатура, ввод через настоящий шлюз | manual в конце фазы или e2e по образцу `playwright.scanner.config.ts` | конфиг создать при выборе e2e | нет |

### Sampling Rate
- **Per task commit:** соответствующий unit-файл (до 30 с).
- **Per wave merge:** `pnpm typecheck && pnpm lint && pnpm test`, плюс интеграционные файлы волны.
- **Phase gate:** полный набор зелёный до `/gsd-verify-work`; GitHub Actions выполняет unit, интеграционные и сборку, но не `methodology.spec.ts`, его запустить локально.

### Wave 0 Gaps
- [ ] `tests/unit/journal-kelly.test.ts`, `journal-admission.test.ts`, `journal-statistics.test.ts`, `journal-isolation.test.ts`
- [ ] `tests/integration/journal-schema.test.ts`, `journal-api.test.ts`
- [ ] `tests/helpers/journal-seed.ts` поверх `scanner-seed.ts` (квитанции всех семейств, будущий kickoff, результаты)
- [ ] `apps/web/app/internal-api/journal/[[...path]]/route.test.ts`, `apps/web/app/internal/journal/journal-view.test.ts`
- Установка фреймворков не нужна.

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | да | Basic или cookie на шлюзе, HMAC, `x-operator-credential` |
| V3 Session Management | да | cookie `operator_session` не истекает и не привязана к запросу: учитывать при CSRF; менять вне объёма |
| V4 Access Control | да | `OperatorGuard` (404), fail-closed прокси, проверка same-origin |
| V5 Input Validation | да | закрытые перечисления, строгий разбор query, параметризованный SQL |
| V6 Cryptography | да | существующие `createHmac`, `timingSafeEqual`; новых схем нет |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| CSRF: чужой сайт шлёт POST, шлюз подписывает | Spoofing, Tampering | Pattern 5, тесты |
| Подделка `x-operator-gateway-host` | Spoofing | шлюз срезает клиентские `x-operator-*` и ставит свой |
| Чтение журнала мимо шлюза | Information Disclosure | нет SSR-данных, подпись обязательна |
| Повтор подписанного запроса (окно 5 мин) | Tampering | идемпотентность |
| Подчистка результата задним числом | Tampering, Repudiation | триггер, запрет после начала матча и расчёта, серверное время |
| Подмена коэффициента или ставки | Tampering | клиент их не передаёт |
| Гонка двух записей | Tampering | advisory lock, unique, триггер |
| SQL-инъекция через id | Tampering | только tagged `$queryRaw`, шаблон id `^[A-Za-z0-9_-]+$` |
| Утечка в публичные модели | Information Disclosure | гард изоляции |
| Владелец БД отключает триггер, `TRUNCATE` | Tampering | принятый остаточный риск, как у других таблиц |

## Sources

### Primary (HIGH confidence)
- Код репозитория, прочитанный в этой сессии (пути и строки указаны в тексте).
- Прогон `probe.mjs` на PostgreSQL 18.
- `apps/web/node_modules/next/dist/docs` (`use-search-params.md`, `route.md`).

### Secondary (MEDIUM confidence)
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Origin
- https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts
- https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

### Tertiary (LOW confidence)
- Пункты Assumptions Log.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, новых зависимостей нет.
- Architecture: HIGH для интеграционных точек; предлагаемые имена и схема это рекомендации.
- Pitfalls: HIGH, кроме пунктов с пометкой `[ASSUMED]`.

**Research date:** 2026-11-28
**Valid until:** 2026-12-28 (раньше, если изменятся расчётный конвейер, шлюз или гарды)
