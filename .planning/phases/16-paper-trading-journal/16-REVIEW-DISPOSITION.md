---
phase: 16
review: 16-REVIEW.md
titles: json
findings:
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "Инструкция называет действующим уже исправленный дефект шлюза"
  - id: WR-04
    severity: warning
    disposition: deferred
    title: "Защита порта web от чужих сайтов обходится фреймом и подменой DNS"
  - id: WR-05
    severity: warning
    disposition: fixed
    title: "Подсказка освобождения слота обещает новую запись, которую сервер обычно отклонит"
  - id: WR-07
    severity: warning
    disposition: skipped
    title: "Переход на шлюз отправляет `operator_token` на любое имя из заголовка `Host`"
  - id: IN-01
    severity: info
    disposition: fixed
    title: "Пропущен пробел в тексте об ответственном использовании"
  - id: IN-02
    severity: info
    disposition: fixed
    title: "Текст отказа `RECEIPT_NOT_SETTLEABLE` может советовать действие, которое не поможет"
  - id: IN-03
    severity: info
    disposition: fixed
    title: "Тексты состояний серии неточны в части случаев"
  - id: IN-04
    severity: info
    disposition: deferred
    title: "`PaperTrade` не защищена от `TRUNCATE`"
  - id: IN-05
    severity: info
    disposition: deferred
    title: "Учебное восстановление не сверяет новую незаменимую таблицу"
  - id: IN-06
    severity: info
    disposition: deferred
    title: "Проверка источника не сравнивает схему"
  - id: IN-07
    severity: info
    disposition: fixed
    title: "Бюджет транзакции записи больше тайм-аута прокси"
  - id: IN-08
    severity: info
    disposition: fixed
    title: "Мёртвый код, дублирование и неточный комментарий"
  - id: IN-09
    severity: info
    disposition: skipped
    title: "Журнал отдаёт беттинговую аналитику без регионального и возрастного гейта"
  - id: IN-10
    severity: info
    disposition: fixed
    title: "Порядок действий при переносе в инструкции неполон"
  - id: IN-11
    severity: info
    disposition: fixed
    title: "Тексты интерфейса не отражают прежнее время начала"
  - id: IN-12
    severity: info
    disposition: deferred
    title: "Неточный комментарий об отмене и дублированный SQL истории расписания"
  - id: IN-13
    severity: info
    disposition: fixed
    title: "Проверка решений сверки не учитывает уже заменённые решения и закрытые случаи"
  - id: IN-14
    severity: info
    disposition: fixed
    title: "Список «остановленных» статусов в web расходится с доменным"
  - id: IN-15
    severity: info
    disposition: fixed
    title: "Инструкция обещает вход без пароля там, где токен не выдаётся"
  - id: IN-16
    severity: info
    disposition: fixed
    title: "Статусы дополнительного времени и серии пенальти по-прежнему роняют синхронизацию лиги"
  - id: CR-01
    severity: critical
    disposition: fixed
    title: "Пункты меню «Журнал» и «Операции» перенаправляют на адрес прослушивания Next вместо адреса браузера"
  - id: WR-06
    severity: warning
    disposition: fixed
    title: "Обещание об аннулировании присуждённых и приостановленных матчей не выполняется, а синхронизация окна может падать целиком"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "Проверка источника обходится кликджекингом, страницы оператора можно встроить во фрейм"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "После переноса начала матча начавшаяся сделка снова становится изменяемой"
open: 0
total: 24
recorded: 2026-12-05T15:00:00.000Z
---

# Phase 16: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-03 | warning | fixed | quick 261205-p16: строка инструкции исправлена |
| WR-04 | warning | deferred | quick 261205-p16: фрейм на порту web запрещён заголовками; подмена DNS не закрыта, список разрешённых имён связан с принятым риском WR-07 |
| WR-05 | warning | fixed | подсказка 4646967, панель отмены 52e1146 (quick 261130-c4p) |
| WR-07 | warning | skipped | риск принят пользователем 2026-11-30 («Ничего, принять»), 16-SECURITY.md R-16-07 |
| IN-01 | info | fixed | quick 261205-p16 |
| IN-02 | info | fixed | quick 261205-p16 |
| IN-03 | info | fixed | quick 261205-p16 |
| IN-04 | info | deferred | quick 261205-p16: нужна новая миграция постоянной базы, а построчный запрет TRUNCATE затронул бы очистку тестовых баз через CASCADE |
| IN-05 | info | deferred | quick 261205-p16: правило изоляции (D-23, journal-isolation.test.ts) разрешает обращаться к PaperTrade только модулю журнала; нужно решение об исключении |
| IN-06 | info | deferred | до появления TLS |
| IN-07 | info | fixed | quick 261205-p16: ожидание 2 с и выполнение 6 с |
| IN-08 | info | fixed | quick 261205-p16 |
| IN-09 | info | skipped | осознанное исключение по решению пользователя 2026-12-05, 16-SECURITY.md R-16-09 |
| IN-10 | info | fixed | quick 261205-p16 |
| IN-11 | info | fixed | quick 261205-p16 |
| IN-12 | info | deferred | quick 261205-p16: комментарий исправлен; общий фрагмент SQL не выделялся |
| IN-13 | info | fixed | quick 261205-p16 |
| IN-14 | info | fixed | quick 261205-p16 |
| IN-15 | info | fixed | quick 261205-p16 |
| IN-16 | info | fixed | quick 261205-p16 |
| CR-01 | critical | fixed | quick 261129-t90 (fd138b0); повторное ревью 2026-11-29 |
| WR-06 | warning | fixed | 74c9f6d; повторное ревью 2026-11-29; статусы дополнительного времени вынесены в IN-16 |
| WR-02 | warning | fixed | план 16-12; повторное ревью 2026-11-29 |
| WR-01 | warning | fixed | закрыто прежним ревью (планы 16-10, 16-11) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
