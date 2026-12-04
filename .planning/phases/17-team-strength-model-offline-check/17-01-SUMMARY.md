---
phase: 17-team-strength-model-offline-check
plan: 01
status: complete
requirements-completed: [STRENGTH-01]
---

# 17-01: данные openfootball

- 40 файлов, 4 257 703 байта; SHA-256 в `manifest.json`; повторный запуск только сверяет.
- 14 264 матча, 122 исключены: `fr.1` 2019-20 — 101, `es.1` и `it.1` 2024-25 — по 10, `fr.1` 2025-26 — 1.
- В каждой лиге-сезоне 18 или 20 клубов; доля 0:0 от 2.9% до 11.3%.
- Псевдонимы заданы явно в `aliases.json`.
- Проверки: `strength-dataset` (16 тестов), `tsc -p scripts/strength-experiment/tsconfig.json`.

Тесты разбора написаны вместе с реализацией и не прогонялись до неё.
