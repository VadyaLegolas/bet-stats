---
phase: 16
review: 16-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: open
    title: "После переноса начала матча начавшаяся сделка снова становится изменяемой"
  - id: WR-02
    severity: warning
    disposition: open
    title: "Проверка источника обходится кликджекингом, страницы оператора можно встроить во фрейм"
  - id: IN-01
    severity: info
    disposition: open
    title: "Пропущен пробел в тексте об ответственном использовании"
  - id: IN-02
    severity: info
    disposition: open
    title: "Текст отказа `RECEIPT_NOT_SETTLEABLE` может советовать действие, которое не поможет"
  - id: IN-03
    severity: info
    disposition: open
    title: "Тексты состояний серии неточны в части случаев"
  - id: IN-04
    severity: info
    disposition: open
    title: "`PaperTrade` не защищена от `TRUNCATE`"
  - id: IN-05
    severity: info
    disposition: open
    title: "Учебное восстановление не сверяет новую незаменимую таблицу"
  - id: IN-06
    severity: info
    disposition: open
    title: "Проверка источника не сравнивает схему"
  - id: IN-07
    severity: info
    disposition: open
    title: "Бюджет транзакции записи больше тайм-аута прокси"
  - id: IN-08
    severity: info
    disposition: open
    title: "Мёртвый код, дублирование и неточный комментарий"
  - id: IN-09
    severity: info
    disposition: open
    title: "Журнал отдаёт беттинговую аналитику без регионального и возрастного гейта"
open: 11
total: 11
recorded: 2026-11-29T05:35:42.432Z
---

# Phase 16: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | open | - |
| WR-02 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| IN-04 | info | open | - |
| IN-05 | info | open | - |
| IN-06 | info | open | - |
| IN-07 | info | open | - |
| IN-08 | info | open | - |
| IN-09 | info | open | - |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
