# Quick task: value-policy-v2 (2026-12-20)

Bug: `value-policy-v1` accepts only `forecast-config-v1`, so forecasts of the default model (`dixon-coles-ensemble-v1`, `forecast-config-v2`) are always `INSUFFICIENT_EVIDENCE` / `POLICY_CONFIG_MISMATCH` (finding A7 of phase 14, left for a separate decision).

1. Failing unit test: v2 forecast can reach `VALUE_CANDIDATE`.
2. `value-policy-v2`: accepts `forecast-config-v1` and `forecast-config-v2`; thresholds, gates, formulas unchanged.
3. Model card v1.7.0 change record; README and scanner methodology text.

Issued receipts are not re-evaluated or rewritten.
