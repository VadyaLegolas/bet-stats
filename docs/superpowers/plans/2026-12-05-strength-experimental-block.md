# Experimental Strength Model Block Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the strength model's probabilities on the match page as a clearly experimental block that refreshes itself, without letting them reach the database or any score.

**Architecture:** The existing script writes one JSON file; the worker runs it as a child process on a timer; a read-only API endpoint turns the file into one of five states; the web page renders a separate section. No product source imports the strength code.

**Tech Stack:** Node 24 (runs `.ts` scripts natively), NestJS, Next.js, Vitest. No new dependencies, no migrations.

**Spec:** `docs/superpowers/specs/2026-12-05-strength-experimental-block-design.md`

## Global Constraints

- No strength model metric on 2026-27 matches is computed anywhere, including tests; test data is synthetic.
- Experimental probabilities are never written to any database table.
- `tests/unit/strength-isolation.test.ts` stays unchanged and green: no file under `apps/`, `workers/`, `packages/` imports the strength code. Do not name a new directory or module path segment `strength`.
- Model computation, `frozen-params.json`, history and alias tables are not modified.
- UI copy is Russian; identifiers and commit messages are English.
- Report file: `.cache/strength-forecasts/latest.json` from the repository root.
- Age: warning from 24 hours, no numbers from 72 hours. Run: at worker start, then every 6 hours; child timeout 5 minutes; `--days 14`.
- Off unless `STRENGTH_FORECASTS_ENABLED=true`.
- Work on a branch `feat/strength-experimental-block` created from `docs/strength-experimental-block`. Per `AGENTS.md`, record the work as a GSD quick task. Do not merge without the user's consent.

## Review Focus

- A fixture postponed or cancelled after the file was written: no probabilities (`NOT_COVERED`).
- A file with probabilities outside [0, 1], non-numbers, wrong array length or a 1X2 sum away from 1: `UNAVAILABLE`, never rendered.
- `generatedAt` unparseable or more than 5 minutes in the future: `UNAVAILABLE`.
- Worker closed while a run is in flight: the child is aborted and no further run is armed.
- A failure message carrying the connection string: only a code is logged.

---

### Task 1: Script writes the report to a chosen file

**Files:**
- Create: `scripts/strength-experiment/output.ts`
- Modify: `scripts/strength-experiment/run.ts` (branch `upcoming`)
- Test: `tests/unit/strength-output.test.ts`

**Interfaces:**
- Produces: `readOutOption(argv: readonly string[]): string | null` (throws `STRENGTH_OUT_REQUIRED` when `--out` has no value or the value starts with `--`); `writeJsonAtomically(path: string, data: unknown): void` (creates parent directories, writes a temporary file beside the target, renames over it).
- Produces: `run.ts upcoming --days N --out <file>` writes only the JSON (`generatedAt, codeCommit, settings, completeness, rows`, as today) and nothing under `docs/`. Without `--out` behaviour is unchanged.

- [ ] **Step 1: Write the failing tests** (temporary directory):

```ts
expect(readOutOption(["upcoming"])).toBeNull();
expect(readOutOption(["upcoming", "--out", "a.json"])).toBe("a.json");
expect(() => readOutOption(["upcoming", "--out"])).toThrow("STRENGTH_OUT_REQUIRED");
expect(() => readOutOption(["upcoming", "--out", "--days"])).toThrow("STRENGTH_OUT_REQUIRED");
writeJsonAtomically(join(dir, "nested/latest.json"), { n: 1 });
writeJsonAtomically(join(dir, "nested/latest.json"), { n: 2 });
expect(JSON.parse(readFileSync(join(dir, "nested/latest.json"), "utf8"))).toEqual({ n: 2 });
expect(readdirSync(join(dir, "nested"))).toEqual(["latest.json"]);
```

- [ ] **Step 2:** `pnpm exec vitest run --project unit tests/unit/strength-output.test.ts` — FAIL, module missing.
- [ ] **Step 3:** Implement `output.ts`; in `run.ts` branch on `readOutOption(process.argv)` before the `docs/strength-forecasts` writes.
- [ ] **Step 4:** Same command — PASS.
- [ ] **Step 5:** Commit `feat: let the upcoming forecast script write to a chosen file`.

### Task 2: Worker refreshes the file on a timer

**Files:**
- Create: `workers/data-sync/src/jobs/experimental-forecasts.ts`
- Modify: `workers/data-sync/src/main.ts` (`WorkerRuntimeStarters`, `PRODUCTION_STARTERS`, `startConfiguredRuntimes`), `.env.example`
- Test: `tests/unit/experimental-forecasts-job.test.ts`

