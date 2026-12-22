import { describe, expect, it } from "vitest";

import { readBackupConfig, resolveForecastModelSelection } from "@bet-stats/config";
import { SETTING_KEYS, describeSettings, displayTimeZone, overlaySettings, parseSettingCommand } from "@bet-stats/domain";

const updatedAt = new Date("2026-12-22T10:00:00.000Z");

describe("operator settings", () => {
  it("never lets a secret, an address or the eligibility limits become a setting", () => {
    for (const key of SETTING_KEYS) expect(key).not.toMatch(/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|URL|ORIGIN|PORT|DIR|ELIGIBILITY/);
    for (const key of ["OPENROUTER_API_KEY", "DATABASE_URL", "ELIGIBILITY_REGION", "BACKUP_DIR", "constructor", "__proto__"]) {
      expect(parseSettingCommand({ action: "set", key, value: "true" })).toBeNull();
      expect(parseSettingCommand({ action: "reset", key })).toBeNull();
    }
  });

  it.each([
    ["FORECAST_MODEL_VERSION", "dixon-coles-ensemble-v1", "latest"],
    ["STRENGTH_FORECASTS_ENABLED", "false", "TRUE"],
    ["STRENGTH_FORECASTS_INTERVAL_HOURS", "24", "25"],
    ["DISPLAY_TIME_ZONE", "Europe/Kyiv", "Europe/Nowhere"],
    ["BACKUP_RETENTION_COUNT", "365", "0"],
    ["BACKUP_DRILL_INTERVAL_HOURS", "8760", "1.5"],
  ])("accepts a usable %s and refuses another", (key, good, bad) => {
    expect(parseSettingCommand({ action: "set", key, value: good })).toEqual({ action: "set", key, value: good });
    expect(parseSettingCommand({ action: "set", key, value: bad })).toBeNull();
    expect(parseSettingCommand({ action: "set", key, value: [good] })).toBeNull();
    expect(parseSettingCommand({ action: "drop", key, value: good })).toBeNull();
  });

  it("lays stored values over the environment for the existing readers and ignores unusable rows", () => {
    const env = overlaySettings({ FORECAST_MODEL_VERSION: "poisson-ensemble-v1", BACKUP_ENABLED: "true" }, [
      { key: "FORECAST_MODEL_VERSION", value: "dixon-coles-ensemble-v2" },
      { key: "BACKUP_RETENTION_COUNT", value: "30" },
      { key: "BACKUP_DRILL_INTERVAL_HOURS", value: "soon" },
      { key: "DATABASE_URL", value: "postgresql://elsewhere" },
    ]);
    expect(resolveForecastModelSelection(env).modelVersion).toBe("dixon-coles-ensemble-v2");
    expect(readBackupConfig(env)).toMatchObject({ enabled: true, retentionCount: 30, drillIntervalHours: 168 });
    expect(env).not.toHaveProperty("DATABASE_URL");
  });

  it("says where each value comes from", () => {
    const view = describeSettings({ DISPLAY_TIME_ZONE: "UTC", BACKUP_RETENTION_COUNT: "many" }, [{ key: "FORECAST_MODEL_VERSION", value: "poisson-ensemble-v1", updatedAt }]);
    expect(view.map((entry) => entry.key)).toEqual([...SETTING_KEYS]);
    expect(view.find((entry) => entry.key === "FORECAST_MODEL_VERSION")).toEqual({ key: "FORECAST_MODEL_VERSION", value: "poisson-ensemble-v1", source: "SITE", updatedAt: updatedAt.toISOString() });
    expect(view.find((entry) => entry.key === "DISPLAY_TIME_ZONE")).toMatchObject({ value: "UTC", source: "ENV" });
    expect(view.find((entry) => entry.key === "BACKUP_RETENTION_COUNT")).toMatchObject({ value: "14", source: "DEFAULT" });
  });

  it("falls back to Warsaw for a missing or unusable zone", () => {
    expect([{}, { DISPLAY_TIME_ZONE: " " }, { DISPLAY_TIME_ZONE: "Mars/Base" }].map(displayTimeZone)).toEqual(Array(3).fill("Europe/Warsaw"));
    expect(displayTimeZone({ DISPLAY_TIME_ZONE: "Asia/Tbilisi" })).toBe("Asia/Tbilisi");
  });
});
