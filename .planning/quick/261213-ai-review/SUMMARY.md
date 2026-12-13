---
status: complete
date: 2026-12-13
---

# Quick task: страница «ИИ-разбор»

Дизайн: `docs/superpowers/specs/2026-12-13-ai-review-design.md`.

- `packages/domain/src/ai-review/` — отбор вариантов, запрос к модели, разбор ответа.
- Таблица `AiReview`, миграция `20261214_ai_review`.
- `apps/api/src/modules/ai-review/` — только бесплатные модели OpenRouter, один разбор за раз, ответ готовится в фоне.
- Страница `/internal/ai-review`, прокси, шлюз, меню, FAQ, README, `.env.example`.

Проверено: unit, интеграционный `ai-review-api`, build, typecheck, lint; в браузере с подставным ответом модели (без ключа).

Не проверено: настоящий ответ модели OpenRouter; показ экспериментального расчёта на странице (только тестами); Playwright e2e локально.
