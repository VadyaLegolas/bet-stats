/**
 * Settings the operator changes on the site instead of editing `.env`.
 *
 * A setting is an allow-listed environment variable: a stored value is laid over the environment, so every existing
 * reader keeps its own parsing and defaults. Secrets, addresses and the eligibility limits are never settings.
 */
import { DEFAULT_FORECAST_MODEL_VERSION, isForecastModelVersion } from "../forecast/model-version.js";

export const SETTING_KEYS = [
  "FORECAST_MODEL_VERSION",
  "STRENGTH_FORECASTS_ENABLED",
  "STRENGTH_FORECASTS_INTERVAL_HOURS",
  "DISPLAY_TIME_ZONE",
  "BACKUP_RETENTION_COUNT",
  "BACKUP_DRILL_INTERVAL_HOURS",
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];
/** Where the value in force comes from: the page, `.env`, or the default of the application. */
export type SettingSource = "SITE" | "ENV" | "DEFAULT";
export type SettingView = Readonly<{ key: SettingKey; value: string; source: SettingSource; updatedAt: string | null }>;
export type StoredSetting = Readonly<{ key: string; value: string }>;
type Env = Readonly<Record<string, string | undefined>>;

export type SettingsResponse = Readonly<{
  settings: readonly SettingView[];
  /** Presence only: a key itself never leaves the server. */
  keys: Readonly<{ footballData: boolean; apiFootball: boolean; openRouter: boolean; propLine: boolean; telegram: boolean }>;
  backupsConfigured: boolean;
  /** False while the past seasons of the experimental model have not been downloaded. */
  strengthHistoryReady: boolean;
}>;

export type SettingCommand =
  | Readonly<{ action: "set"; key: SettingKey; value: string }>
  | Readonly<{ action: "reset"; key: SettingKey }>;

const DEFAULTS: Readonly<Record<SettingKey, string>> = {
  FORECAST_MODEL_VERSION: DEFAULT_FORECAST_MODEL_VERSION,
  STRENGTH_FORECASTS_ENABLED: "false",
  STRENGTH_FORECASTS_INTERVAL_HOURS: "6",
  DISPLAY_TIME_ZONE: "Europe/Warsaw",
  BACKUP_RETENTION_COUNT: "14",
  BACKUP_DRILL_INTERVAL_HOURS: "168",
};

function isTimeZone(value: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const integerBetween = (minimum: number, maximum: number) => (value: string): boolean =>
  /^[1-9]\d{0,3}$/.test(value) && Number(value) >= minimum && Number(value) <= maximum;

const ACCEPTS: Readonly<Record<SettingKey, (value: string) => boolean>> = {
  FORECAST_MODEL_VERSION: isForecastModelVersion,
  STRENGTH_FORECASTS_ENABLED: (value) => value === "true" || value === "false",
  STRENGTH_FORECASTS_INTERVAL_HOURS: integerBetween(1, 24),
  DISPLAY_TIME_ZONE: isTimeZone,
  BACKUP_RETENTION_COUNT: integerBetween(1, 365),
  BACKUP_DRILL_INTERVAL_HOURS: integerBetween(1, 8_760),
};

export const isSettingKey = (value: unknown): value is SettingKey => typeof value === "string" && (SETTING_KEYS as readonly string[]).includes(value);

/** Parses the signed query of a write; anything unknown or out of range is null. */
export function parseSettingCommand(query: unknown): SettingCommand | null {
  const { action, key, value } = (query ?? {}) as Record<string, unknown>;
  if (!isSettingKey(key)) return null;
  if (action === "reset") return { action, key };
  return action === "set" && typeof value === "string" && ACCEPTS[key](value) ? { action, key, value } : null;
}

/** The environment with the stored settings laid over it. Unknown keys and unusable values are ignored. */
export function overlaySettings<E extends Env>(env: E, stored: readonly StoredSetting[]): E {
  const usable = stored.filter(({ key, value }) => isSettingKey(key) && ACCEPTS[key](value));
  return { ...env, ...Object.fromEntries(usable.map(({ key, value }) => [key, value])) };
}

export function describeSettings(env: Env, stored: readonly (StoredSetting & Readonly<{ updatedAt: Date }>)[]): readonly SettingView[] {
  return SETTING_KEYS.map((key): SettingView => {
    const row = stored.find((entry) => entry.key === key && ACCEPTS[key](entry.value));
    if (row) return { key, value: row.value, source: "SITE", updatedAt: row.updatedAt.toISOString() };
    const fromEnv = env[key]?.trim();
    return fromEnv && ACCEPTS[key](fromEnv)
      ? { key, value: fromEnv, source: "ENV", updatedAt: null }
      : { key, value: DEFAULTS[key], source: "DEFAULT", updatedAt: null };
  });
}

/** The zone in force for an environment that may already carry the stored settings. */
export function displayTimeZone(env: Env): string {
  const zone = env.DISPLAY_TIME_ZONE?.trim();
  return zone && isTimeZone(zone) ? zone : DEFAULTS.DISPLAY_TIME_ZONE;
}
