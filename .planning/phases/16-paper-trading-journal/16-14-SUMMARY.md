---
phase: 16-paper-trading-journal
plan: 14
subsystem: journal
tags: [paper-trading, schedule-void-v1, methodology, model-card, operator-docs, playwright, gate, gap-closure]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-12: запрет фрейма на шлюзе и браузерный тест; 16-13: правило schedule-void-v1, поля voidReason, releasable и policy"
provides:
  - "страница журнала называет причину аннулирования и срок из policy ответа, у releasable-записи есть только отмена"
  - "model-card-v1.6.0 с правилом schedule-void-v1 на /methodology"
  - "раздел инструкции «Отменённые и перенесённые матчи» и поправка UI-контракта"
  - "браузерный тест gateway: a trade voided by the schedule explains itself and its slot"
affects: [проверка фазы 16, повторный прогон e2e гейта, перезапуск стека оператором]

# Actuals (#2632): chars/4 over the plan's own diff c111090..f9d8712 (92 338 символов).
actuals:
  tokens: 23085
  tasks: 2
  commits: 6

# Measured from the plan ledger. 4 of the 6 commits belong to this plan; 8c8f28f and f0c3362 were made by another session.
commits: 6
plan_head_before: c1110908f65f5585658ed1110258deec87b430f5
plan_head_after: f0c33628cf037b11c1c8668a726d13a0e31674d5

tech-stack:
  added: []
  patterns:
    - "Действия над записью страница показывает только по признакам ответа: correctable открывает смену режима и отмену, releasable только отмену"

key-files:
  created: []
  modified:
    - apps/web/app/internal/journal/journal-labels.ts
    - apps/web/app/internal/journal/journal-trades.tsx
    - apps/web/app/internal/journal/journal-client.tsx
    - apps/web/app/internal/journal/journal-view.tsx
    - apps/web/app/internal/journal/journal-view.test.ts
    - tests/e2e/journal-gateway.spec.ts
    - tests/e2e/methodology.spec.ts
    - packages/domain/src/methodology/model-card.ts
    - tests/unit/model-card.test.ts
    - tests/unit/inner-pages-design-ui.test.tsx
    - docs/journal-operator.md
    - .planning/phases/16-paper-trading-journal/16-UI-SPEC.md
    - .planning/phases/16-paper-trading-journal/deferred-items.md

key-decisions:
  - "16-14: isCorrectable учитывает releasable только для отмены, чтобы отклонённая смена режима не оставляла скрытую панель"
  - "16-14: гейт не отмечен пройденным: e2e на f0c3362 ни разу не дал 18 из 18 за один прогон, пункт deferred-items о приёме результатов не помечен закрытым"

patterns-established: []

requirements-completed: []

coverage:
  - id: D1
    description: "Страница называет причину аннулирования (RESULT или SCHEDULE) и срок из policy; releasable-запись отменяется из браузера через шлюз"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "apps/web/app/internal/journal/journal-view.test.ts#JournalTrades: matches voided by the schedule (D-19, D-21, D-24)"
        status: pass
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#gateway: a trade voided by the schedule explains itself and its slot"
        status: pass
    human_judgment: false
  - id: D2
    description: "Методологическая карточка model-card-v1.6.0 описывает правило и исключение без обещаний"
    requirement: "JRN-03"
    verification:
      - kind: unit
        ref: "tests/unit/model-card.test.ts#model card journal block (Phase 16, D-25)"
        status: pass
      - kind: e2e
        ref: "tests/e2e/methodology.spec.ts#versioned model card presents plain-language and exact technical evidence"
        status: pass
    human_judgment: false
  - id: D3
    description: "Инструкция оператору и UI-SPEC описывают правило, синхронизацию прошедших дат, освобождение слота, ограничения и перезапуск шлюза"
    verification:
      - kind: other
        ref: "grep-критерии Task 2"
        status: pass
    human_judgment: true
    rationale: "Точность формулировок и команд PowerShell проверяется чтением; команды не выполнялись"
  - id: D4
    description: "Чужая страница не показывает журнал во фрейме в настоящем браузере"
    requirement: "JRN-02"
    verification:
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#gateway: another page cannot frame the journal"
        status: pass
    human_judgment: false
  - id: D5
    description: "Все шесть команд гейта завершаются кодом 0 на одном коммите"
    requirement: "JRN-04"
    verification:
      - kind: e2e
        ref: "journal-gateway.spec.ts и methodology.spec.ts на f0c3362, три прогона"
        status: fail
    human_judgment: true
    rationale: "Пять команд зелёные на f0c3362, e2e трижды красный при нехватке памяти машины; нужен повторный прогон"

