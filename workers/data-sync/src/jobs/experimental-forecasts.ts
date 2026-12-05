import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

/**
 * Refreshes the experimental forecast file on a timer. The model runs as a separate process, so no product code imports
 * it, and this job itself reads and writes nothing: the script reads the database read-only and writes one file.
 */

const root = resolve(import.meta.dirname, "../../../..");
const DEFAULT_INTERVAL_HOURS = 6;
const TIMEOUT_MS = 300_000;

export function readExperimentalForecastsConfig(env: NodeJS.ProcessEnv): { enabled: boolean; intervalMs: number } {
  const hours = Number(env.STRENGTH_FORECASTS_INTERVAL_HOURS?.trim() || DEFAULT_INTERVAL_HOURS);
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) throw new Error("STRENGTH_FORECASTS_INTERVAL_INVALID");
  return { enabled: env.STRENGTH_FORECASTS_ENABLED === "true", intervalMs: hours * 3_600_000 };
}

/** A code for the log: the child's message may carry the connection string, so it is never repeated. */
export function forecastFailureCode(error: unknown): string {
  const failure = (typeof error === "object" && error !== null ? error : {}) as { killed?: unknown; stderr?: unknown };
  if (failure.killed === true) return "TIMEOUT";
  const stderr = typeof failure.stderr === "string" ? failure.stderr : "";
  if (stderr.includes("ENOENT") && stderr.includes("openfootball")) return "STRENGTH_HISTORY_MISSING";
  return /STRENGTH_[A-Z_]+/.exec(stderr)?.[0] ?? "UNKNOWN";
}

async function runScript(args: { databaseUrl: string; signal: AbortSignal }): Promise<void> {
  await promisify(execFile)(
    process.execPath,
    [join(root, "scripts/strength-experiment/run.ts"), "upcoming", "--days", "14", "--out", join(root, ".cache/strength-forecasts/latest.json")],
    { cwd: root, env: { ...process.env, DATABASE_URL: args.databaseUrl }, timeout: TIMEOUT_MS, signal: args.signal },
  );
}

export function startExperimentalForecasts(input: {
  databaseUrl: string;
  intervalMs: number;
  run?: (args: { databaseUrl: string; signal: AbortSignal }) => Promise<void>;
  log?: (event: Readonly<Record<string, unknown>>) => void;
}): { close(): void } {
  const run = input.run ?? runScript;
  const log = input.log ?? ((event: Readonly<Record<string, unknown>>) => console.info(JSON.stringify(event)));
  const controller = new AbortController();
  let inFlight = false;
  const tick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      await run({ databaseUrl: input.databaseUrl, signal: controller.signal });
      if (!controller.signal.aborted) log({ event: "strength.forecasts.completed" });
    } catch (error) {
      if (!controller.signal.aborted) {
        const code = forecastFailureCode(error);
        log({ event: "strength.forecasts.failed", code, ...(code === "STRENGTH_HISTORY_MISSING" ? { hint: "pnpm model:strength fetch" } : {}) });
      }
    } finally {
      inFlight = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), input.intervalMs);
  return { close() { clearInterval(timer); controller.abort(); } };
}
