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

const INTERVAL_INVALID = "STRENGTH_FORECASTS_INTERVAL_INVALID";

export function readExperimentalForecastsConfig(env: NodeJS.ProcessEnv): { enabled: boolean; intervalMs: number } {
  const hours = Number(env.STRENGTH_FORECASTS_INTERVAL_HOURS?.trim() || DEFAULT_INTERVAL_HOURS);
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) throw new Error(INTERVAL_INVALID);
  return { enabled: env.STRENGTH_FORECASTS_ENABLED === "true", intervalMs: hours * 3_600_000 };
}

/** A code for the log: the child's message may carry the connection string, so it is never repeated. */
export function forecastFailureCode(error: unknown): string {
  const failure = (typeof error === "object" && error !== null ? error : {}) as { killed?: unknown; stderr?: unknown };
  if (failure.killed === true) return "TIMEOUT";
  if (error instanceof Error && error.message === INTERVAL_INVALID) return INTERVAL_INVALID;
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

/** How often the settings are looked at; a calculation itself starts only when it is due. */
const POLL_MS = 60_000;

export function startExperimentalForecasts(input: {
  databaseUrl: string;
  /** Read on every look, so switching the model on or off on the site needs no restart. */
  settings: () => Promise<{ enabled: boolean; intervalMs: number }>;
  pollMs?: number;
  now?: () => number;
  run?: (args: { databaseUrl: string; signal: AbortSignal }) => Promise<void>;
  log?: (event: Readonly<Record<string, unknown>>) => void;
}): { close(): void } {
  const run = input.run ?? runScript;
  const log = input.log ?? ((event: Readonly<Record<string, unknown>>) => console.info(JSON.stringify(event)));
  const controller = new AbortController();
  const now = input.now ?? Date.now;
  let inFlight = false;
  let lastStartedAt: number | undefined;
  const tick = async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const { enabled, intervalMs } = await input.settings();
      // Forgetting the last start makes the model calculate at once when it is switched on again.
      if (!enabled) lastStartedAt = undefined;
      if (controller.signal.aborted || !enabled || (lastStartedAt !== undefined && now() - lastStartedAt < intervalMs)) return;
      lastStartedAt = now();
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
  const timer = setInterval(() => void tick(), input.pollMs ?? POLL_MS);
  return { close() { clearInterval(timer); controller.abort(); } };
}
