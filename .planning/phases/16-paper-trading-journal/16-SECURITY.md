---
phase: "16"
slug: "paper-trading-journal"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-11-29"
---

# Phase 16 — Security

> Контракт по угрозам фазы. Реестр составлен во время планирования; проверка уровня L1 (наличие защитных мер в коде поиском по тексту), без отдельного аудитора.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Браузер → операторский шлюз | Basic-аутентификация, подпись запроса, штамп хоста | команды записи и исправления |
| Web-прокси → API | HMAC-подпись и `OperatorGuard` | журнал сделок (только оператору) |
| API → PostgreSQL | триггеры append-only и ограничения таблицы `PaperTrade` | неизменяемые записи |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-16-01 | Spoofing | POST журнала, CSRF | high | mitigate | `isSameOriginMutation` в `route.ts` | closed |
| T-16-02 | Spoofing | `x-operator-gateway-host` | high | mitigate | `security.mjs`, `server.mjs` срезают и заменяют | closed |
| T-16-03 | Information disclosure | чтение мимо шлюза | high | mitigate | 404 в прокси, в `page.tsx` нет серверного чтения | closed |
| T-16-04 | Elevation of privilege | `/internal/journal` в API | high | mitigate | `OperatorGuard` на контроллере | closed |
| T-16-05 | Tampering | изменение или удаление сделки | high | mitigate | триггер, `RESTRICT`, `mutation-rejection.test.ts` | closed |
| T-16-06 | Repudiation | запись задним числом | high | mitigate | триггер по `clock_timestamp`, `recordedAt` ставит база | closed |
| T-16-07 | Tampering | подмена коэффициента и ставки | high | mitigate | `parseJournalCommand` | closed |
| T-16-08 | Tampering | гонка за слот | medium | mitigate | advisory lock, уникальный индекс | closed |
| T-16-09 | Tampering | SQL-инъекция | high | mitigate | `JOURNAL_ID_PATTERN`; единственный `$executeRawUnsafe` — постоянный SQL блокировки со связанным параметром | closed |
| T-16-10 | Tampering | повреждённая квитанция | medium | mitigate | `RECEIPT_DATA_UNAVAILABLE` | closed |
| T-16-11 | Tampering | завышенная ставка | medium | mitigate | клон Decimal с `ROUND_DOWN` | closed |
| T-16-12 | Repudiation | устаревший расчёт | high | mitigate | статус от головной квитанции расчёта, тесты `NON_SCORED` | closed |
| T-16-13 | Spoofing | регрессия same-origin | high | mitigate | `route.test.ts`, тест настоящего шлюза | closed |
| T-16-14 | Information disclosure | доступ к `PaperTrade` извне | high | mitigate | `journal-isolation.test.ts` | closed |
| T-16-15 | Repudiation | тексты о деньгах и советах | medium | mitigate | копирайт-гард | closed |
| T-16-16 | Spoofing | CSRF на прежних операторских POST | medium | accept | вне объёма фазы, `deferred-items.md` | closed |
| T-16-17 | Tampering | повтор подписанного запроса | medium | mitigate | идемпотентность по слоту; **после отмены или смены режима повтор исходного запроса в пятиминутном окне добавляет новую сделку** | closed — accepted (R-16-04) |
| T-16-18 | Repudiation | исправление после начала матча | high | mitigate | `evaluateJournalCorrection` и триггер | closed |
| T-16-19 | Information disclosure | внутренние ошибки и CLV | medium | mitigate | типизированные коды, явные колонки | closed |
| T-16-20 | Denial of service | чтение без постраничности | low | accept | один оператор, таймаут прокси | closed |
| T-16-21 | Tampering | названия в разметке | medium | mitigate | экранирование React, `encodeURIComponent` | closed |
| T-16-22 | Spoofing | ссылка с `?receipt=` | low | mitigate | предвыбор не отправляет запись | closed |
| T-16-23 | Information disclosure | недоступность как пустой журнал | medium | mitigate | состояние «Недоступно» | closed |
| T-16-24 | Repudiation | скрытые исправления | medium | mitigate | полная история, тесты статусов | closed |
| T-16-25 | Tampering | исправление из старой вкладки | medium | mitigate | `correctable` с сервера и триггер | closed |
| T-16-26 | Elevation of privilege | старый образ шлюза | high | mitigate | `docs/journal-operator.md`, отказ прокси без подписи | closed |
| T-16-27 | Spoofing | CSRF на настоящем стеке | high | mitigate | `journal-gateway.spec.ts`, 403 | closed |
| T-16-28 | Tampering | дефект замороженной миграции | high | mitigate | `journal-schema.test.ts` | closed |
| T-16-SC | Tampering | установка пакетов | high | mitigate | зависимости не менялись (в `package.json` одна строка списка спецификаций) | closed |
| T-16-29 | Tampering | исправление после переноса начавшегося матча | high | mitigate | `kickoffAtRecord`, `isJournalTradeFrozen`, тесты `reschedule:` | closed |
| T-16-30 | Tampering | новая запись по старым коэффициентам после переноса | high | mitigate | `journalKickoffReached` в отборе | closed |
| T-16-31 | Tampering | нечитаемые поля истории расписания | medium | mitigate | два пути JSON, нечитаемое значение закрывает матч | closed |
| T-16-32 | Tampering | прямая SQL-вставка после переноса | medium | accept | нужна новая миграция; `deferred-items.md` | closed |
| T-16-33 | Tampering | ранний `lastUpdated` провайдера | medium | accept | названо в инструкции | closed |
| T-16-34 | Denial of service | матч закрыт после двух переносов | low | accept | отказ в сторону строгости | closed |
| T-16-35 | Repudiation | зелёный гейт ценой ослабления тестов | medium | mitigate | по одной строке в четырёх файлах, `vitest.config.ts` не менялся | closed |
| T-16-36 | Tampering | прогон задевает постоянную базу или диски | high | mitigate | одноразовые контейнеры и ворота Docker, отчёты 16-10 и 16-11 | closed |
| T-16-37 | Tampering | дедупликация payload скрывает возврат расписания | medium | accept | названо в инструкции | closed |
| T-16-38 | Tampering | потеря раннего свидетельства при пустом `sourceUpdatedAt` | medium | accept | названо в инструкции | closed |
| T-16-39 | Spoofing | кликджекинг через фрейм шлюза | high | mitigate | `withFrameProtection` в `security.mjs`, тесты `frame:` в `operator-gateway.test.ts`; с 261205-p16 заголовки ставит и web | closed |
| T-16-40 | Tampering | процентное кодирование пути | high | mitigate | заголовки не зависят от классификации пути; тест вариантов `%6A` и `%2F` | closed |
| T-16-41 | Tampering | заголовки upstream ослабляют защиту | medium | mitigate | `security.mjs`: `X-Frame-Options` заменяется, политика дописывается к upstream | closed |
| T-16-42 | Elevation of privilege | оболочка защищённой страницы по кодированному пути | low | accept | R-16-05 | closed — accepted |
| T-16-43 | Tampering | старый процесс шлюза без заголовков | medium | mitigate | `docs/journal-operator.md`: перезапуск или пересборка шлюза | closed |
| T-16-44 | Tampering | отмена под видом освобождения слота | high | mitigate | `isJournalSlotReleasable` и `evaluateJournalCorrection` в `admission.ts`, триггер `guard_paper_trade` | closed |
| T-16-45 | Tampering | ошибка провайдера аннулирует сыгранный матч | medium | accept | R-16-08 | closed — accepted |
| T-16-46 | Repudiation | выборочная синхронизация меняет аннулированные | medium | accept | R-16-06 | closed — accepted |
| T-16-47 | Tampering | нечитаемые моменты времени | low | mitigate | `isJournalTradeVoidedBySchedule`: сравнения через `isBefore` | closed |
| T-16-48 | Repudiation | показатели меняются без следа правила | medium | mitigate | `schedule-void-v1` в `policy.ts`, `voidReason` в строке ответа, методология | closed |
| T-16-49 | Information disclosure | соединение с `ResultVersion` | low | mitigate | явные колонки в `journal.repository.ts`; `clv-evaluation-only` и `journal-isolation` тесты | closed |
| T-16-50 | Repudiation | тексты расходятся с кодом | medium | mitigate | число часов из ответа API и `JOURNAL_SCHEDULE_VOID_RULE` в `model-card.ts` | closed |
| T-16-51 | Tampering | освобождение слота из старой вкладки | medium | mitigate | признак `releasable` от сервера, повторная проверка в `admission.ts` | closed |
| T-16-52 | Repudiation | денежные глаголы, советы, обещания | medium | mitigate | `responsible-copy.test.ts` по поверхности журнала и методологии | closed |
| T-16-53 | Tampering | гейт задевает постоянную базу и процессы | high | mitigate | `playwright.phase06.config.ts` на порту 3240, одноразовые контейнеры; соблюдение ворот взято из отчётов плана | closed |
| T-16-54 | Repudiation | зелёный гейт ценой ослабления тестов | medium | mitigate | по отчёту 16-14; поиск коммитов 16-14 в `vitest.config.ts` и `ci.yml` пуст | closed |

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| R-16-01 | T-16-16 | CSRF на прежних операторских POST решается отдельной задачей | план фазы; пользователь отдельно не подтверждал | 2026-11-28 |
| R-16-02 | T-16-20 | постраничность не нужна одному оператору | план фазы; пользователь отдельно не подтверждал | 2026-11-28 |
| R-16-03 | T-16-32, T-16-33, T-16-34, T-16-37, T-16-38 | ограничения правил переноса матча (план 16-10) | план фазы; пользователь подтвердил в UAT (пункт 5), T-16-32 — исключением по триггеру | 2026-11-29 |
| R-16-04 | T-16-17 | повтор подписанного запроса в пятиминутном окне; риск для локальной симуляции мал, до начала матча лишнюю сделку можно отменить | пользователь (UAT, пункт 9) | 2026-11-29 |
| R-16-05 | T-16-42 | кодированный путь мог бы отдавать оболочку защищённой страницы без пароля (без данных); по отчёту 16-14, в e2e такой путь ответил 404 | пользователь (UAT, пункт 14) | 2026-11-29 |
| R-16-06 | T-16-46 | выборочный запуск синхронизации влияет на то, какие сделки аннулированы; исход берётся только у провайдера | пользователь (UAT, пункт 14) | 2026-11-29 |
| R-16-07 | вне реестра (ревью WR-07) | маршрут `/internal/operations/gateway` отправляет `operator_token` на любое имя из заголовка `Host`; при подмене DNS пропуск или операторский доступ может получить внешний сайт (локальный запуск; по чтению кода, прогоном не проверялось) | пользователь («Ничего, принять») | 2026-11-30 |
| R-16-08 | T-16-45 | нужна ошибка провайдера вместе с незагруженным результатом; без отмены результат в срок рассчитывает сделку обратно | план 16-13; отдельное подтверждение пользователя в записях UAT не названо | 2026-11-29 |
| R-16-09 | вне реестра (ревью IN-09) | чтение журнала защищено только `OperatorGuard`, без регионального и возрастного гейта: это операторский раздел с симуляцией, из публичных разделов ссылок на записи нет. При открытом порте 3000 операторский доступ получает любой в доверенной сети (см. принятый риск ниже), и гейта там тоже нет | пользователь («давай IN-09», по рекомендации записать исключение) | 2026-12-05 |

