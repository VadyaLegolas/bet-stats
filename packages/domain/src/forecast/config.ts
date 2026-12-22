import { Decimal } from "decimal.js";

import { canonicalSha256 } from "./canonical-json.js";
import type { ForecastModelVersion } from "./model-version.js";

/**
 * Frozen `poisson-ensemble-v1` configuration.
 *
 * DO NOT CHANGE THIS OBJECT. Every issued V1 receipt carries
 * `configVersion: "forecast-config-v1"` and the orchestrator recomputes its hash
 * on every request; any byte change would make historical V1 rows un-reissuable
 * and break the V1 regression pin (D-02 / D-10 amended).
 */
export const FORECAST_CONFIG = Object.freeze({
  version: "forecast-config-v1" as const,
  decimalPrecision: 40,
  decimalRounding: "ROUND_HALF_EVEN" as const,
  probabilityTolerance: 1e-12,
  tailWarningThreshold: 0.01,
  baselineGoals: Object.freeze({ home: 1.45, away: 1.15 }),
  coefficients: Object.freeze({ goalRates: 0.35, elo: 0.18, form: 0.12, venue: 0.1, rest: 0.05, h2h: 0.03 }),
  transformBounds: Object.freeze([-0.2, 0.2] as const),
  h2hBounds: Object.freeze([-0.03, 0.03] as const),
  multiplierBounds: Object.freeze([0.65, 1.35] as const),
  lambdaBounds: Object.freeze([0.2, 4] as const),
  minimumSamples: Object.freeze({ goalRates: 5, elo: 1, form5: 3, venue: 3, restDays: 1, h2h: 3 }),
});

export type ForecastConfigVersion = "forecast-config-v1" | "forecast-config-v2" | "forecast-config-v3";

export const FORECAST_CONFIG_VERSION_BY_MODEL: Readonly<Record<ForecastModelVersion, ForecastConfigVersion>> = Object.freeze({
  "poisson-ensemble-v1": "forecast-config-v1",
  "dixon-coles-ensemble-v1": "forecast-config-v2",
  "dixon-coles-ensemble-v2": "forecast-config-v3",
});

/**
 * `dixon-coles-ensemble-v1` identity: the frozen V1 baseline parameters plus the
 * pinned low-score correction policy (convention, bounds epsilon, ρ estimation).
 * `ρ` itself is not a config constant — it enters `inputHash` with its provenance.
 */
export const DIXON_COLES_CONFIG = Object.freeze({
  ...FORECAST_CONFIG,
  version: "forecast-config-v2" as const,
  dixonColes: Object.freeze({
    convention: "tau-1x2-v1" as const,
    boundsEpsilon: 1e-9,
    estimation: Object.freeze({
      method: "mle-low-score-v1" as const,
      windowDays: 730,
      minLeagueMatches: 150,
      minPooledMatches: 300,
      bisectionIterations: 80,
      fallback: "zero" as const,
    }),
  }),
});

/**
 * `dixon-coles-ensemble-v2`: the same formula and correction with weights tuned on seasons 2020-21…2023-24, chosen on
 * 2024-25 and checked on 2025-26 (`pnpm model:weights`, docs/model-experiments/2026-main-model-weights.md).
 * Issued receipts carry its hash, so a further tuning needs a new version, never an edit here.
 */
export const TUNED_FORECAST_CONFIG = Object.freeze({
  ...DIXON_COLES_CONFIG,
  version: "forecast-config-v3" as const,
  baselineGoals: Object.freeze({ home: 1.502, away: 1.268 }),
  coefficients: Object.freeze({ goalRates: 0.819, elo: 0.39, form: 0.019, venue: 0.102, rest: 0, h2h: 0.003 }),
  transformBounds: Object.freeze([-0.6, 0.6] as const),
  multiplierBounds: Object.freeze([0.3, 2.2] as const),
});

export const FORECAST_CONFIGS = Object.freeze({
  "poisson-ensemble-v1": FORECAST_CONFIG,
  "dixon-coles-ensemble-v1": DIXON_COLES_CONFIG,
  "dixon-coles-ensemble-v2": TUNED_FORECAST_CONFIG,
});

const sha = canonicalSha256;

/** Config hash for a model version. For V1 this is exactly the historical `currentForecastConfigHash()`. */
export function forecastConfigHashFor(version: ForecastModelVersion): string {
  return sha(FORECAST_CONFIGS[version]);
}

Decimal.set({ precision: FORECAST_CONFIG.decimalPrecision, rounding: Decimal.ROUND_HALF_EVEN });

export function fairOddsForProbability(probability: number): string | null {
  return Number.isFinite(probability) && probability > 0 && probability <= 1
    ? new Decimal(1).div(probability).toString()
    : null;
}
