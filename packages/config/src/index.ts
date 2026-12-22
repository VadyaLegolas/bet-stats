import { z } from "zod";

import { DEFAULT_FORECAST_MODEL_VERSION, MODEL_VERSIONS, forecastConfigHashFor, type ForecastModelVersion } from "@bet-stats/domain";

export {
  DEFAULT_FRESHNESS_THRESHOLDS_MS,
  FreshnessConfigValidationError,
  readFreshnessThresholds,
} from "./freshness.js";
export type { FreshnessDataType, FreshnessThresholds } from "./freshness.js";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATA_PROVIDER_MODE: z.enum(["live", "deterministic"]).default("deterministic"),
  DATABASE_URL: z.string().startsWith("postgresql://").optional(),
  REDIS_URL: z.string().startsWith("redis://").optional(),
  FOOTBALL_DATA_API_TOKEN: z.string().min(1).optional(),
  // Optional everywhere: Compose passes an unset key as an empty string, which means "absent".
  API_FOOTBALL_API_KEY: z.string().optional().transform((value) => value?.trim() || undefined),
  FORECAST_MODEL_VERSION: z.enum(MODEL_VERSIONS).default(DEFAULT_FORECAST_MODEL_VERSION),
}).superRefine((value, context) => {
  if (value.NODE_ENV !== "production") return;

  if (value.DATA_PROVIDER_MODE !== "live") {
    context.addIssue({ code: "custom", path: ["DATA_PROVIDER_MODE"], message: "must be live in production" });
  }
  for (const key of ["DATABASE_URL", "REDIS_URL", "FOOTBALL_DATA_API_TOKEN"] as const) {
    if (!value[key]) {
      context.addIssue({ code: "custom", path: [key], message: "is required in production" });
    }
  }
});

export type ServerConfig = z.infer<typeof environmentSchema>;

export class ConfigValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid server configuration: ${issues.join("; ")}`);
    this.name = "ConfigValidationError";
    this.issues = issues;
  }
}

export function readServerConfig(input: Record<string, string | undefined>): ServerConfig {
  const result = environmentSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`);
    throw new ConfigValidationError(issues);
  }
  return result.data;
}

const forecastModelVersionSchema = z.enum(MODEL_VERSIONS).default(DEFAULT_FORECAST_MODEL_VERSION);

/**
 * Single connection point between environment and domain identity (D-01, D-03).
 *
 * An unknown value fails closed with `ConfigValidationError` instead of silently
 * falling back to the default model, and the config hash always matches the
 * selected version.
 */
export function resolveForecastModelSelection(input: Record<string, string | undefined>): { modelVersion: ForecastModelVersion; configHash: string } {
  const result = forecastModelVersionSchema.safeParse(input.FORECAST_MODEL_VERSION);
  if (!result.success) {
    throw new ConfigValidationError([`FORECAST_MODEL_VERSION: ${result.error.issues[0]?.message ?? "invalid forecast model version"}`]);
  }
  return { modelVersion: result.data, configHash: forecastConfigHashFor(result.data) };
}

const sensitiveKey = /(?:token|password|secret|api.?key|authorization|database.?url)/i;

export function redactSecrets(value: unknown, key = ""): unknown {
  if (sensitiveKey.test(key)) return "[REDACTED]";
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([entryKey, entryValue]) => [entryKey, redactSecrets(entryValue, entryKey)]));
  }
  return value;
}

export type DependencyReadiness = {
  ready: boolean;
  dependencies: {
    postgres: "ready" | "unavailable";
    redis: "ready" | "unavailable";
  };
};

export function dependencyReadiness(state: { postgres: boolean; redis: boolean }): DependencyReadiness {
  return {
    ready: state.postgres && state.redis,
    dependencies: {
      postgres: state.postgres ? "ready" : "unavailable",
      redis: state.redis ? "ready" : "unavailable",
    },
  };
}

export type PrivacyRetentionConfig = {
  subjectProviderMode?: "signed" | undefined;
  durationDays?: number | undefined;
  version?: string | undefined;
  effectiveAt?: string | undefined;
};

/**
 * Reads only explicit policy inputs. Invalid or absent inputs remain absent so
 * callers deterministically fail closed instead of guessing legal policy.
 */
export function readPrivacyRetentionConfig(input: Record<string, string | undefined>): PrivacyRetentionConfig {
  const duration = input.PRIVACY_RETENTION_DURATION_DAYS;
  const parsedDuration = duration === undefined ? undefined : Number(duration);
  const version = input.PRIVACY_RETENTION_POLICY_VERSION?.trim();
  const effectiveAt = input.PRIVACY_RETENTION_EFFECTIVE_AT?.trim();

  return {
    subjectProviderMode: input.PRIVACY_SUBJECT_PROVIDER_MODE === "signed" ? "signed" : undefined,
    durationDays: Number.isSafeInteger(parsedDuration) && (parsedDuration ?? 0) > 0 ? parsedDuration : undefined,
    version: version ? version : undefined,
    effectiveAt: effectiveAt ? effectiveAt : undefined,
  };
}

