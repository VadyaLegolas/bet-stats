import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readBackupConfig } from "@bet-stats/config";
import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { runBackup, spawnBackupExec, type BackupExec } from "../../workers/data-sync/src/jobs/backup.js";
import { DRILL_CONTAINER_PREFIX, runBackupDrill } from "../../workers/data-sync/src/jobs/backup-drill.js";

const root = resolve(import.meta.dirname, "../..");
const databaseRoot = resolve(root, "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const postgresName = `bet-stats-backup-pg-${process.pid}-${Date.now()}`;
let database: PrismaClient;
let databaseUrl: string;
let backupDir: string;
const temporaryDirs: string[] = [];

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function waitFor(container: string, command: string[]): void {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      docker("exec", container, ...command);
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
  throw new Error(`${container} did not become ready`);
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "bet-stats-backup-"));
  temporaryDirs.push(dir);
  return dir;
}

type RecordedCall = Readonly<{ command: string; args: readonly string[]; code?: number | undefined; spawnError?: string | undefined }>;

/**
 * Records every real invocation (argv plus the observed exit code) while
 * keeping resolution deterministic on any host: bare `pg_dump` PATH probes fail
 * (forcing the docker-exec fallback the plan verifies), `printenv` can be
 * blocked to prove the fail-closed path, and the pre-rm cleanup inspect can be
 * forced to miss (exit 1) to reproduce the G-08-5 rename race at the exec
 * boundary on a live daemon.
 */
function recordingExec(options: { record: RecordedCall[]; blockPathProbe?: boolean; blockPrintenv?: boolean; failPreRmInspect?: boolean }): BackupExec {
  let inspectCount = 0;
  return {
    async run(command, args, execOptions) {
      if (command === "pg_dump" && options.blockPathProbe) {
        return { code: undefined, stdout: Buffer.alloc(0), stderr: "", spawnError: "ENOENT" };
      }
      if (command === "docker" && args[2] === "printenv" && options.blockPrintenv) {
        return { code: 1, stdout: Buffer.alloc(0), stderr: "env: no such variable" };
      }
      if (command === "docker" && args[0] === "inspect" && options.failPreRmInspect && inspectCount === 0) {
        inspectCount += 1;
        const forced = { code: 1, stdout: Buffer.alloc(0), stderr: `Error response from daemon: No such container: ${String(args[1] ?? "")}` };
        options.record.push({ command, args, code: forced.code });
        return forced;
      }
      if (command === "docker" && args[0] === "inspect") inspectCount += 1;
      const result = await spawnBackupExec.run(command, args, execOptions);
      options.record.push({ command, args, code: result.code, ...(result.spawnError ? { spawnError: result.spawnError } : {}) });
      return result;
    },
  };
}

function dumpFilesIn(dir: string): string[] {
  return readdirSync(dir).filter((name) => /^football_prediction-\d{8}T\d{6}Z\.dump$/.test(name));
}

function partialFilesIn(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith(".partial"));
}

