import { overlaySettings } from "@bet-stats/domain";

import type { PrismaClient } from "./client.js";

/** Reads the settings on every call, so a change on the site applies without a restart. */
export async function readSettingsEnv<E extends Readonly<Record<string, string | undefined>>>(database: Pick<PrismaClient, "operatorSetting">, env: E): Promise<E> {
  return overlaySettings(env, await database.operatorSetting.findMany({ select: { key: true, value: true } }));
}

/** True only for an explicit «off» on the site: a file calculated earlier must then stop showing numbers. */
export async function isExperimentalModelSwitchedOff(database: Pick<PrismaClient, "operatorSetting">): Promise<boolean> {
  const row = await database.operatorSetting.findUnique({ where: { key: "STRENGTH_FORECASTS_ENABLED" }, select: { value: true } });
  return row?.value === "false";
}