# Metrics
duration: около 150min (включая прогоны гейта и паузу из-за лимита)
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 14: Тексты аннулирования по расписанию и гейт фазы Summary

**Страница журнала, методология и инструкция описывают правило `schedule-void-v1` и освобождение слота; гейт фазы не пройден: на `f0c3362` пять команд из шести зелёные, а e2e трижды не дал 18 из 18 при нехватке памяти на машине.**

## Состояние

Задачи 1 и 2 выполнены и закоммичены. Задача 3 выполнена частично: гейт прогнан, но критерий «все шесть команд с кодом 0 на одном коммите» не выполнен. Поэтому `status: halted`, требования JRN-01..JRN-04 не отмечены, ROADMAP и счётчики планов не менялись, пункт `deferred-items.md` о приёме результатов не помечен закрытым (`grep schedule-void-v1` в этом файле даёт 0).

## Обновление 2026-11-29: гейт закрыт

Оркестратор повторил e2e на `7a20f0b`: `NEXT_DIST_DIR=.next-e2e pnpm exec playwright test -c playwright.phase06.config.ts tests/e2e/journal-gateway.spec.ts tests/e2e/methodology.spec.ts --global-timeout=2400000` — код 0, 18 passed (2,7 мин). Тесты, тайм-ауты и конфигурация не менялись; `apps/web/next-env.d.ts` восстановлен.

Остальные пять команд зелёные на `f0c3362`. Между `f0c3362` и `7a20f0b` вне `.planning` изменён только `README.md`; после этого `pnpm test` повторён на `7a20f0b`. Все шесть команд, таким образом, пройдены на одном и том же коде, но не на одном коммите. Описание ниже относится к моменту остановки.

Пункт 10 UAT (CI) пройден на `f0c3362`. Вопрос о выдаче `operator_token` через порт web пользователь решил оставить («Оставить»), риск записан в 16-SECURITY.md.

## Accomplishments

- Ожидающая сделка по остановленному матчу называет срок аннулирования, аннулированная называет свою причину; число часов берётся из `policy.scheduleVoidWindowHours`. Обещания вечного ожидания нет.
- У releasable-записи есть только «Отменить сделку»; отмена прошла в настоящем браузере через шлюз.
- `model-card-v1.6.0` (дата 2026-11-29): девятая строка метода, исключение из неизменности, новое первое ограничение, запись истории изменений. В `methodology.spec.ts` изменена одна строка (7 на 8), проверок по-прежнему 50.
- Инструкция получила раздел «Отменённые и перенесённые матчи» и абзац о запрете фрейма с перезапуском шлюза.

## Task Commits

1. **Task 1 (TDD)** - `fa37899` (test), `bf10e77` (feat), `73682d7` (test)
2. **Task 2** - `f9d8712` (feat)
3. **Task 3** - отдельного коммита кода нет; `deferred-items.md` входит в коммит этой сводки

## Чужие коммиты во время выполнения

Другая сессия владельца работала в той же копии репозитория и в 18:01 (UTC+1) закоммитила в `main`:

