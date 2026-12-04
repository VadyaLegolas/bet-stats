// Usage: pnpm model:strength tune | pnpm model:strength holdout
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { predictBaseRate, predictProductModels } from "./baselines.ts";
import { DATA_COMMIT, loadDataset, MANIFEST_PATH, readJson, sha256 } from "./dataset.ts";
import { BOOTSTRAP_RESAMPLES, BOOTSTRAP_SEED } from "./metrics.ts";
import { assertHoldoutAllowed, buildReport } from "./report.ts";
import { HOLDOUT_SEASONS, tune, TUNING_SEASONS } from "./tune.ts";
import { predictStrength, type Settings } from "./walk-forward.ts";

const root = join(import.meta.dirname, "../..");
const FROZEN_PATH = join(import.meta.dirname, "frozen-params.json");
const REPORT_DIR = join(root, "docs/model-experiments");
const RESULT_JSON = join(REPORT_DIR, "2026-strength-model.json");
const RESULT_MARKDOWN = join(REPORT_DIR, "2026-strength-model.md");
/** Everything that decides the numbers; the holdout refuses to run while any of it differs from the commit. */
const FROZEN_SOURCES = ["scripts/strength-experiment", "packages/domain/src", "pnpm-lock.yaml"];

const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const manifestHash = () => sha256(readFileSync(MANIFEST_PATH));

const command = process.argv[2];
if (command === "tune") {
  const result = tune(loadDataset().matches, { log: (line) => console.log(line) });
  // No timestamps: two runs over the same data write the same bytes.
  writeFileSync(FROZEN_PATH, `${JSON.stringify({ dataCommit: DATA_COMMIT, manifestSha256: manifestHash(), tuningSeasons: TUNING_SEASONS, chosen: result.chosen, grid: result.grid }, null, 2)}\n`);
  console.log(`chosen: half-life ${result.chosen.halfLifeDays}, ridge ${result.chosen.ridge}`);
} else if (command === "holdout") {
  assertHoldoutAllowed({
    resultExists: existsSync(RESULT_JSON) || existsSync(RESULT_MARKDOWN),
    parametersTracked: git("ls-files", "scripts/strength-experiment/frozen-params.json") !== "",
    uncommitted: git("status", "--porcelain", "--", ...FROZEN_SOURCES).split("\n").filter(Boolean),
  });
  const frozen = readJson<{ dataCommit: string; manifestSha256: string; chosen: Settings }>(FROZEN_PATH);
  if (frozen.dataCommit !== DATA_COMMIT || frozen.manifestSha256 !== manifestHash()) throw new Error("STRENGTH_PARAMETERS_FOR_OTHER_DATA");
  const { matches, excluded } = loadDataset();
  const seasons = [...HOLDOUT_SEASONS];
  const replay = { matches, seasons, warmUp: [...TUNING_SEASONS] };
  const predictions = [
    ...predictStrength({ matches, seasons, settings: frozen.chosen }),
    ...predictBaseRate(matches, seasons),
    ...predictProductModels({ ...replay, fullHistory: false }),
    ...predictProductModels({ ...replay, fullHistory: true }),
  ];
  const report = buildReport({ predictions, matches, excluded, seasons, settings: frozen.chosen, dataCommit: DATA_COMMIT, manifestSha256: frozen.manifestSha256, codeCommit: git("rev-parse", "HEAD"), seed: BOOTSTRAP_SEED, resamples: BOOTSTRAP_RESAMPLES });
  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(RESULT_JSON, `${JSON.stringify(report.data, null, 2)}\n`, { flag: "wx" });
  writeFileSync(RESULT_MARKDOWN, report.markdown, { flag: "wx" });
  console.log(`verdict: ${report.data.verdict.passed ? "PASSED" : "NOT PASSED"}`);
} else {
  console.error("Usage: pnpm model:strength tune | holdout");
  process.exitCode = 1;
}
