import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forecastFailureCode, readExperimentalForecastsConfig, startExperimentalForecasts } from "../../workers/data-sync/src/jobs/experimental-forecasts.js";
import { startConfiguredRuntimes, type WorkerRuntimeStarters } from "../../workers/data-sync/src/main.js";

const databaseUrl = "postgresql://user:x@127.0.0.1:5432/db";
const intervalMs = 1_000;

describe("experimental forecasts job", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("runs once at start and again after the interval", async () => {
    const run = vi.fn(async () => {});
    const log = vi.fn();
    const job = startExperimentalForecasts({ databaseUrl, intervalMs, run, log });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ databaseUrl }));
    expect(log).toHaveBeenCalledWith({ event: "strength.forecasts.completed" });
    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(run).toHaveBeenCalledTimes(2);
    job.close();
  });

  it("never overlaps runs", async () => {
    const run = vi.fn(() => new Promise<void>(() => {}));
    const job = startExperimentalForecasts({ databaseUrl, intervalMs, run, log: () => {} });
    await vi.advanceTimersByTimeAsync(intervalMs * 3);
    expect(run).toHaveBeenCalledTimes(1);
    job.close();
  });

  it("keeps running after a failure and logs only a code", async () => {
    const run = vi.fn(async () => { throw Object.assign(new Error("failed postgresql://u:secret@h/db"), { stderr: "STRENGTH_UNKNOWN_TEAM: x postgresql://u:secret@h/db" }); });
    const log = vi.fn();
    const job = startExperimentalForecasts({ databaseUrl, intervalMs, run, log });
    await vi.advanceTimersByTimeAsync(0);
    expect(log.mock.calls).toEqual([[{ event: "strength.forecasts.failed", code: "STRENGTH_UNKNOWN_TEAM" }]]);
    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(run).toHaveBeenCalledTimes(2);
    job.close();
  });

  it("names the command that downloads a missing history", async () => {
    const log = vi.fn();
    const job = startExperimentalForecasts({ databaseUrl, intervalMs, run: async () => { throw { stderr: "Error: ENOENT: no such file, open '/repo/.cache/openfootball/x'" }; }, log });
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledWith({ event: "strength.forecasts.failed", code: "STRENGTH_HISTORY_MISSING", hint: "pnpm model:strength fetch" });
    job.close();
  });

  it("close aborts the run in flight and arms nothing", async () => {
    let signal: AbortSignal | undefined;
    let finish: () => void = () => {};
    const run = vi.fn((args: { signal: AbortSignal }) => { signal = args.signal; return new Promise<void>((resolve) => { finish = resolve; }); });
    const log = vi.fn();
    const job = startExperimentalForecasts({ databaseUrl, intervalMs, run, log });
    await vi.advanceTimersByTimeAsync(0);
    job.close();
    expect(signal?.aborted).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(intervalMs * 3);
    expect(run).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("experimental forecasts configuration", () => {
  it("is off by default and refreshes every six hours", () => {
    expect(readExperimentalForecastsConfig({})).toEqual({ enabled: false, intervalMs: 21_600_000 });
    expect(readExperimentalForecastsConfig({ STRENGTH_FORECASTS_ENABLED: "TRUE" }).enabled).toBe(false);
    expect(readExperimentalForecastsConfig({ STRENGTH_FORECASTS_ENABLED: "true", STRENGTH_FORECASTS_INTERVAL_HOURS: "24" })).toEqual({ enabled: true, intervalMs: 86_400_000 });
  });

  it.each(["0", "25", "x", "1.5"])("refuses the interval %s", (value) => {
    expect(() => readExperimentalForecastsConfig({ STRENGTH_FORECASTS_INTERVAL_HOURS: value })).toThrow("STRENGTH_FORECASTS_INTERVAL_INVALID");
  });

  it("classifies failures without repeating their text", () => {
    expect(forecastFailureCode({ killed: true })).toBe("TIMEOUT");
    expect(forecastFailureCode({ stderr: "ENOENT: open '.cache/openfootball/2025-26/en.1.json'" })).toBe("STRENGTH_HISTORY_MISSING");
    expect(forecastFailureCode({ stderr: "Error: STRENGTH_DATABASE_URL_REQUIRED\n    at x" })).toBe("STRENGTH_DATABASE_URL_REQUIRED");
    expect(forecastFailureCode(new Error("postgresql://u:secret@h/db"))).toBe("UNKNOWN");
  });
});

describe("experimental forecasts in the worker composition", () => {
  const starters = () => ({
    replay: vi.fn(() => undefined),
    backup: vi.fn(() => undefined),
    alerts: vi.fn(() => undefined),
    calibration: vi.fn(() => undefined),
    experimentalForecasts: vi.fn(() => ({ close: vi.fn() })),
  }) satisfies WorkerRuntimeStarters;

  it("is not started unless enabled", () => {
    const fake = starters();
    startConfiguredRuntimes({ config: { DATABASE_URL: databaseUrl }, env: {}, starters: fake });
    expect(fake.experimentalForecasts).not.toHaveBeenCalled();
  });

  it("needs only the database", () => {
    const fake = starters();
    const started = startConfiguredRuntimes({ config: { DATABASE_URL: databaseUrl }, env: { STRENGTH_FORECASTS_ENABLED: "true" }, starters: fake });
    expect(started.names).toEqual(["experimentalForecasts"]);
    expect(fake.experimentalForecasts).toHaveBeenCalledWith({ databaseUrl, intervalMs: 21_600_000 });
  });

  it("is not started without a database", () => {
    const fake = starters();
    startConfiguredRuntimes({ config: {}, env: { STRENGTH_FORECASTS_ENABLED: "true" }, starters: fake });
    expect(fake.experimentalForecasts).not.toHaveBeenCalled();
  });

  it("ignores a bad interval while the feature is off", () => {
    const fake = starters();
    startConfiguredRuntimes({ config: { DATABASE_URL: databaseUrl, REDIS_URL: "redis://127.0.0.1:6379" }, env: { STRENGTH_FORECASTS_INTERVAL_HOURS: "0" }, starters: fake });
    expect(fake.backup).toHaveBeenCalledTimes(1);
    expect(fake.calibration).toHaveBeenCalledTimes(1);
    expect(fake.experimentalForecasts).not.toHaveBeenCalled();
  });

  it("leaves the other runtimes running and logs a code when the interval is invalid", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = starters();
    startConfiguredRuntimes({ config: { DATABASE_URL: databaseUrl, REDIS_URL: "redis://127.0.0.1:6379" }, env: { STRENGTH_FORECASTS_ENABLED: "true", STRENGTH_FORECASTS_INTERVAL_HOURS: "48" }, starters: fake });
    expect(fake.calibration).toHaveBeenCalledTimes(1);
    expect(fake.experimentalForecasts).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(JSON.stringify({ event: "strength.forecasts.failed", code: "STRENGTH_FORECASTS_INTERVAL_INVALID" }));
    log.mockRestore();
  });
});
