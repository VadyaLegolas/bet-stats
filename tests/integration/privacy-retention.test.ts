import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readPrivacyRetentionConfig } from "@bet-stats/config";
import {
  RETAINED_HISTORY_CATEGORIES,
  resolveApprovedRetentionSubject,
  resolveRetentionPolicy,
} from "@bet-stats/domain";
import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import {
  grantRetentionConsent,
  retainViewedResult,
  withdrawRetentionConsent,
} from "../../apps/api/src/modules/privacy/privacy.service.js";
import { purgeExpiredRetention } from "../../workers/data-sync/src/jobs/retention-purge.js";

describe("privacy retention policy", () => {
  it("is default deny when no approved inputs are configured", () => {
    const configuration = readPrivacyRetentionConfig({});

    expect(resolveRetentionPolicy(configuration)).toEqual({
      available: false,
      reason: "RETENTION_POLICY_UNAVAILABLE",
      missing: ["subjectProviderMode", "durationDays", "version", "effectiveAt"],
    });
  });

  it.each([
    ["subject provider", { PRIVACY_RETENTION_DURATION_DAYS: "30", PRIVACY_RETENTION_POLICY_VERSION: "policy-v1", PRIVACY_RETENTION_EFFECTIVE_AT: "2026-10-01T00:00:00.000Z" }],
    ["duration", { PRIVACY_SUBJECT_PROVIDER_MODE: "signed", PRIVACY_RETENTION_POLICY_VERSION: "policy-v1", PRIVACY_RETENTION_EFFECTIVE_AT: "2026-10-01T00:00:00.000Z" }],
    ["version", { PRIVACY_SUBJECT_PROVIDER_MODE: "signed", PRIVACY_RETENTION_DURATION_DAYS: "30", PRIVACY_RETENTION_EFFECTIVE_AT: "2026-10-01T00:00:00.000Z" }],
    ["effective date", { PRIVACY_SUBJECT_PROVIDER_MODE: "signed", PRIVACY_RETENTION_DURATION_DAYS: "30", PRIVACY_RETENTION_POLICY_VERSION: "policy-v1" }],
  ])("keeps durable opt-in unavailable when policy incomplete: %s", (_label, environment) => {
    expect(resolveRetentionPolicy(readPrivacyRetentionConfig(environment))).toMatchObject({ available: false });
  });

  it("returns an approved policy only when every explicit value is present", () => {
    const policy = resolveRetentionPolicy(readPrivacyRetentionConfig({
      PRIVACY_SUBJECT_PROVIDER_MODE: "signed",
      PRIVACY_RETENTION_DURATION_DAYS: "30",
      PRIVACY_RETENTION_POLICY_VERSION: "policy-v1",
      PRIVACY_RETENTION_EFFECTIVE_AT: "2026-10-01T00:00:00.000Z",
    }));

    expect(policy).toEqual({
      available: true,
      subjectProviderMode: "signed",
      durationDays: 30,
      version: "policy-v1",
      effectiveAt: "2026-10-01T00:00:00.000Z",
      coveredCategories: RETAINED_HISTORY_CATEGORIES,
    });
  });

  it.each(["ip", "cookie", "userAgent", "sessionId", "correlationId", "source", "log"])(
    "enforces identity rejection for ambient %s metadata",
    (field) => {
      expect(resolveApprovedRetentionSubject({
        mechanism: "ambient",
        [field]: "ambient-value",
      })).toEqual({ available: false, reason: "SUBJECT_IDENTITY_UNAVAILABLE" });
    },
  );

  it("accepts only a verified signed subject-provider assertion", () => {
    expect(resolveApprovedRetentionSubject({
      mechanism: "signed-subject-provider",
      subjectId: "opaque-subject",
      signatureVerified: true,
    })).toEqual({ available: true, subjectId: "opaque-subject" });
    expect(resolveApprovedRetentionSubject({
      mechanism: "signed-subject-provider",
      subjectId: "opaque-subject",
      signatureVerified: false,
    })).toEqual({ available: false, reason: "SUBJECT_IDENTITY_UNAVAILABLE" });
  });
});