**Interfaces:**
- Consumes: the command line of Task 1.
- Produces:
  - `readExperimentalForecastsConfig(env: NodeJS.ProcessEnv): { enabled: boolean; intervalMs: number }` — `STRENGTH_FORECASTS_ENABLED` is enabled only for the exact string `true`; `STRENGTH_FORECASTS_INTERVAL_HOURS` is an integer 1–24, default 6, anything else throws `STRENGTH_FORECASTS_INTERVAL_INVALID`.
  - `forecastFailureCode(error: unknown): string` — `TIMEOUT` for a killed child; `STRENGTH_HISTORY_MISSING` when stderr has `ENOENT` and `openfootball`; else the first `STRENGTH_[A-Z_]+` in stderr; else `UNKNOWN`.
  - `startExperimentalForecasts(input: { databaseUrl: string; intervalMs: number; run?: (args: { databaseUrl: string; signal: AbortSignal }) => Promise<void>; log?: (event: Readonly<Record<string, unknown>>) => void }): { close(): void }`
- The default `run` uses `execFile(process.execPath, [<root>/scripts/strength-experiment/run.ts, "upcoming", "--days", "14", "--out", <root>/.cache/strength-forecasts/latest.json], { cwd: <root>, env: { ...process.env, DATABASE_URL }, timeout: 300_000, signal })`; `<root>` is `resolve(import.meta.dirname, "../../../..")`.
- Events: `strength.forecasts.completed`; `strength.forecasts.failed` with `code` only (plus `hint: "pnpm model:strength fetch"` for missing history).
- In `startConfiguredRuntimes`: starter name `experimentalForecasts`, requires `DATABASE_URL` only (outside the Redis condition), called only when enabled.

- [ ] **Step 1: Write the failing tests** with `vi.useFakeTimers()` and an injected `run`:
  - `runs once at start and again after the interval` — 1 call after `advanceTimersByTimeAsync(0)`, 2 after `intervalMs`.
  - `never overlaps runs` — a never-resolving `run` stays at 1 call after three intervals.
  - `keeps running after a failure and logs only a code` — `run` rejects with `{ stderr: "STRENGTH_UNKNOWN_TEAM: x postgresql://u:secret@h/db" }`; the event equals `{ event: "strength.forecasts.failed", code: "STRENGTH_UNKNOWN_TEAM" }`; the next interval calls again.
  - `close aborts the run in flight and arms nothing` — the captured `signal.aborted` is `true`; no calls after further intervals.
  - config: `{}` → disabled, 21_600_000; `"TRUE"` → disabled; interval `"0"`, `"25"`, `"x"` throw.
  - `forecastFailureCode({ killed: true })` → `TIMEOUT`; `{ stderr: "ENOENT ... .cache/openfootball/..." }` → `STRENGTH_HISTORY_MISSING`.
  - composition: with `env: {}` the starter is not called; with `STRENGTH_FORECASTS_ENABLED: "true"` and only `DATABASE_URL` it is called once.
- [ ] **Step 2:** `pnpm exec vitest run --project unit tests/unit/experimental-forecasts-job.test.ts` — FAIL.
- [ ] **Step 3:** Implement the module and wiring; add both variables, commented, to `.env.example`. The job writes nothing to the database and does not touch the file itself.
- [ ] **Step 4:** Same command plus `tests/unit/worker-runtime-composition.test.ts tests/unit/calibration-job.test.ts tests/unit/strength-isolation.test.ts` — PASS.
- [ ] **Step 5:** Commit `feat: refresh experimental forecasts from the worker`.

### Task 3: Read-only API endpoint

**Files:**
- Create: `packages/domain/src/experimental-forecast.ts` (types only, exported from the domain index)
- Create: `apps/api/src/modules/experimental-forecast/{experimental-forecast.service.ts,experimental-forecast.controller.ts,experimental-forecast.module.ts}`
- Modify: `apps/api/src/app.module.ts`
- Test: `tests/unit/experimental-forecast-api.test.ts`

**Interfaces:**
- Consumes: the file of Task 1: `rows[].{fixtureId, league, kickoffUtc, strength: { oneXTwo: [h,d,a], over25: [over,under], btts: [yes,no] }}`, `completeness[].{league, missing}`, `generatedAt`, `codeCommit`.
- Produces:

```ts
export type ExperimentalForecastView =
  | { state: "AVAILABLE"; generatedAt: string; codeCommit: string; stale: boolean; leagueMissingResults: number;
      oneXTwo: { home: number; draw: number; away: number }; over25: number; bothTeamsScore: number }
  | { state: "NOT_COVERED" | "OUTDATED" | "UNAVAILABLE" | "STARTED" };
```

