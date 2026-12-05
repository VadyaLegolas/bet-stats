// Usage: pnpm model:strength fetch | upcoming [--days N] [--out FILE] | tune | holdout
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { predictBaseRate, predictProductModels } from "./baselines.ts";
import { ALIASES_PATH, DATA_COMMIT, loadDataset, MANIFEST_PATH, readJson, sha256, type AliasTable } from "./dataset.ts";
import { BOOTSTRAP_RESAMPLES, BOOTSTRAP_SEED } from "./metrics.ts";
import { readOutOption, writeJsonAtomically } from "./output.ts";
import { assertHoldoutAllowed, buildReport } from "./report.ts";
import { HOLDOUT_SEASONS, tune, TUNING_SEASONS } from "./tune.ts";
import { clubResolver, predictUpcoming, renderUpcoming } from "./upcoming.ts";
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
if (command === "fetch") {
  await import("./fetch.ts");
} else if (command === "upcoming") {
  const { readCurrentSeason } = await import("./current-season.ts");
  const envFile = join(root, ".env");
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("STRENGTH_DATABASE_URL_REQUIRED");
  const flag = process.argv.indexOf("--days");
  const days = flag > 0 ? Number(process.argv[flag + 1]) : 14;
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error("STRENGTH_DAYS_OUT_OF_RANGE");
  const frozen = readJson<{ chosen: Settings }>(FROZEN_PATH);
  const now = new Date();
  const resolveClub = clubResolver(readJson<AliasTable>(ALIASES_PATH), readJson<AliasTable>(join(import.meta.dirname, "db-aliases.json")));
  const current = await readCurrentSeason({ databaseUrl, now, days, resolveClub });
  const rows = predictUpcoming({ history: loadDataset().matches, played: current.played, fixtures: current.fixtures, settings: frozen.chosen });
  const generatedAt = now.toISOString();
  const codeCommit = git("rev-parse", "--short", "HEAD");
  const document = { generatedAt, codeCommit, settings: frozen.chosen, completeness: current.completeness, rows };
  const out = readOutOption(process.argv);
  if (out !== null) {
    // For the worker: only this file, nothing under docs/.
    writeJsonAtomically(resolve(out), document);
    console.log(`fixtures ${rows.length}, played ${current.played.length}`);
  } else {
    const directory = join(root, "docs/strength-forecasts");
    const stem = join(directory, generatedAt.slice(0, 16).replace("T", "-").replace(":", ""));
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${stem}.json`, `${JSON.stringify(document, null, 2)}\n`, { flag: "wx" });
    writeFileSync(`${stem}.html`, renderUpcoming({ rows, generatedAt, settings: frozen.chosen, codeCommit, timeZone: process.env.DISPLAY_TIME_ZONE || Intl.DateTimeFormat().resolvedOptions().timeZone, completeness: current.completeness }), { flag: "wx" });
    console.log(`fixtures ${rows.length}, played ${current.played.length}, missing results ${current.completeness.reduce((sum, entry) => sum + entry.missing, 0)}`);
    console.log(`${stem}.html`);
  }
} else if (command === "tune") {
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
  console.error("Usage: pnpm model:strength fetch | upcoming [--days N] [--out FILE] | tune | holdout");
  process.exitCode = 1;
}
