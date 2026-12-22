import { describe, expect, it, vi } from "vitest";

import { createProductionEnrichmentExecutor } from "../../workers/data-sync/src/jobs/enrichment.js";
import { createLiveProviderFactories, startConfiguredRuntimes, type WorkerRuntimeStarters } from "../../workers/data-sync/src/main.js";

const connections = { DATABASE_URL: "postgresql://user:x@127.0.0.1:5432/db", REDIS_URL: "redis://127.0.0.1:6379" };
const keys = { FOOTBALL_DATA_API_TOKEN: "football-data-token", API_FOOTBALL_API_KEY: "api-football-key" };

function fakeStarters() {
  const close = vi.fn(async () => {});
  return {
    close,
    starters: {
      replay: vi.fn(() => ({ close })),
      backup: vi.fn(() => ({ close })),
      alerts: vi.fn(() => ({ close })),
      calibration: vi.fn(() => ({ close })),
      experimentalForecasts: vi.fn(() => ({ close })),
    } satisfies WorkerRuntimeStarters,
  };
}

describe("worker runtime composition", () => {
  it("runs backups, alerting and calibration without provider keys", () => {
    const { starters } = fakeStarters();
    const started = startConfiguredRuntimes({ config: connections, env: {}, starters });
    expect(started.names).toEqual(["backup", "alerts", "calibration", "experimentalForecasts"]);
    expect(starters.replay).not.toHaveBeenCalled();
  });

  it("keeps data sync off when only the API-Football key is present", () => {
    const { starters } = fakeStarters();
    startConfiguredRuntimes({ config: { ...connections, API_FOOTBALL_API_KEY: "value" }, env: {}, starters });
    expect(starters.replay).not.toHaveBeenCalled();
  });

  it.each([["without", undefined], ["with", keys.API_FOOTBALL_API_KEY]])("adds data sync %s the optional API-Football key", (_name, apiFootballApiKey) => {
    const { starters } = fakeStarters();
    const started = startConfiguredRuntimes({ config: { ...connections, ...keys, API_FOOTBALL_API_KEY: apiFootballApiKey }, env: {}, starters });
    expect(started.names).toEqual(["replay", "backup", "alerts", "calibration", "experimentalForecasts"]);
    expect(starters.replay).toHaveBeenCalledWith(expect.objectContaining({ footballDataApiToken: keys.FOOTBALL_DATA_API_TOKEN, apiFootballApiKey }));
  });

  it("treats API-Football as an unavailable provider without its key", () => {
    const factories = createLiveProviderFactories({ footballDataApiToken: "token" });
    expect(factories["football-data.org"]()).toBeDefined();
    expect(() => factories["api-football"]()).toThrowError(expect.objectContaining({ code: "PROVIDER_UNAVAILABLE", classification: "fallback" }));
  });

  it("denies enrichment without the key before touching the database or the request budget", async () => {
    const reserve = vi.fn();
    const execute = createProductionEnrichmentExecutor({ database: {} as never, apiFootballFactory: undefined, reserve });
    await expect(execute({ fixtureId: "fixture", endpoint: "LINEUPS", cutoff: "2026-12-22T12:00:00.000Z", policyVersion: "v1" })).resolves.toEqual({ status: "denied", reason: "UNKNOWN_CAPABILITY" });
    expect(reserve).not.toHaveBeenCalled();
  });

  it.each([["DATABASE_URL", []], ["REDIS_URL", ["experimentalForecasts"]]] as const)("starts nothing that needs the missing %s", (missing, names) => {
    const { starters } = fakeStarters();
    const started = startConfiguredRuntimes({ config: { ...connections, ...keys, [missing]: undefined }, env: {}, starters });
    expect(started.names).toEqual(names);
    for (const starter of [starters.replay, starters.backup, starters.alerts, starters.calibration]) expect(starter).not.toHaveBeenCalled();
  });

  it("omits a disabled runtime and closes every started one", () => {
    const { starters, close } = fakeStarters();
    const started = startConfiguredRuntimes({ config: connections, env: {}, starters: { ...starters, backup: () => undefined } });
    expect(started.names).toEqual(["alerts", "calibration", "experimentalForecasts"]);
    started.close();
    expect(close).toHaveBeenCalledTimes(3);
  });

  it("passes the queue prefix to alerting and calibration", () => {
    const { starters } = fakeStarters();
    startConfiguredRuntimes({ config: connections, env: { QUEUE_PREFIX: " custom " }, starters });
    expect(starters.alerts).toHaveBeenCalledWith(expect.objectContaining({ prefix: "custom" }));
    expect(starters.calibration).toHaveBeenCalledWith(expect.objectContaining({ prefix: "custom" }));
  });
});
