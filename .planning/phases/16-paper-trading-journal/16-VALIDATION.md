---
phase: "16"
slug: "paper-trading-journal"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-11-28"
---

# Phase 16 — Validation Strategy

> Контракт проверки обратной связи во время исполнения. Карта «требование → тест» берётся из `16-RESEARCH.md`, раздел «Validation Architecture».

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 4.1.11 (проекты `unit`, `integration`), web Vitest, Playwright 1.62.1 |
| **Config file** | `vitest.config.ts`, `apps/web/vitest.config.ts` (только `*.test.ts`) |
| **Quick run command** | `pnpm exec vitest run --project unit tests/unit/journal-kelly.test.ts` |
| **Full suite command** | `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration:docker && pnpm build` |
| **Estimated runtime** | unit-файл до 30 секунд; полный интеграционный набор около 30 минут |

---

## Sampling Rate

- **After every task commit:** соответствующий unit-файл
- **After every plan wave:** `pnpm typecheck && pnpm lint && pnpm test` плюс интеграционные файлы волны
- **Before `/gsd-verify-work`:** полный набор зелёный; `tests/e2e/methodology.spec.ts` запустить локально
- **Max feedback latency:** 30 секунд для unit

---

## Per-Task Verification Map

Команды по задачам записаны в `<automated>` каждого PLAN.md. Карта по требованиям:

| Requirement | Plans | Test files | Status |
|-------------|-------|------------|--------|
| JRN-01 | 16-01..05, 16-07, 16-08 | `tests/unit/journal-kelly.test.ts`, `journal-admission.test.ts`, `tests/integration/journal-api.test.ts`, `journal-schema.test.ts`, `journal-tracer.test.ts`, `tests/e2e/journal-gateway.spec.ts` | COVERED |
| JRN-02 | 16-02, 16-04..07, 16-09 | `tests/unit/journal-statistics.test.ts`, `tests/integration/journal-api.test.ts`, `apps/web/app/internal/journal/journal-view.test.ts` | COVERED |
| JRN-03 | 16-01, 16-02, 16-04..09 | `tests/integration/journal-schema.test.ts`, `journal-api.test.ts`, `mutation-rejection.test.ts`, `tests/unit/responsible-copy.test.ts` | COVERED |
| JRN-04 | 16-01, 16-03, 16-05, 16-07 | `tests/unit/journal-isolation.test.ts`, `apps/web/app/internal-api/journal/[[...path]]/route.test.ts`, `tests/unit/operator-gateway.test.ts`, `tests/integration/operator-gateway.test.ts` | COVERED |

Свидетельства прогонов (2026-11-29): `pnpm test` на HEAD `a5403cc` — 1851 unit и 565 web, все прошли. Интеграционный и e2e прогоны взяты из `16-07-SUMMARY.md`: `pnpm test:integration:docker` — 866 прошли, 4 упали по тайм-ауту 5000 мс в файлах калибровки (те же падения на `d5939dd`, до фазы; журнальные файлы не падали); список e2e `verify:release` — 74/74.

---

## Wave 0 Requirements

- [x] `tests/unit/journal-kelly.test.ts`, `journal-admission.test.ts`, `journal-statistics.test.ts`, `journal-isolation.test.ts`
- [x] `tests/integration/journal-schema.test.ts`, `journal-api.test.ts`
- [x] `tests/helpers/journal-seed.ts` поверх `scanner-seed.ts`
- [x] `apps/web/app/internal-api/journal/[[...path]]/route.test.ts`, `apps/web/app/internal/journal/journal-view.test.ts`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Миграция постоянной базы и запись через живой шлюз | JRN-01, JRN-03 | изменение постоянной базы требует решения оператора | `docs/journal-operator.md`: сначала резервная копия, затем миграция и пересборка |
| Телефон или мобильная эмуляция: открытый список квитанций, светлая, тёмная и forced-colors темы | JRN-01..JRN-03 | нативный список браузера не проверяется автотестом | открыть журнал через шлюз на узком экране |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [ ] Feedback latency < 30s — выполняется для unit, не для интеграционных и e2e файлов
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** автоматический аудит 2026-11-29, пробелов покрытия нет; красный полный интеграционный гейт — отдельное открытое решение.

## Validation Audit 2026-11-29

| Metric | Count |
|--------|-------|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