- `resolveExperimentalForecast(input: { fixture: { id: string; kickoffUtc: Date; status: string }; fileText: string | null; now: Date }): ExperimentalForecastView`, decided in this order: kickoff `<= now` → `STARTED`; status `POSTPONED`/`CANCELLED` → `NOT_COVERED`; no or invalid file → `UNAVAILABLE`; age `>= 72h` → `OUTDATED`; no row for the fixture or a different kickoff instant → `NOT_COVERED`; else `AVAILABLE` with `stale = age >= 24h`.
- Validation: each pair or triple has finite numbers in [0, 1] and sums to 1 within 1e-6; the league has a `completeness` entry.
- `GET /fixtures/:fixtureId/experimental-forecast`, `EligibilityGuard`, `Cache-Control: private, no-store, max-age=0`; unknown fixture → 404; without a database → 404. The service only calls `fixture.findUnique` and `readFile`.

- [ ] **Step 1: Write the failing tests**: one per state; boundaries at exactly 24 h and 72 h; every Review Focus file case; moved kickoff; non-JSON text. Service test: a fake database whose only member is `fixture.findUnique` (any other access throws) returns `AVAILABLE`; a missing file gives `UNAVAILABLE`.
- [ ] **Step 2:** `pnpm exec vitest run --project unit tests/unit/experimental-forecast-api.test.ts` — FAIL.
- [ ] **Step 3:** Implement. Validate by hand (the API has no schema library). File path: `resolve(import.meta.dirname, "../../../../..", ".cache/strength-forecasts/latest.json")`.
- [ ] **Step 4:** Same command and the isolation test — PASS. `pnpm typecheck` — exit 0.
- [ ] **Step 5:** Commit `feat: serve experimental forecasts read-only`.

### Task 4: Section on the match page

**Files:**
- Create: `apps/web/app/fixtures/[fixtureId]/experimental-forecast-loader.ts`, `experimental-forecast-section.tsx`
- Modify: `apps/web/app/fixtures/[fixtureId]/page.tsx` (render after `ForecastWorkbench`)
- Test: `apps/web/app/fixtures/[fixtureId]/experimental-forecast-loader.test.ts`, `tests/unit/experimental-forecast-section.test.tsx`

**Interfaces:**
- Consumes: `ExperimentalForecastView` (Task 3).
- Produces: `loadExperimentalForecast(input: { apiOrigin: string; fixtureId: string; headers: Readonly<Record<string, string>>; fetchImpl?: typeof fetch }): Promise<ExperimentalForecastView>` — network error, non-2xx, non-JSON or an unrecognised body → `{ state: "UNAVAILABLE" }`; never throws.
- Produces: `ExperimentalForecastSection({ view, timeZone }: { view: ExperimentalForecastView; timeZone: string })`.

Copy (exact):

| Where | Text |
|---|---|
| heading | `Экспериментальная модель сил` |
| always | `Не прошла отложенную проверку: 11 условий из 12. Это не рекомендация к ставке.` |
| footer | `Не используется в расчёте ценности, оценках и журнале.` |
| labels | `П1`, `Ничья`, `П2`, `Тотал больше 2.5`, `Обе забьют` |
| time | `Рассчитано: <дата и время в timeZone>` |
| stale | `Расчёт мог устареть: ему больше суток.` |
| missing | `Прошедших матчей лиги без результата: N. Прогноз их не учитывает.` |
| BTTS note | `«Обе забьют»: на прошлых сезонах не лучше частот исходов.` |
| `NOT_COVERED` | `Для этого матча экспериментального прогноза нет.` |
| `OUTDATED` | `Расчёт старше трёх суток, цифры скрыты.` |
| `UNAVAILABLE` | `Экспериментальный прогноз сейчас недоступен.` |
| `STARTED` | `Матч начался: экспериментальный прогноз показывается только до начала.` |

- [ ] **Step 1: Write the failing tests**: loader — four failure inputs give `UNAVAILABLE`, a valid `AVAILABLE` body passes through. Section (`renderToStaticMarkup`) — `AVAILABLE` contains the disclaimer, footer, rounded percentages; stale and missing lines appear only when set; every other state contains its line, the disclaimer and no `%`.
- [ ] **Step 2:** `pnpm --filter @bet-stats/web test` and `pnpm exec vitest run --project unit tests/unit/experimental-forecast-section.test.tsx` — FAIL.
- [ ] **Step 3:** Implement with existing classes (`panel`, `notice`); load in `page.tsx` with the same `eligibilityHeaders()`.
- [ ] **Step 4:** Same commands — PASS.
- [ ] **Step 5:** Commit `feat: show the experimental forecast on the match page`.

### Task 5: Whole-branch verification

- [ ] **Step 1:** `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration:docker` — all exit 0.
- [ ] **Step 2:** With the user's consent to use the working database for reading: `pnpm model:strength fetch`, then `node scripts/strength-experiment/run.ts upcoming --days 14 --out .cache/strength-forecasts/latest.json`; open one upcoming top-five match page and compare its numbers with the file. Compare nothing with results.
- [ ] **Step 3:** Record the GSD quick task (SUMMARY, `STATE.md` row), commit, push, open a PR.
