---
phase: "16"
slug: "paper-trading-journal"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| **Estimated runtime** | unit-файл до 30 секунд |

---

## Sampling Rate

- **After every task commit:** соответствующий unit-файл
- **After every plan wave:** `pnpm typecheck && pnpm lint && pnpm test` плюс интеграционные файлы волны
- **Before `/gsd-verify-work`:** полный набор зелёный; `tests/e2e/methodology.spec.ts` запустить локально
- **Max feedback latency:** 30 секунд для unit

---

## Per-Task Verification Map

Заполняется планировщиком в PLAN.md (`<automated>` у каждой задачи); требования и файлы тестов перечислены в `16-RESEARCH.md`.

---

## Wave 0 Requirements

- [ ] `tests/unit/journal-kelly.test.ts`, `journal-admission.test.ts`, `journal-statistics.test.ts`, `journal-isolation.test.ts`
- [ ] `tests/integration/journal-schema.test.ts`, `journal-api.test.ts`
- [ ] `tests/helpers/journal-seed.ts` поверх `scanner-seed.ts`
- [ ] `apps/web/app/internal-api/journal/[[...path]]/route.test.ts`, `apps/web/app/internal/journal/journal-view.test.ts`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Вёрстка 320 px, клавиатура, ввод через настоящий шлюз | JRN-01..JRN-03 | нужен живой шлюз и браузер (или e2e по образцу `playwright.scanner.config.ts`) | открыть журнал через шлюз, записать и отменить сделку |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