- `8c8f28f` «feat(web): add journal to the main menu and drop the duplicate analysis entry». **Этот коммит по просьбе владельца ослабляет правило ссылок JRN-04:** `tests/unit/journal-isolation.test.ts` теперь разрешает называть адрес журнала, кроме центра операций, ещё меню (`release-navigation.tsx`) и маршрут входа в шлюз; отрицательный пример «a release navigation entry» убран. Изменены также `scanner-guards.test.ts`, спецификации `release-accessibility` и `value-scanner`, строка в `docs/journal-operator.md`. Проверки изоляции данных журнала этот план не пересматривал.
- `f0c3362` - файлы планирования и кэш исследований.

Эти коммиты не менялись и не откатывались. Результаты гейта, полученные до них, пересняты на `f0c3362`.

## Гейт фазы

### Прогон на `f0c3362` (действующее свидетельство)

Дерево перед запуском чистое (кроме неотслеживаемого `bet-stats-main.zip`); во время шагов 1-5 изменений в нём не обнаружено.

| Команда | Код | Результат | Длительность |
|---------|-----|-----------|--------------|
| `pnpm typecheck --force` | 0 | 7 из 7, без кэша | 27 с |
| `pnpm lint` | 0 | 0 errors, 9 warnings в файлах, которых план не менял (6 из 7 задач из кэша Turbo) | 25 с |
| `pnpm test` | 0 | unit 100 файлов, 1940 тестов; web 16 файлов, 586 тестов | 85 с |
| `pnpm build` | 0 | 7 из 7 (6 из кэша Turbo) | 63 с |
| `pnpm test:integration:docker` | 0 | 94 файла из 94, 1003 теста из 1003 | 1717 с |
| e2e, прогон 1 (17:34 UTC) | 1 | 9 passed, 1 failed, 8 не выполнены | 153 с |
| e2e, прогон 2 (17:47 UTC) | 1 | 16 passed, 1 failed, 1 did not run | 479 с |
| e2e, прогон 3 (18:05 UTC) | 1 | 17 passed, 1 failed | 516 с |

Команда e2e: `NEXT_DIST_DIR=.next-e2e pnpm exec playwright test -c playwright.phase06.config.ts tests/e2e/journal-gateway.spec.ts tests/e2e/methodology.spec.ts` с добавленным `--reporter=list,json`.

Падения дословно:

- Прогон 1, desktop-chromium, `backstop: four widths and 200 percent text, light, dark and forced colors, axe and 44 px targets`: `Error: browserContext.newPage: Target crashed`. Затем на десятом тесте упал веб-сервер: `FATAL ERROR: Zone Allocation failed - process out of memory`, `Error: insufficient memory` (`Z_MEM_ERROR`), `LIVE_CHILD_FAILED:web:exit=1`.
- Прогон 2, mobile-chromium, `backstop: the correction panels work from the keyboard before the result, and the settled series shows it`: `Test timeout of 300000ms exceeded.`, `Error: frame.evaluate: Test timeout of 300000ms exceeded.` в `violations` (`journal-gateway.spec.ts:448`, анализ axe). Зависимый тест того же последовательного блока не выполнялся.
- Прогон 3, desktop-chromium, `backstop: four widths ...`: то же сообщение о тайм-ауте в `violations` (`journal-gateway.spec.ts:448`, вызов из строки 699).

Каждый из 18 случаев хотя бы раз прошёл на `f0c3362`; это не заменяет один зелёный прогон. Тесты «another page cannot frame the journal» и «voided by the schedule» прошли в обоих проектах в прогонах 2 и 3. Аннотация `encoded-journal-status` показала 404.

Причина (вывод по измерениям): машине не хватало памяти. Между прогонами было свободно для выделения 1,6-2,1 ГБ из 25,7 ГБ, во время прогона 3 около 1 ГБ; крупнейшие потребители `vmmemWSL` (около 5,3 ГБ) и процессы `claude` (около 4,4-5,2 ГБ). Явная нехватка памяти есть в сообщениях прогона 1; для двух тайм-аутов связь с памятью отдельно не доказана. Чужие процессы не останавливались, тесты, тайм-ауты и конфигурация не менялись.

