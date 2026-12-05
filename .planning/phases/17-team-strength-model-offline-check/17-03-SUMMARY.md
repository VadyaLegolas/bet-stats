---
phase: 17-team-strength-model-offline-check
plan: 03
status: complete
requirements-completed: [STRENGTH-03]
---

# 17-03: скользящий прогон, базовые модели, метрики, настройка

- `walk-forward.ts`, `baselines.ts`, `metrics.ts`, `tune.ts`; скрипт `pnpm model:strength tune`.
- Настройка на 2022-23 и 2023-24 (20 вариантов, около 7 минут): период полураспада 180 дней, κ 2, log loss 1X2 0.98510, Brier 0.58738. Выбранное значение внутри сетки по обеим осям.
- Два запуска дали побайтно одинаковый `frozen-params.json`.
- Отклонение от плана: настройка вынесена в `tune.ts`, чтобы тест импортировал её без запуска командной строки.
