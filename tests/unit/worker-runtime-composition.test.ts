import { describe, expect, it, vi } from "vitest";

import { startConfiguredRuntimes, type WorkerRuntimeStarters } from "../../workers/data-sync/src/main.js";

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

  it.each(Object.keys(keys))("keeps data sync off when only %s is present", (key) => {
    const { starters } = fakeStarters();
    startConfiguredRuntimes({ config: { ...connections, [key]: "value" }, env: {}, starters });
    expect(starters.replay).not.toHaveBeenCalled();
  });

  it("adds data sync once both provider keys are present", () => {
    const { starters } = fakeStarters();
    const started = startConfiguredRuntimes({ config: { ...connections, ...keys }, env: {}, starters });
    expect(started.names).toEqual(["replay", "backup", "alerts", "calibration", "experimentalForecasts"]);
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
