import { describe, expect, it, vi } from "vitest";

import { MODEL_VERSIONS } from "@bet-stats/domain";
import { parseSettingCommand, type SettingKey } from "@bet-stats/domain/settings";

import { DRILL_CHOICES, INTERVAL_CHOICES, MODEL_CHOICES, RETENTION_CHOICES, ZONE_CHOICES, loadSettings, saveSetting, withCurrent } from "./settings-model";

const data = { settings: [], keys: {}, backupsConfigured: false, strengthHistoryReady: true };
const answer = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("settings page model", () => {
  it("offers every model version and only values the server accepts", () => {
    expect(MODEL_CHOICES.map((choice) => choice.value).sort()).toEqual([...MODEL_VERSIONS].sort());
    const offered: readonly (readonly [SettingKey, readonly { value: string }[]])[] = [
      ["FORECAST_MODEL_VERSION", MODEL_CHOICES], ["STRENGTH_FORECASTS_INTERVAL_HOURS", INTERVAL_CHOICES], ["DISPLAY_TIME_ZONE", ZONE_CHOICES],
      ["BACKUP_RETENTION_COUNT", RETENTION_CHOICES], ["BACKUP_DRILL_INTERVAL_HOURS", DRILL_CHOICES],
    ];
    for (const [key, choices] of offered) for (const { value } of choices) expect(parseSettingCommand({ action: "set", key, value }), `${key}=${value}`).not.toBeNull();
    expect(INTERVAL_CHOICES.map((choice) => choice.label)).toEqual(["Каждый час", "Каждые 3 часа", "Каждые 6 часов", "Каждые 12 часов", "Каждые 24 часа"]);
  });

  it("keeps a value from .env that is not in the list", () => {
    expect(withCurrent(RETENTION_CHOICES, "14")).toBe(RETENTION_CHOICES);
    expect(withCurrent(RETENTION_CHOICES, "21").at(-1)).toEqual({ value: "21", label: "21" });
  });

  it("saves and resets through the signed query", async () => {
    const send = answer(200, data);
    expect(await saveSetting("DISPLAY_TIME_ZONE", "Europe/Kyiv", send)).toEqual({ ok: true, data });
    expect(await saveSetting("DISPLAY_TIME_ZONE", null, send)).toEqual({ ok: true, data });
    expect(vi.mocked(send).mock.calls.map(([url]) => url)).toEqual(["/internal-api/settings?action=set&key=DISPLAY_TIME_ZONE&value=Europe%2FKyiv", "/internal-api/settings?action=reset&key=DISPLAY_TIME_ZONE"]);
  });

  it("explains a failure and never shows it as saved", async () => {
    for (const status of [400, 404, 503]) expect(await saveSetting("BACKUP_RETENTION_COUNT", "7", answer(status))).toMatchObject({ ok: false });
    expect(await loadSettings(answer(503))).toBeNull();
    expect(await loadSettings(answer(200, { nothing: true }))).toBeNull();
  });
});