export type BackupConfig = {
  enabled: boolean;
  dir?: string | undefined;
  offsiteDir?: string | undefined;
  retentionCount?: number | undefined;
  drillIntervalHours?: number | undefined;
  pgBinDir?: string | undefined;
  pgContainer?: string | undefined;
  pgUser?: string | undefined;
  pgDb?: string | undefined;
};

export const DEFAULT_BACKUP_RETENTION_COUNT = 14;
export const DEFAULT_BACKUP_DRILL_INTERVAL_HOURS = 168;

function isAbsolutePath(value: string): boolean {
  // Drive-rooted (C:\ or C:/), POSIX root, or UNC-ish //server — nothing else counts.
  return /^(?:[A-Za-z]:[\\/]|[\\/]{1,2})/.test(value);
}

function readAbsoluteDirectory(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && isAbsolutePath(trimmed) ? trimmed : undefined;
}

function readNonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readBoundedInteger(value: string | undefined, minimum: number, maximum: number): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : undefined;
}

/**
 * Reads only explicit alerting inputs (opt-in per D-04 — mirrors readBackupConfig).
 * Invalid or absent inputs remain absent so callers deterministically fail closed
 * instead of guessing a webhook target. ALERT_WEBHOOK_URL is validated as an
 * https/http URL and is never logged. ALERT_* keys are deliberately absent from
 * the production-required superRefine: alerting is opt-in, so only shape
 * validation applies here.
 */
export type AlertConfig = {
  enabled: boolean;
  webhookUrl?: string | undefined;
  tickMs?: number | undefined;
  webhookTimeoutMs?: number | undefined;
};

function readHttpUrl(value: string | undefined): string | undefined {
  const trimmed = readNonEmpty(value);
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:" ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export type TelegramConfig = { botToken: string; chatId: string };

/** Value candidates go to Telegram only when both values are set; the token is never logged. */
export function readTelegramConfig(input: Record<string, string | undefined>): TelegramConfig | undefined {
  const botToken = readNonEmpty(input.TELEGRAM_BOT_TOKEN);
  const chatId = readNonEmpty(input.TELEGRAM_CHAT_ID);
  return botToken && /^\d+:[\w-]+$/.test(botToken) && chatId ? { botToken, chatId } : undefined;
}

export function readAlertsConfig(input: Record<string, string | undefined>): AlertConfig {
  return {
    enabled: input.ALERTS_ENABLED === "true" || input.ALERTS_ENABLED === "1",
    webhookUrl: readHttpUrl(input.ALERT_WEBHOOK_URL),
    tickMs: readBoundedInteger(input.ALERTS_TICK_MS, 60_000, 3_600_000),
    webhookTimeoutMs: readBoundedInteger(input.ALERTS_WEBHOOK_TIMEOUT_MS, 1_000, 60_000),
  };
}

/**
 * Reads only explicit backup inputs (opt-in per D-04). Invalid or absent inputs
 * remain absent so callers deterministically fail closed instead of guessing a
 * directory, a retention count, or a pg identity. BACKUP_* keys are deliberately
 * absent from the production-required superRefine: backups are opt-in, so only
 * shape validation applies here.
 */
export function readBackupConfig(input: Record<string, string | undefined>): BackupConfig {
  return {
    enabled: input.BACKUP_ENABLED === "true" || input.BACKUP_ENABLED === "1",
    dir: readAbsoluteDirectory(input.BACKUP_DIR),
    offsiteDir: readAbsoluteDirectory(input.BACKUP_OFFSITE_DIR),
    retentionCount: input.BACKUP_RETENTION_COUNT === undefined
      ? DEFAULT_BACKUP_RETENTION_COUNT
      : readBoundedInteger(input.BACKUP_RETENTION_COUNT, 1, 365),
    drillIntervalHours: input.BACKUP_DRILL_INTERVAL_HOURS === undefined
      ? DEFAULT_BACKUP_DRILL_INTERVAL_HOURS
      : readBoundedInteger(input.BACKUP_DRILL_INTERVAL_HOURS, 1, 8_760),
    pgBinDir: readNonEmpty(input.PG_BIN),
    pgContainer: readNonEmpty(input.BACKUP_PG_CONTAINER),
    pgUser: readNonEmpty(input.BACKUP_PG_USER),
    pgDb: readNonEmpty(input.BACKUP_PG_DB),
  };
}