T-16-17 принят пользователем 2026-11-29. Вне реестра остаётся WR-02 (встраивание во фрейм): пользователь решил исправить.

**Принятый риск вне реестра фазы (2026-11-29, решение пользователя «Оставить»).** Маршрут `/internal/operations/gateway` на порту web не проверяет вызывающего и перенаправляет на шлюз с `operator_token`, который шлюз принимает вместо пароля. Порт web по решению пользователя доступен из сети, поэтому любой в этой сети получает операторский доступ, включая журнал, без пароля. Это ослабляет меры T-16-03 и T-16-04 в развёртывании с открытым портом web. После quick 261129-t90 переход строится на адрес, по которому открыт сайт, поэтому с других устройств сети пропуск действительно доходит до их браузера (проверено запросами по сетевым адресам этого компьютера).

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-11-29 | 29 | 28 | 1 | оркестратор execute-phase (L1) |
| 2026-11-29 | 39 | 38 | 1 | оркестратор после планов 16-10 и 16-11 (L1) |
| 2026-11-29 | 39 | 39 | 0 | решение пользователя по T-16-17 |
| 2026-12-05 | 55 | 55 | 0 | quick 261205-p16: добавлены T-16-39..54, проверка L1 поиском по коду |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-11-29 (открытых угроз реестра нет)