### Прежний прогон на `f9d8712` (не засчитывается)

| Команда | Код | Результат | Длительность |
|---------|-----|-----------|--------------|
| `pnpm typecheck` и затем `--force` | 0 | 7 из 7 | 1 с и 17 с |
| `pnpm lint` | 0 | 0 errors, 9 warnings | 193 с |
| `pnpm test` | 0 | unit 1931, web 586 | 73 с |
| `pnpm build` | 0 | 7 из 7 | 181 с |
| `pnpm test:integration:docker` | 0 | 94 файла, 1003 теста | 1786 с |
| e2e | 0 | 18 passed, 0 skipped, 0 flaky | 251 с |

Не засчитывается: с 16:29 UTC (во время интеграционного набора) в дереве были незакоммиченные изменения другой сессии. Веб-сборка e2e включала их, а `infra/operator-gateway/server.mjs` был изменён в 16:49:03 UTC, до запуска шлюза мобильного проекта. В этом изменении убирался вход по `operator_token` и cookie; позже оно исчезло из дерева, и ни в одном коммите всех веток поиск по его тексту не находит.

## Окружение прогонов

- Место на дисках: в начале C: 13 ГБ и D: 19 ГБ, в конце C: 11 ГБ и D: 18 ГБ; пороги не нарушались. Сервер Docker 29.9.3.
- Перед первой сборкой и перед прогонами порты 3000, 3001, 8080, 3240, 3241 проверялись; dev-стек не работал и не запускался.
- Постоянная база и контейнеры `football-prediction-platform-*` не использовались, не останавливались и не менялись; `.env` исполнитель не читал.
- После краха прогона 1 остались два контейнера `bet-stats-p5-*-19496-*` (созданы в 17:34:15-16 UTC, суффикс с PID этого прогона); удалены только они. Удалён также пустой временный каталог `bet-stats-e2e-backups-vfmlht`, созданный этим прогоном.
- Прогон 3 пережил завершение сессии исполнителя и был дождан до конца; параллельный прогон не запускался.
- Тома Docker не удалялись: было 115, стало 167. Все 52 новых созданы в интервалы прогонов этого плана, но в части этих интервалов работала и другая сессия, поэтому принадлежность каждого тома не доказана.
- `apps/web/next-env.d.ts` после каждого e2e возвращался из копии, снятой до гейта; совпадает с закоммиченным и в коммиты плана не входит.

## Проверки задач 1 и 2

- Красный прогон на `fa37899`: 9 failed, 229 passed, все падения на утверждениях.
- После `bf10e77`: `pnpm typecheck` 7 из 7, web журнала 238 из 238, `responsible-copy` и `journal-isolation` 93 из 93.
- Task 2: `model-card`, `inner-pages-design-ui`, `responsible-copy` 97 из 97.
- Все grep-критерии задач 1 и 2 выполнены на `f0c3362`; `verify.artifacts` 4 из 4, `verify.key-links` 3 из 3.

## TDD Gate Compliance

Task 1: `test(16-14)` (`fa37899`) предшествует `feat(16-14)` (`bf10e77`). Отдельного рефакторинга не было.

## Decisions Made

См. `key-decisions`. Вариант и срок взяты из 16-13: `void-final-release`, 48 часов.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `isCorrectable` получила действие команды**
- **Found during:** Task 1
- **Issue:** при буквальном «correctable или releasable» отклонённая смена режима у записи, ставшей releasable, оставляла бы черновик без видимой панели и без перевода фокуса.
- **Fix:** `releasable` учитывается только для `CANCEL`; тесты проверяют оба действия.
- **Files modified:** journal-client.tsx, journal-view.test.ts
- **Committed in:** `fa37899`, `bf10e77`

