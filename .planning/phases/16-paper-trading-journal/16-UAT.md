---
status: testing
phase: 16-paper-trading-journal
source: [16-VERIFICATION.md]
started: 2026-11-29T12:00:00Z
updated: 2026-11-29T12:00:00Z
---

## Current Test

number: 1
name: Миграция постоянной базы и журнал через шлюз
expected: |
  Миграция 20261128_phase16_paper_trades применена, журнал открывается с пометкой симуляции, запись и отмена проходят
awaiting: user response

## Tests

### 1. Свежая резервная копия до первого запуска стека с новым кодом, затем prisma migrate deploy, пересборка образов шлюза, web и api, перезапуск шлюза; открыть /internal/journal через шлюз
expected: Миграция 20261128_phase16_paper_trades применена, журнал открывается с пометкой симуляции, запись и отмена проходят
result: [pending]
note: 2026-11-29 ассистент по просьбе пользователя: копия backups/before-phase16-20261129-130304.dump, scripts/app-lifecycle.ps1 -Action Start; миграция применена, триггер есть, web и API отвечают 200, шлюз без пароля отвечает 401. Пользователь подтвердил: журнал через шлюз с паролем открылся (в приватной вкладке). Осталось: записать и отменить сделку.

### 2. На телефоне или в эмуляции раскрыть список квитанций с длинными названиями; пройти страницу в светлой, тёмной и forced-colors темах (truth 07-2)
expected: Пункты различимы, факты под полем показывают полный текст, линии и пунктиры кривых видны
result: [pending]

### 3. Принять или отклонить: отменённые и перенесённые матчи остаются в ожидании и занимают слот; нет постраничного вывода; нет CLV
expected: Явное решение по каждому пункту
result: [pending]

### 4. Принять или отклонить ужесточения планировщика: смена режима проходит полный отбор D-05; отказы FIXTURE_NOT_SCHEDULED, RECEIPT_NOT_SETTLEABLE, RECEIPT_DATA_UNAVAILABLE, TRADE_NOT_FOUND, TRADE_NOT_CORRECTABLE, TRADE_ALREADY_SUPERSEDED; x-operator-actor не пересылается
expected: Явное решение по каждому; отклонённое заводится как пробел
result: [pending]

### 5. Подтвердить или отклонить P-01..P-04, две изменённые строки интерфейса и принятые риски T-16-32..T-16-34, T-16-37, T-16-38
expected: Зафиксированное решение
result: [pending]

### 6. Разобрать четыре пункта edge probe JRN-01..JRN-04 и запреты уровня judgment
expected: Каждый отмечен как покрытый тестами или заведён как пробел
result: [pending]

### 7. Выполнить tests/e2e/journal-gateway.spec.ts и tests/e2e/methodology.spec.ts на release-стеке на текущем коде (truths 07-1, 07-3, 07-4, 07-6; фокус из 05-12 и 06-10)
expected: Все тесты проходят в обоих проектах; фокус и предвыбор квитанции ведут себя по описанию; запрос записи при предвыборе не отправляется
result: pass
source: автоматический прогон ассистента по просьбе пользователя, 2026-11-29, HEAD 09aacf6: pnpm build и playwright (playwright.phase06.config.ts, NEXT_DIST_DIR=.next-e2e) journal-gateway.spec.ts + methodology.spec.ts — 14 passed (desktop-chromium и mobile-chromium). Спецификация проверяет предвыбор и фокус на select и отсутствие записи по матчу до нажатия кнопки, переходы фокуса в панелях исправления.

### 8. Задержать ответ записи и проверить кнопки при успехе, отказе и обрыве сети (truth 05-5)
expected: Все мутации отключены на время запроса и включаются после него
result: [pending]

### 9. Решить по T-16-17 (повтор подписанного запроса) и WR-02 (встраивание во фрейм): исправлять или принять
expected: Зафиксированное решение
result: [pending]

### 10. После разрешённой отправки ветки проверить задание integration в CI
expected: Набор проходит и укладывается в предел задания
result: [pending]

## Summary

total: 10
passed: 1
issues: 0
pending: 9
skipped: 0
blocked: 0

## Gaps
