---
phase: 16-paper-trading-journal
plan: 12
subsystem: security
tags: [operator-gateway, clickjacking, x-frame-options, csp, frame-ancestors, vitest, playwright, gap-closure]

# Dependency graph
requires:
  - phase: 16-paper-trading-journal
    provides: "16-01, 16-03: защищённые префиксы журнала, подпись и проверка same-origin на шлюзе и web-прокси"
provides:
  - "чистая функция withFrameProtection в infra/operator-gateway/security.mjs"
  - "X-Frame-Options DENY и frame-ancestors 'none' на всех ответах обработчика обычных HTTP-запросов шлюза"
  - "тесты frame: на настоящем процессе шлюза и браузерный тест gateway: another page cannot frame the journal (ещё не запускался)"
affects: [16-14 гейт фазы, проверка фазы 16, перезапуск шлюза оператором]

# Actuals (#2632): chars/4 over the diff bce4b7e..b9b554d (16 984 символа).
actuals:
  tokens: 4246
  tasks: 2
  commits: 3

# Measured from the plan ledger.
commits: 3
plan_head_before: bce4b7e7b7a0e3b7d79b65247721ed0b8dcabb20
plan_head_after: b9b554d3bbaf10e697601a43dcf526f14f53713f

tech-stack:
  added: []
  patterns:
    - "Заголовки защиты выставляются в начале обработчика и повторно накладываются на ретранслируемые заголовки upstream"

key-files:
  created: []
  modified:
    - infra/operator-gateway/security.mjs
    - infra/operator-gateway/server.mjs
    - tests/unit/operator-gateway.test.ts
    - tests/integration/operator-gateway.test.ts
    - tests/e2e/journal-gateway.spec.ts

key-decisions:
  - "P-05: заголовки запрета фрейма ставятся на все ответы обработчика обычных HTTP-запросов, а не только на защищённые пути (шире буквы WR-02); основание: шлюз и Next по-разному классифицируют путь с процентным кодированием; обратимо одним условием"
  - "P-06: второй слой в headers() Next не добавлен: прямое обращение к web без шлюза не даёт ни данных журнала, ни записи, так как нет подписи"

patterns-established: []

requirements-completed: [JRN-01, JRN-03]

coverage:
  - id: D1
    description: "Ответы обработчика обычных HTTP-запросов шлюза (upstream, 400, 401, 302, 502, 504, публичные и кодированные пути) несут X-Frame-Options DENY и frame-ancestors 'none'; политика upstream сохраняется, ослабить защиту она не может"
    requirement: "JRN-01"
    verification:
      - kind: unit
        ref: "tests/unit/operator-gateway.test.ts#operator gateway frame protection headers"
        status: pass
      - kind: integration
        ref: "tests/integration/operator-gateway.test.ts#operator gateway frame boundary"
        status: pass
    human_judgment: false
  - id: D2
    description: "Страница другого источника не показывает журнал во фрейме в настоящем браузере на release-стеке"
    requirement: "JRN-03"
    verification:
      - kind: e2e
        ref: "tests/e2e/journal-gateway.spec.ts#gateway: another page cannot frame the journal"
        status: unknown
    human_judgment: true
    rationale: "Спецификация написана, но не запускалась: ей нужны сборка и release-стек, их выполняет план 16-14"
  - id: D3
    description: "Защищённые префиксы, аутентификация, подпись, штамп x-operator-gateway-host и ретрансляция WebSocket не изменены"
    verification:
      - kind: integration
        ref: "tests/integration/operator-gateway.test.ts (прежние 32 теста без изменения проверок)"
        status: pass
      - kind: unit
        ref: "pnpm exec vitest run --project unit tests/unit/operator-gateway.test.ts tests/unit/journal-isolation.test.ts"
        status: pass
    human_judgment: false

# Metrics
duration: 10min
completed: 2026-11-29
status: complete
---

# Phase 16 Plan 12: запрет встраивания страниц операторского шлюза во фрейм Summary

**Каждый ответ HTTP-обработчика операторского шлюза теперь несёт `X-Frame-Options: DENY` и отдельную политику `frame-ancestors 'none'`, включая собственные 400, 401, 302, 502, 504 и ретранслированные ответы upstream (WR-02, пункт 9 UAT).**

## Performance

- **Duration:** около 10 мин (от начала исполнения фазы в STATE, 2026-11-29T15:15:44Z, до записи сводки)
- **Completed:** 2026-11-29T15:26Z
- **Tasks:** 2 из 2
- **Files modified:** 5

## Accomplishments

- `withFrameProtection(headers)`: возвращает новый объект, заменяет `x-frame-options` на `DENY`, дописывает `frame-ancestors 'none'` к политике upstream (строке или массиву), входной объект не меняет.
- `server.mjs`: заголовки выставляются до разбора цели запроса и накладываются на заголовки upstream в `writeHead`. Обработчик `upgrade`, `protectedPrefixes`, аутентификация, подпись и штампы не менялись.
- Группа `operator gateway frame boundary`: 9 тестов на настоящем процессе шлюза (8 строк с `frame:`, одна из них `it.each` на два варианта пути).
- Браузерный тест `gateway: another page cannot frame the journal` с положительным контрольным фреймом; `--list` видит его в обоих проектах (desktop-chromium и mobile-chromium).

## Task Commits

1. **Task 1 (tracer, TDD)**
   - `3b47c06` (test): красные unit-тесты и трассирующий интеграционный тест
   - `164804d` (feat): функция и её применение в шлюзе
2. **Task 2** - `b9b554d` (test): все виды ответов, варианты пути, браузерный тест