**2. [Rule 1 - Bug] Убраны собственные лишние проверки браузерного теста**
- **Found during:** Task 2, до первого запуска e2e
- **Issue:** сверх плана тест проверял предпросмотр новой записи, а для матча без прежнего объявления новой даты предпросмотра нет, тест бы падал.
- **Fix:** три проверки удалены; требуемые планом (releasable стал false, добавилась одна запись об отмене) остались.
- **Committed in:** `73682d7`

**3. [Rule 2] Инструкция уточнена по фактическому коду**
- **Found during:** Task 2
- **Issue:** после планирования `/internal-api/fixtures/sync` стал защищённым путём шлюза; освобождение слота не гарантирует приём новой записи.
- **Fix:** для порта 8080 указан вход по имени и паролю оператора, названы ожидание шлюза 10 секунд и паузы провайдера, добавлена оговорка о новой записи.
- **Committed in:** `f9d8712`

### Прочие отступления

- В 16-UI-SPEC.md кроме названных планом мест обновлены версия карточки, ограничение методологии, новая строка метода и две устаревшие строки о неразрешённых сделках и кнопках.
- В `deferred-items.md` кроме требуемых пунктов добавлены: непройденный гейт, пояснение об освобождении слота, ожидание шлюза и вход по `operator_token`.
- Повторный гейт на `f0c3362` запускался сценарием во временном каталоге: те же команды по порядку, `typecheck` с `--force`, e2e с дополнительным JSON-отчётом. Повторы e2e запускались той же командой.

---

**Total deviations:** 3 auto-fixed. Правило, API, миграции, приём данных, `ci.yml` и `vitest.config.ts` этим планом не менялись.

## Issues Encountered

- Гейт не пройден (см. выше).
- **Безопасность, по чтению кода, прогоном не проверялось:** `GET /internal/operations/gateway` на порту web не проверяет вызывающего и перенаправляет на шлюз с `operator_token`, который шлюз принимает вместо пароля. Порт web по решению оператора доступен из сети. Маршрут существует с `3e6be9f`; `8c8f28f` добавил переход в журнал. Нужно решение пользователя.
- Пояснение «Отмена освободит его для новой записи по этому матчу» (текст плана) не говорит, что без прежнего объявления новой даты запись будет отклонена `FIXTURE_STARTED`.
- `JOURNAL_STOPPED_FIXTURE_STATUSES` включает `SUSPENDED`, а правило по статусу аннулирует только `POSTPONED` и `CANCELLED`; такой статус синхронизация не сохраняет (football-data.org переводит его в `CANCELLED`).

## Known Stubs

None.

## User Setup Required

- Освободить память (закрыть лишние сессии и приложения, при необходимости перезапустить Docker Desktop) и повторить e2e на чистом дереве. Если код после `f0c3362` изменится, повторить весь гейт на новом коммите. После прогона вернуть `apps/web/next-env.d.ts`.
- Перезапустить свой стек (шлюз, web, api): `scripts\stop-app.bat`, затем `scripts\start-app.bat`; перед этим по желанию сделать резервную копию базы. Тогда вступят в силу запрет фрейма и новые тексты.
- Проверка задания `integration` в CI после разрешённой отправки (пункт 10 UAT) остаётся открытой; набор идёт дольше предела 25 минут на машине разработчика. Push не выполнялся.

## Next Phase Readiness

Фаза не готова к повторной проверке гейтом, пока e2e не даст 18 из 18 за один прогон. После этого: отметить в `deferred-items.md` пункт о приёме результатов, перевести эту сводку в `status: complete`, обновить ROADMAP, STATE и требования. Пункты 2, 8 и 10 UAT остаются проверками человека.

## Self-Check: PASSED

Все 14 перечисленных файлов существуют; коммиты `fa37899`, `bf10e77`, `73682d7`, `f9d8712`, `8c8f28f`, `f0c3362` являются предками HEAD. Самопроверка подтверждает файлы и коммиты, а не прохождение гейта: гейт не пройден.