describe("backup dump and receipt drill", () => {
  beforeAll(async () => {
    docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_USER=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    waitFor(postgresName, ["pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats"]);
    const postgresPort = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
    databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${postgresPort}/bet_stats`;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
    database = createPrismaClient(databaseUrl);
    // Older than the dump by construction: a dump name carries whole seconds only.
    await database.$executeRawUnsafe(`INSERT INTO "League" (id,name,"countryCode","createdAt","updatedAt") VALUES ('bk-league','Backup League','GB',now() - interval '1 minute',now());`);
    backupDir = tempDir();
  }, 120_000);

  afterAll(async () => {
    await database?.$disconnect();
    for (const dir of temporaryDirs) rmSync(dir, { recursive: true, force: true });
    try {
      docker("rm", "--force", "--volumes", postgresName);
    } catch {
      /* exact owned cleanup is best effort */
    }
  }, 30_000);

  it("produces one real non-empty dump and one durable SUCCEEDED receipt with the dump sha256", async () => {
    const record: RecordedCall[] = [];
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: backupDir, BACKUP_PG_CONTAINER: postgresName });

    const result = await runBackup({ config, database, databaseUrl, trigger: "MANUAL", exec: recordingExec({ record, blockPathProbe: true }) });

    expect(result.status).toBe("SUCCEEDED");
    const dumps = dumpFilesIn(backupDir);
    expect(dumps).toHaveLength(1);
    expect(dumps[0]).toMatch(/^football_prediction-\d{8}T\d{6}Z\.dump$/);
    const dumpPath = join(backupDir, dumps[0]!);
    const size = statSync(dumpPath).size;
    expect(size).toBeGreaterThan(0);
    expect(partialFilesIn(backupDir)).toHaveLength(0);

    const rows = await database.backupRun.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "SUCCEEDED",
      offsiteStatus: "NOT_CONFIGURED",
      trigger: "MANUAL",
      fileName: dumps[0],
      byteSize: BigInt(size),
      reason: null,
    });
    const recomputed = createHash("sha256").update(readFileSync(dumpPath)).digest("hex");
    expect(rows[0]!.sha256).toBe(recomputed);
    expect(result.sha256).toBe(recomputed);
    expect(rows[0]!.dbVersion).toContain("pg_dump (PostgreSQL)");

    const dumpCall = record.find((call) => call.args.includes("--format=custom"));
    expect(dumpCall, "pg_dump must be invoked through the docker-exec fallback").toBeDefined();
    expect(dumpCall!.args).toEqual(["exec", postgresName, "pg_dump", "--format=custom", "--no-password", "-U", "postgres", "-d", "bet_stats"]);
    const everything = JSON.stringify(record);
    expect(everything).not.toContain("postgresql://");
    expect(everything).not.toContain("postgres:postgres");
  }, 120_000);

  it("records FAILED and leaves no dump when the source database is unreachable", async () => {
    const dir = tempDir();
    const record: RecordedCall[] = [];
    const config = readBackupConfig({
      BACKUP_ENABLED: "true",
      BACKUP_DIR: dir,
      BACKUP_PG_CONTAINER: postgresName,
      BACKUP_PG_DB: "missing_database",
    });

    const result = await runBackup({ config, database, databaseUrl, trigger: "SCHEDULED", exec: recordingExec({ record, blockPathProbe: true }) });

    expect(result.status).toBe("FAILED");
    expect(result.reason).toBe("DUMP_FAILED");
    expect(dumpFilesIn(dir)).toHaveLength(0);
    expect(partialFilesIn(dir)).toHaveLength(0);

    const rows = await database.backupRun.findMany({ where: { status: "FAILED", reason: "DUMP_FAILED" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "FAILED", reason: "DUMP_FAILED", trigger: "SCHEDULED", byteSize: null, sha256: null });
  }, 120_000);

  it("fails closed with PG_IDENTITY_UNRESOLVED and invokes no dump when neither config nor container env supply the identity", async () => {
    const dir = tempDir();
    const record: RecordedCall[] = [];
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: dir, BACKUP_PG_CONTAINER: postgresName });

    const result = await runBackup({
      config,
      database,
      databaseUrl,
      trigger: "MANUAL",
      exec: recordingExec({ record, blockPathProbe: true, blockPrintenv: true }),
    });

    expect(result.status).toBe("FAILED");
    expect(result.reason).toBe("PG_IDENTITY_UNRESOLVED");
    expect(record.some((call) => call.args.includes("--format=custom"))).toBe(false);
    expect(dumpFilesIn(dir)).toHaveLength(0);

    const rows = await database.backupRun.findMany({ where: { reason: "PG_IDENTITY_UNRESOLVED" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "FAILED", byteSize: null, sha256: null });
  });

  it("restores the newest dump into an owned throwaway container and appends exactly one VERIFIED verification receipt", async () => {
    const record: RecordedCall[] = [];
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: backupDir, BACKUP_PG_CONTAINER: postgresName });

    const result = await runBackupDrill({ config, database, exec: recordingExec({ record }) });

    expect(result.overall, JSON.stringify({ failureReason: result.failureReason, checks: "see receipt" })).toBe("VERIFIED");
    expect(dumpFilesIn(backupDir)).toHaveLength(1);
    expect(result.backupFileName).toBe(dumpFilesIn(backupDir)[0]);

    const rows = await database.backupVerificationReceipt.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      overall: "VERIFIED",
      containerCleanup: "REMOVED",
      failureReason: null,
      backupFileName: dumpFilesIn(backupDir)[0],
    });
    expect(rows[0]!.restoreDurationMs).toBeGreaterThan(0);
    expect(rows[0]!.dbVersion).toContain("pg_restore (PostgreSQL)");
    const checks = rows[0]!.checks as Record<string, { state?: string; exitCode?: number }>;
    expect(checks.migrations?.state).toBe("AT_HEAD");
    expect(checks.restore?.exitCode).toBe(0);

    // Chain-integrity evidence (D-09) recorded in the receipt checks JSON.
    const chain = checks as unknown as Record<string, Record<string, { state?: string; delta?: number }>>;
    expect(checks.sourceCounts).toMatchObject({ League: 1 });
    expect(chain.nonEmpty?.League).toMatchObject({ state: "PASSED", source: 1, restored: 1 });
    expect(chain.nonEmpty?.Team?.state).toBe("SKIPPED");
    expect(chain.fkOrphans?.state).toBe("PASSED");
    expect(chain.curated?.state).toBe("PASSED");
    expect(chain.parity?.League).toMatchObject({ state: "PASSED", delta: 0 });

    const restoreCall = record.find((call) => call.command === "docker" && call.args.includes("pg_restore") && call.args.includes("--exit-on-error"));
    expect(restoreCall, "pg_restore must run with explicit identity and fail-closed flags").toBeDefined();
    expect(restoreCall!.args).toEqual(expect.arrayContaining(["--no-owner", "--no-privileges", "--exit-on-error", "--no-password", "-U", "postgres", "-d", "bet_stats"]));
    const deployCall = record.find((call) => call.args.includes("migrate") && call.args.includes("deploy"));
    expect(deployCall, "migrate deploy must run against the throwaway container").toBeDefined();
    expect(deployCall!.args).toEqual(expect.arrayContaining(["migrate", "deploy"]));
    // Credentials only via child env — never argv.
    const everything = JSON.stringify(record);
    expect(everything).not.toContain("POSTGRES_PASSWORD=");
    expect(everything).not.toContain("postgresql://");

    // The owned throwaway container must be gone from `docker ps --all` (T-08-10).
    const startCall = record.find((call) => call.command === "docker" && call.args[0] === "run" && call.args.some((arg) => String(arg).startsWith(DRILL_CONTAINER_PREFIX)));
    expect(startCall, "the drill must start its own uniquely named container").toBeDefined();
    const drillContainer = startCall!.args[startCall!.args.indexOf("--name") + 1]!;
    expect(drillContainer.startsWith(DRILL_CONTAINER_PREFIX)).toBe(true);
    expect(docker("ps", "--all", "--filter", `name=${drillContainer}`, "--format", "{{.Names}}")).toBe("");

    // The REMOVED verdict must be earned by inspect evidence on the live daemon
    // (G-08-5): inspect → rm → inspect by the exact recorded name, with the
    // pre-rm inspect really exiting 0 (object present) and the post-rm inspect
    // really exiting non-zero (object verifiably absent).
    const cleanupAudit = (rows[0]!.checks as Record<string, Record<string, unknown>>).containerCleanup;
    const inspectCalls = record.filter((call) => call.command === "docker" && call.args[0] === "inspect" && call.args.at(-1) === drillContainer);
    const rmCallIndex = record.findIndex((call) => call.command === "docker" && call.args[0] === "rm" && call.args.at(-1) === drillContainer);
    expect(inspectCalls.length, "one pre-rm and one post-rm inspect by the recorded name").toBeGreaterThanOrEqual(2);
    expect(rmCallIndex, "the rm must target the same recorded name").toBeGreaterThan(-1);
    expect(record.indexOf(inspectCalls[0]!)).toBeLessThan(rmCallIndex);
    expect(record.indexOf(inspectCalls.at(-1)!)).toBeGreaterThan(rmCallIndex);
    expect(inspectCalls[0]!.code, "the container must be verified present before rm").toBe(0);
    expect(inspectCalls.at(-1)!.code, "the container must be verified absent after rm").not.toBe(0);
    expect(cleanupAudit).toMatchObject({ containerName: drillContainer, preInspect: 0, verdict: "REMOVED" });
    expect(cleanupAudit!.rmExitCode).toBe(0);
    expect(cleanupAudit!.postInspect, "the receipt must persist the real post-rm exit code").not.toBe(0);
  }, 120_000);

  it("stays VERIFIED when rows are written after the dump it restores", async () => {
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: backupDir, BACKUP_PG_CONTAINER: postgresName });
    await database.$executeRawUnsafe(`INSERT INTO "League" (id,name,"countryCode","updatedAt") VALUES ('bk-late','Late League','GB',now());`);
    try {
      const result = await runBackupDrill({ config, database, exec: recordingExec({ record: [] }) });

      expect(result.failureReason).toBeUndefined();
      expect(result.overall).toBe("VERIFIED");
      const row = await database.backupVerificationReceipt.findUniqueOrThrow({ where: { id: result.drillId } });
      const checks = row.checks as unknown as Record<string, Record<string, { state?: string; source?: number; restored?: number }>>;
      expect(checks.parity?.League).toMatchObject({ state: "PASSED", source: 1, restored: 1 });
    } finally {
      // The receipt assertions of the following tests count only their own rows.
      await database.$executeRawUnsafe(`DELETE FROM "League" WHERE id = 'bk-late';`);
    }
  }, 120_000);

  it("persists FAILED containerCleanup with the drill overall untouched when the pre-rm identity check fails on a live daemon", async () => {
    const record: RecordedCall[] = [];
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: backupDir, BACKUP_PG_CONTAINER: postgresName });
    const before = await database.backupVerificationReceipt.count();

    // The rename race reproduced at the exec boundary: the recorded name stops
    // resolving before cleanup, while `rm --force` stays idempotent (exit 0).
    const result = await runBackupDrill({ config, database, exec: recordingExec({ record, failPreRmInspect: true }) });

    expect(result.overall, "cleanup outcome must never recolor the earned overall (D-11)").toBe("VERIFIED");
    expect(result.containerCleanup).toBe("FAILED");

    const rows = await database.backupVerificationReceipt.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ overall: "VERIFIED", containerCleanup: "FAILED" });
    const audit = (rows.at(-1)!.checks as Record<string, Record<string, unknown>>).containerCleanup;
    expect(audit).toMatchObject({ preInspect: 1, rmExitCode: 0, verdict: "FAILED" });

    // The best-effort rm still ran against the real daemon — no orphan is left behind.
    const startCall = record.find((call) => call.command === "docker" && call.args[0] === "run" && call.args.some((arg) => String(arg).startsWith(DRILL_CONTAINER_PREFIX)));
    expect(startCall, "the drill must start its own uniquely named container").toBeDefined();
    const drillContainer = startCall!.args[startCall!.args.indexOf("--name") + 1]!;
    expect(docker("ps", "--all", "--filter", `name=${drillContainer}`, "--format", "{{.Names}}")).toBe("");
  }, 120_000);

  it("records exactly one UNVERIFIED NO_BACKUP_FOUND receipt and starts no container for an empty BACKUP_DIR", async () => {
    const dir = tempDir();
    const record: RecordedCall[] = [];
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: dir, BACKUP_PG_CONTAINER: postgresName });
    const before = await database.backupVerificationReceipt.count();

    const result = await runBackupDrill({ config, database, exec: recordingExec({ record }) });

    expect(result.overall).toBe("UNVERIFIED");
    expect(result.failureReason).toBe("NO_BACKUP_FOUND");
    expect(result.containerCleanup).toBe("NOT_STARTED");
    expect(record.some((call) => call.command === "docker" && call.args[0] === "run")).toBe(false);

    const rows = await database.backupVerificationReceipt.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ overall: "UNVERIFIED", failureReason: "NO_BACKUP_FOUND", containerCleanup: "NOT_STARTED", backupFileName: null });
  }, 60_000);

  it("fails closed with PG_IDENTITY_UNRESOLVED and starts no container when neither config nor container env supply the identity", async () => {
    const record: RecordedCall[] = [];
    const config = readBackupConfig({ BACKUP_ENABLED: "true", BACKUP_DIR: backupDir, BACKUP_PG_CONTAINER: postgresName });
    const before = await database.backupVerificationReceipt.count();

    const result = await runBackupDrill({ config, database, exec: recordingExec({ record, blockPrintenv: true }) });

    expect(result.overall).toBe("UNVERIFIED");
    expect(result.failureReason).toBe("PG_IDENTITY_UNRESOLVED");
    expect(result.containerCleanup).toBe("NOT_STARTED");
    expect(record.some((call) => call.command === "docker" && call.args[0] === "run")).toBe(false);
    expect(record.some((call) => call.args.includes("pg_restore"))).toBe(false);

    const rows = await database.backupVerificationReceipt.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({ overall: "UNVERIFIED", failureReason: "PG_IDENTITY_UNRESOLVED", containerCleanup: "NOT_STARTED", backupFileName: dumpFilesIn(backupDir)[0] });
  }, 60_000);
});