## Проверки

### Красный прогон до изменения кода (Task 1)

- Unit `tests/unit/operator-gateway.test.ts`: код 1, 6 новых тестов упали с `TypeError: withFrameProtection is not a function` (функции ещё не было, это не падение на проверке), 23 прежних зелёные.
- Интеграция `tests/integration/operator-gateway.test.ts`: код 1, из 33 тестов упал один, `frame: serves the journal page through the gateway with framing denied`, на проверке `expected null to be 'DENY'`; 32 прежних зелёные.
- `check tdd-red-evidence` по этому отчёту: `RED_EVIDENCE_OK`, `target_test_failed`. Семантическая оценка: целевой тест выполнился и упал на проверке запланированного поведения. Запись доказательства была временной и удалена.

### Трассирующий гейт

После коммита `164804d` повторный прогон: unit 29 из 29, интеграция 33 из 33. Расширение начато после этого.

### Task 2: тесты зелёные с первого запуска

Поведение уже было реализовано в Task 1, поэтому `server.mjs` в Task 2 не менялся и красного прогона у новых тестов не было. Чтобы проверить, что они различают ошибки, `server.mjs` временно подменялся и затем восстанавливался из коммита:

| Вариант `server.mjs` | Упавшие тесты `frame:` из 9 |
|---|---|
| версия до плана (`8853551`) | 9 |
| ретрансляция upstream без защиты | 1 (перекрытие слабых заголовков upstream) |
| защита только на защищённых путях | 5 (401/302, 400, публичный путь, оба кодированных варианта) |

### Финальный прогон на `b9b554d`

| Команда | Результат |
|---|---|
| `pnpm exec vitest run --project integration tests/integration/operator-gateway.test.ts` | 41 из 41 |
| `pnpm exec vitest run --project unit tests/unit/operator-gateway.test.ts tests/unit/journal-isolation.test.ts` | 75 из 75 |

Критерии приёмки: `withFrameProtection` встречается в `security.mjs` 1 раз, в `server.mjs` 3 раза; в `security.mjs` относительно `8853551` 13 добавленных и 0 удалённых строк; строк с `frame:` 8; имя браузерного теста найдено 1 раз.

### Браузер

**Спецификация `journal-gateway.spec.ts` не запускалась** (сборка и release-стек, план 16-14).

Дополнительно, вне плана, проверен только способ наблюдения: временный скрипт вне репозитория, настоящий процесс шлюза, фиктивный upstream вместо Next, headless Chromium, эмуляции Desktop Chrome и Pixel 5. С новым шлюзом оба фрейма (обычный и `%6A`) оказались на `chrome-error://chromewebdata/` без заголовка журнала, контрольный фрейм загрузился. Со шлюзом из `8853551` те же фреймы показали заголовок «Журнал симуляции». Это не заменяет прогон спецификации: маршрутизация Next и сам тестовый файл так не проверялись.

## Decisions Made

- **P-05.** Заголовки стоят на всех ответах обработчика `createServer`, включая публичные пути. Это шире буквы WR-02. Следствие: через шлюз нельзя встроить и публичные страницы приложения.
- **P-06.** Второй слой в `headers()` Next не добавлялся.
- Ответы пути `upgrade` (WebSocket) и ответы, которые Node отдаёт до вызова обработчика, не менялись.
- Для кодированных вариантов `/internal/%6Aournal` и `/internal%2Fjournal` тесты проверяют только заголовки; статус не закреплён.

## Deviations from Plan

Кода вне плана нет. В браузерном тесте к требуемому планом добавлена одна проверка: заголовки проверяются и на отдельном запросе кодированного варианта (его статус, как задано, только записывается в `testInfo.annotations`).

## Issues Encountered

- При проверке перед правками порты 3000, 3001 и 8080 никто не слушал (работали только контейнеры postgres и redis), хотя в задании dev-стек назван запущенным. Процессы и контейнеры не запускались, не останавливались и не менялись.

## User Setup Required

Уже запущенный или ранее собранный шлюз получит заголовки только после действий пользователя: перезапуск процесса шлюза, а для контейнерного варианта (`infra/docker-compose.operator.yml`) пересборка образа. Инструкцию оператору оформляет план 16-14 (T-16-43).

## Next Phase Readiness

- Плану 16-14: прогнать `tests/e2e/journal-gateway.spec.ts` на release-стеке; если URL фрейма поведёт себя иначе, менять только способ наблюдения, сохранив положительный контроль и отсутствие заголовка журнала. Записать T-16-42 в `deferred-items.md`.
- Пробел 2 в `16-UAT.md` этим планом не переводился в закрытый: статус меняет проверка фазы.
- Слияние веток: `claude/pensive-mclaren-8dc748` и `claude/wizardly-euclid-8813c5` тоже меняют `security.mjs` и `tests/unit/operator-gateway.test.ts` (список `protectedPrefixes` и списки путей). Пробное `git merge-tree` с `b9b554d` для обеих прошло без конфликтов; ветки не менялись и не сливались. Если после этого плана они изменятся, проверить заново. После слияния новые защищённые префиксы тоже получат запрет фрейма, поскольку он не зависит от пути.

---
*Phase: 16-paper-trading-journal*
*Completed: 2026-11-29*

## Self-Check: PASSED

Пять изменённых файлов и эта сводка на месте; коммиты `3b47c06`, `164804d`, `b9b554d` являются предками HEAD. Заглушек (TODO, FIXME, placeholder) в изменённых файлах шлюза не найдено; новых поверхностей вне модели угроз плана нет.