const workspaceRoot = resolve(import.meta.dirname, "../..");
const databaseRoot = resolve(workspaceRoot, "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const containerName = `bet-stats-privacy-${process.pid}`;
let databaseUrl = "";
let database: PrismaClient;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function sql(statement: string): string[] {
  const output = docker("exec", containerName, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "bet_stats", "-At", "-c", statement);
  return output.length === 0 ? [] : output.split(/\r?\n/);
}

function waitForPostgres(targetContainer = containerName): void {
  let lastError: unknown;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      docker("exec", targetContainer, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats");
      return;
    } catch (error) {
      lastError = error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
  throw lastError;
}

describe("PostgreSQL startup readiness", () => {
  it("waits for the TCP listener when the entrypoint temporary server is socket-only", () => {
    const readinessContainer = `bet-stats-privacy-readiness-${randomUUID()}`;
    const ownerLabel = "gsd.phase06-readiness-owner";
    const initDirectory = mkdtempSync(join(tmpdir(), "bet-stats-privacy-init-"));
    // mkdtempSync creates 0700; the container entrypoint runs init scripts as a different
    // uid on Linux and cannot traverse the bind mount, so relax the directory mode.
    chmodSync(initDirectory, 0o755);
    writeFileSync(join(initDirectory, "hold-temp-server.sql"), "SELECT pg_sleep(8);\n");
    let containerStarted = false;

    try {
      docker(
        "run", "--detach", "--label", `${ownerLabel}=${readinessContainer}`, "--name", readinessContainer,
        "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats",
        "--mount", `type=bind,source=${initDirectory},target=/docker-entrypoint-initdb.d,readonly`, "postgres:18-alpine",
      );
      containerStarted = true;
      waitForPostgres(readinessContainer);

      expect(() => docker("exec", readinessContainer, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats")).not.toThrow();
    } finally {
      if (containerStarted) {
        try {
          const owner = docker("inspect", "--format", `{{index .Config.Labels "${ownerLabel}"}}`, readinessContainer);
          if (owner === readinessContainer) docker("rm", "--force", "--volumes", readinessContainer);
        } catch { /* Remove only when the exact diagnostic ownership label is verifiable. */ }
      }
      rmSync(initDirectory, { recursive: true, force: true });
    }
  }, 20_000);
});

describe("retained-view bounds migration", () => {
  it("quarantines legacy values accepted by the preceding PostgreSQL schema and erases them under the corrective migration", async () => {
    const legacyContainer = `bet-stats-privacy-legacy-${process.pid}`;
    let legacyDb: PrismaClient | undefined;
    try {
      docker("run", "--detach", "--name", legacyContainer, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
      waitForPostgres(legacyContainer);
      const port = docker("port", legacyContainer, "5432/tcp").split(":").at(-1);
      if (!port) throw new Error("Docker did not publish the PostgreSQL port for legacy container");
      const legacyDbUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;

      const migrationsRoot = resolve(databaseRoot, "prisma/migrations");
      for (const name of readdirSync(migrationsRoot).filter((entry) => !entry.endsWith(".toml") && entry < "20260924_retained_view_bounds").sort()) {
        const source = resolve(migrationsRoot, name, "migration.sql");
        execFileSync("docker", ["cp", source, `${legacyContainer}:/tmp/migration.sql`], { stdio: "pipe" });
        docker("exec", legacyContainer, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "bet_stats", "-c", "BEGIN", "-f", "/tmp/migration.sql", "-c", "COMMIT");
      }
      const legacySql = `
        INSERT INTO "RetentionSubject" (id, "providerMode", "subjectKey", "approvedAt", "createdAt") VALUES ('legacy-subject', 'SIGNED', 'legacy-key', now(), now());
        INSERT INTO "RetentionConsent" (id, "subjectId", "policyVersion", "policyEffectiveAt", "durationDays", "grantedAt", "expiresAt", "createdAt") VALUES ('legacy-consent', 'legacy-subject', 'legacy', now() - interval '1 day', 30, now(), now() + interval '30 days', now());
        INSERT INTO "RetainedViewHistory" (id, "subjectId", "consentId", "resourceType", "resourceId", "viewedAt", "expiresAt", "createdAt") VALUES ('legacy-invalid', 'legacy-subject', 'legacy-consent', 'LEGACY_RESOURCE', repeat('x', 129), now(), now() + interval '1 day', now());
      `;
      docker("exec", "-i", legacyContainer, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "bet_stats", "-c", legacySql);
      const bounds = resolve(migrationsRoot, "20260924_retained_view_bounds", "migration.sql");
      execFileSync("docker", ["cp", bounds, `${legacyContainer}:/tmp/bounds.sql`], { stdio: "pipe" });
      docker("exec", legacyContainer, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "bet_stats", "-f", "/tmp/bounds.sql");
      const output = docker("exec", legacyContainer, "psql", "-At", "-U", "postgres", "-d", "bet_stats", "-c", `SELECT (SELECT count(*) FROM "RetainedViewHistory") || ':' || (SELECT count(*) FROM "RetentionMigrationQuarantine" WHERE id='legacy-invalid');`);
      expect(output).toBe("0:1");

      // Apply the remaining migrations including 20260927_retention_quarantine_erasure
      for (const name of readdirSync(migrationsRoot).filter((entry) => !entry.endsWith(".toml") && entry > "20260924_retained_view_bounds").sort()) {
        const source = resolve(migrationsRoot, name, "migration.sql");
        execFileSync("docker", ["cp", source, `${legacyContainer}:/tmp/migration.sql`], { stdio: "pipe" });
        docker("exec", legacyContainer, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "bet_stats", "-f", "/tmp/migration.sql");
      }

      // Assert quarantine table is absent after corrective migration
      const quarantineTableCheck = docker("exec", legacyContainer, "psql", "-At", "-U", "postgres", "-d", "bet_stats", "-c", `SELECT to_regclass('public."RetentionMigrationQuarantine"');`);
      expect(quarantineTableCheck).toBe("");

      legacyDb = createPrismaClient(legacyDbUrl);

      // Seed reference data needed for manual odds and views
      docker("exec", "-i", legacyContainer, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "bet_stats", "-c", `
        INSERT INTO "League" (id, name, "countryCode", "createdAt", "updatedAt") VALUES ('legacy-league', 'Legacy League', 'LL', now(), now());
        INSERT INTO "Season" (id, "leagueId", label, "startsOn", "endsOn", "createdAt", "updatedAt") VALUES ('legacy-season', 'legacy-league', '2026', '2026-01-01', '2026-12-31', now(), now());
        INSERT INTO "Team" (id, name, "normalizedName", "countryCode", "createdAt", "updatedAt") VALUES
          ('legacy-home', 'Home', 'home', 'LL', now(), now()), ('legacy-away', 'Away', 'away', 'LL', now(), now());
        INSERT INTO "Fixture" (id, "leagueId", "seasonId", "homeTeamId", "awayTeamId", "kickoffUtc", status, "createdAt", "updatedAt") VALUES
          ('legacy-fixture', 'legacy-league', 'legacy-season', 'legacy-home', 'legacy-away', now() + interval '1 day', 'SCHEDULED', now(), now());
        INSERT INTO "ManualOddsSnapshot" (id, "fixtureId", market, "inputHash", source, receipt, "submittedAt", "createdAt") VALUES
          ('legacy-odds', 'legacy-fixture', 'ONE_X_TWO', 'legacy-input-hash', 'manual', '{}'::jsonb, now(), now());
        INSERT INTO "RetainedOddsHistory" (id, "subjectId", "consentId", "oddsSnapshotId", "retainedAt", "expiresAt", "createdAt") VALUES
          ('legacy-odds-hist', 'legacy-subject', 'legacy-consent', 'legacy-odds', now(), now() + interval '29 days', now());
        INSERT INTO "RetainedViewHistory" (id, "subjectId", "consentId", "resourceType", "resourceId", "viewedAt", "expiresAt", "createdAt") VALUES
          ('legacy-view-hist', 'legacy-subject', 'legacy-consent', 'RESULT', 'legacy-fixture', now(), now() + interval '29 days', now());
      `);

      const oddsBefore = await legacyDb.manualOddsSnapshot.findUniqueOrThrow({ where: { id: "legacy-odds" }, select: { id: true, inputHash: true } });
      expect(await legacyDb.retainedOddsHistory.count({ where: { subjectId: "legacy-subject" } })).toBe(1);
      expect(await legacyDb.retainedViewHistory.count({ where: { subjectId: "legacy-subject" } })).toBe(1);

      await withdrawRetentionConsent(legacyDb, "legacy-subject", { invalidate: async () => undefined }, new Date());

      expect(await legacyDb.retainedOddsHistory.count({ where: { subjectId: "legacy-subject" } })).toBe(0);
      expect(await legacyDb.retainedViewHistory.count({ where: { subjectId: "legacy-subject" } })).toBe(0);

      const oddsAfter = await legacyDb.manualOddsSnapshot.findUniqueOrThrow({ where: { id: "legacy-odds" }, select: { id: true, inputHash: true } });
      expect(oddsAfter).toEqual(oddsBefore);
    } finally {
      if (legacyDb) {
        await legacyDb.$disconnect().catch(() => undefined);
      }
      try { docker("rm", "--force", "--volumes", legacyContainer); } catch { /* owned container cleanup */ }
    }
  }, 180_000);
});

describe("privacy retention persistence", () => {
  beforeAll(() => {
    docker("run", "--detach", "--name", containerName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    waitForPostgres();
    const port = docker("port", containerName, "5432/tcp").split(":").at(-1);
    if (!port) throw new Error("Docker did not publish the PostgreSQL port");
    databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
      cwd: databaseRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "pipe",
    });
    database = createPrismaClient(databaseUrl);
    sql(`
      INSERT INTO "League" (id, name, "countryCode", "createdAt", "updatedAt") VALUES ('privacy-league', 'Privacy League', 'PL', now(), now());
      INSERT INTO "Season" (id, "leagueId", label, "startsOn", "endsOn", "createdAt", "updatedAt") VALUES ('privacy-season', 'privacy-league', '2026', '2026-01-01', '2026-12-31', now(), now());
      INSERT INTO "Team" (id, name, "normalizedName", "countryCode", "createdAt", "updatedAt") VALUES
        ('privacy-home', 'Home', 'home', 'PL', now(), now()), ('privacy-away', 'Away', 'away', 'PL', now(), now());
      INSERT INTO "Fixture" (id, "leagueId", "seasonId", "homeTeamId", "awayTeamId", "kickoffUtc", status, "createdAt", "updatedAt") VALUES
        ('privacy-fixture', 'privacy-league', 'privacy-season', 'privacy-home', 'privacy-away', now() + interval '1 day', 'SCHEDULED', now(), now());
      INSERT INTO "ManualOddsSnapshot" (id, "fixtureId", market, "inputHash", source, receipt, "submittedAt", "createdAt") VALUES
        ('privacy-odds', 'privacy-fixture', 'ONE_X_TWO', 'privacy-input', 'manual', '{}'::jsonb, now(), now());
    `);
  }, 180_000);

  afterAll(() => {
    void database?.$disconnect();
    try { docker("rm", "--force", "--volumes", containerName); } catch { /* owned-container cleanup is best effort */ }
  });

  it("default deny creates no personal history without active consent", () => {
    sql(`INSERT INTO "RetentionSubject" (id, "providerMode", "subjectKey", "approvedAt", "createdAt") VALUES ('deny-subject', 'SIGNED', 'deny-key', now(), now());`);
    expect(() => sql(`INSERT INTO "RetainedViewHistory" (id, "subjectId", "consentId", "resourceType", "resourceId", "viewedAt", "expiresAt", "createdAt") VALUES ('deny-view', 'deny-subject', 'missing-consent', 'RESULT', 'privacy-fixture', now(), now() + interval '1 day', now());`)).toThrow();
    expect(sql(`SELECT count(*) FROM "RetainedViewHistory" WHERE "subjectId"='deny-subject';`)).toEqual(["0"]);
  });

  it("keeps the association boundary separate and completely deletable", () => {
    sql(`
      INSERT INTO "RetentionSubject" (id, "providerMode", "subjectKey", "approvedAt", "createdAt") VALUES ('active-subject', 'SIGNED', 'active-key', now(), now());
      INSERT INTO "RetentionConsent" (id, "subjectId", "policyVersion", "policyEffectiveAt", "durationDays", "grantedAt", "expiresAt", "createdAt") VALUES ('active-consent', 'active-subject', 'test-policy', now() - interval '1 day', 30, now(), now() + interval '30 days', now());
      INSERT INTO "RetainedOddsHistory" (id, "subjectId", "consentId", "oddsSnapshotId", "retainedAt", "expiresAt", "createdAt") VALUES ('active-odds', 'active-subject', 'active-consent', 'privacy-odds', now(), now() + interval '29 days', now());
      INSERT INTO "RetainedViewHistory" (id, "subjectId", "consentId", "resourceType", "resourceId", "viewedAt", "expiresAt", "createdAt") VALUES ('active-view', 'active-subject', 'active-consent', 'RESULT', 'privacy-fixture', now(), now() + interval '29 days', now());
    `);
    expect(sql(`SELECT (SELECT count(*) FROM "RetainedOddsHistory") || ':' || (SELECT count(*) FROM "RetainedViewHistory");`)).toEqual(["1:1"]);

    sql(`DELETE FROM "RetentionSubject" WHERE id='active-subject';`);
    expect(sql(`SELECT (SELECT count(*) FROM "RetainedOddsHistory") || ':' || (SELECT count(*) FROM "RetainedViewHistory") || ':' || (SELECT count(*) FROM "ManualOddsSnapshot" WHERE id='privacy-odds');`)).toEqual(["0:0:1"]);
  });

  it("expiry denies new personal associations", () => {
    sql(`
      INSERT INTO "RetentionSubject" (id, "providerMode", "subjectKey", "approvedAt", "createdAt") VALUES ('expired-subject', 'SIGNED', 'expired-key', now() - interval '3 days', now());
      INSERT INTO "RetentionConsent" (id, "subjectId", "policyVersion", "policyEffectiveAt", "durationDays", "grantedAt", "expiresAt", "createdAt") VALUES ('expired-consent', 'expired-subject', 'expired-policy', now() - interval '3 days', 1, now() - interval '2 days', now() - interval '1 day', now());
    `);
    expect(() => sql(`INSERT INTO "RetainedViewHistory" (id, "subjectId", "consentId", "resourceType", "resourceId", "viewedAt", "expiresAt", "createdAt") VALUES ('expired-view', 'expired-subject', 'expired-consent', 'RESULT', 'privacy-fixture', now(), now() + interval '1 hour', now());`)).toThrow();
  });

  it("keeps immutable schema free of reverse subject links", () => {
    const forbidden = sql(`
      SELECT "table_name" || '.' || "column_name"
      FROM information_schema.columns
      WHERE table_schema='public'
        AND "table_name" IN ('ForecastSnapshot','ForecastMarket','ManualOddsSnapshot','ManualOddsSelection','ValueReceipt','SettlementReceipt','ForecastScore','ValueSettlement')
        AND lower("column_name") ~ '(subject|session|correlation|consent)'
      ORDER BY 1;
    `);
    expect(forbidden).toEqual([]);
  });

  it("consent transaction creates an active versioned grant under the subject lock", async () => {
    const granted = await grantRetentionConsent(database, {
      subjectId: "transaction-subject",
      subjectKey: "transaction-key",
      policy: { version: "test-policy-v1", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 },
      now: new Date("2026-09-20T12:00:00.000Z"),
    });
    expect(granted).toMatchObject({ status: "ON", policyVersion: "test-policy-v1" });
    expect(await database.retentionConsent.count({ where: { subjectId: "transaction-subject", revokedAt: null } })).toBe(1);
  });

  it("superseded policy consent cannot authorize new retained history", async () => {
    await grantRetentionConsent(database, {
      subjectId: "superseded-subject",
      subjectKey: "superseded-key",
      policy: { version: "policy-v1", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 },
      now: new Date("2026-09-20T12:00:00.000Z"),
    });

    await expect(retainViewedResult(database, {
      subjectId: "superseded-subject",
      resourceType: "RESULT",
      resourceId: "privacy-fixture",
      policy: { version: "policy-v2", effectiveAt: "2026-09-15T00:00:00.000Z", durationDays: 14 },
      now: new Date("2026-09-20T12:01:00.000Z"),
    })).rejects.toMatchObject({ code: "RETENTION_DENIED" });
  });

  it("withdrawal race converges with a retained write and removes every link", async () => {
    await grantRetentionConsent(database, {
      subjectId: "race-subject", subjectKey: "race-key",
      policy: { version: "race-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 },
      now: new Date("2026-09-20T12:00:00.000Z"),
    });
    const before = await database.manualOddsSnapshot.findUniqueOrThrow({ where: { id: "privacy-odds" }, select: { id: true, inputHash: true } });
    const invalidated: string[] = [];
    await Promise.allSettled([
      retainViewedResult(database, { subjectId: "race-subject", resourceType: "RESULT", resourceId: "privacy-fixture", policy: { version: "race-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 }, now: new Date("2026-09-20T12:01:00.000Z") }),
      withdrawRetentionConsent(database, "race-subject", { invalidate: async (subjectId) => { invalidated.push(subjectId); } }, new Date("2026-09-20T12:01:00.000Z")),
    ]);
    expect(await database.retainedViewHistory.count({ where: { subjectId: "race-subject" } })).toBe(0);
    expect(await database.retainedOddsHistory.count({ where: { subjectId: "race-subject" } })).toBe(0);
    expect((await database.retentionSubject.findUniqueOrThrow({ where: { id: "race-subject" } })).retentionBlockedAt).not.toBeNull();
    expect(invalidated).toEqual(["race-subject"]);
    expect(await database.manualOddsSnapshot.findUniqueOrThrow({ where: { id: "privacy-odds" }, select: { id: true, inputHash: true } })).toEqual(before);
  });

  it("future deny rejects retained writes after withdrawal", async () => {
    await expect(retainViewedResult(database, { subjectId: "race-subject", resourceType: "RESULT", resourceId: "privacy-fixture", policy: { version: "race-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 }, now: new Date("2026-09-20T12:02:00.000Z") })).rejects.toMatchObject({ code: "RETENTION_DENIED" });
  });

  it("unlinkable immutable facts survive rollback-safe withdrawal", async () => {
    const rollbackNow = new Date();
    await grantRetentionConsent(database, {
      subjectId: "rollback-subject", subjectKey: "rollback-key",
      policy: { version: "rollback-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 },
      now: rollbackNow,
    });
    await retainViewedResult(database, { subjectId: "rollback-subject", resourceType: "RESULT", resourceId: "privacy-fixture", policy: { version: "rollback-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 30 }, now: rollbackNow });
    await expect(withdrawRetentionConsent(database, "rollback-subject", { invalidate: async () => { throw new Error("cache unavailable"); } })).rejects.toMatchObject({ code: "WITHDRAWAL_FAILED" });
    expect(await database.retainedViewHistory.count({ where: { subjectId: "rollback-subject" } })).toBe(1);
    expect((await database.retentionSubject.findUniqueOrThrow({ where: { id: "rollback-subject" } })).retentionBlockedAt).toBeNull();
  });

  it("purges expiry-bound personal links and writes durable audit counts", async () => {
    const purgeNow = new Date();
    await grantRetentionConsent(database, {
      subjectId: "purge-subject", subjectKey: "purge-key",
      policy: { version: "purge-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 1 },
      now: purgeNow,
    });
    const view = await retainViewedResult(database, { subjectId: "purge-subject", resourceType: "RESULT", resourceId: "privacy-fixture", policy: { version: "purge-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 1 }, now: purgeNow });
    sql(`INSERT INTO "RetainedOddsHistory" (id, "subjectId", "consentId", "oddsSnapshotId", "retainedAt", "expiresAt", "createdAt")
         VALUES ('purge-odds-hist', 'purge-subject', (SELECT id FROM "RetentionConsent" WHERE "subjectId"='purge-subject' LIMIT 1), 'privacy-odds', now(), now() + interval '5 seconds', now());`);

    const oddsBefore = await database.manualOddsSnapshot.findUniqueOrThrow({ where: { id: "privacy-odds" }, select: { id: true, inputHash: true } });
    const result = await purgeExpiredRetention(database, view.expiresAt);

    expect(result.viewsDeleted).toBeGreaterThanOrEqual(1);
    expect(result.oddsDeleted).toBeGreaterThanOrEqual(1);
    expect(await database.retainedViewHistory.count({ where: { subjectId: "purge-subject" } })).toBe(0);
    expect(await database.retainedOddsHistory.count({ where: { subjectId: "purge-subject" } })).toBe(0);

    const audit = await database.$queryRaw<Array<{ oddsDeleted: number; viewsDeleted: number }>>`SELECT "oddsDeleted", "viewsDeleted" FROM "RetentionPurgeAudit" WHERE id = ${result.auditId}`;
    expect(audit).toEqual([{ oddsDeleted: result.oddsDeleted, viewsDeleted: result.viewsDeleted }]);

    const oddsAfter = await database.manualOddsSnapshot.findUniqueOrThrow({ where: { id: "privacy-odds" }, select: { id: true, inputHash: true } });
    expect(oddsAfter).toEqual(oddsBefore);
  });

  it("deletes a personal association at its exact PostgreSQL expiresAt boundary", async () => {
    const boundaryNow = new Date();
    await grantRetentionConsent(database, {
      subjectId: "boundary-subject", subjectKey: "boundary-key",
      policy: { version: "boundary-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 1 },
      now: boundaryNow,
    });
    const view = await retainViewedResult(database, {
      subjectId: "boundary-subject", resourceType: "RESULT", resourceId: "privacy-fixture",
      policy: { version: "boundary-policy", effectiveAt: "2026-09-01T00:00:00.000Z", durationDays: 1 },
      now: boundaryNow,
    });
    await purgeExpiredRetention(database, view.expiresAt);
    expect(await database.retainedViewHistory.count({ where: { id: view.id } })).toBe(0);
  });
});
