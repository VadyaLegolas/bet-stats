import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { insertPaperTradeRow, seedJournalCandidate, type JournalCandidate, type JournalSeedOptions, type PaperTradeRowInput } from "../helpers/journal-seed.js";
import {
  buildCoreValueReceipt,
  insertScannerReceipt,
  insertScannerReceiptUnguarded,
  seedScannerFixture,
  seedScannerOdds,
} from "../helpers/scanner-seed.js";

/**
 * Phase 16: every rule of the PaperTrade table, proven by direct SQL that bypasses the journal service (D-05, D-07, D-20,
 * D-21). The schema is applied with `prisma migrate deploy` only, on a disposable container owned by this file; the
 * development database is never touched.
 */

const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const postgresName = `bet-stats-p16-schema-pg-${process.pid}`;
const HOUR = 3_600_000;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function waitFor(container: string, command: string[]): void {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { docker("exec", container, ...command); return; }
    catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); }
  }
  throw new Error(`${container} did not become ready`);
}

let databaseUrl = "";
let database: PrismaClient;
let first: PrismaClient;
let second: PrismaClient;

const candidate = (prefix: string, options: Omit<JournalSeedOptions, "prefix"> = {}): Promise<JournalCandidate> => seedJournalCandidate(database, { prefix, ...options });

/** A first flat record of the candidate; a test deviates through the overrides only. */
const row = (from: JournalCandidate, id: string, overrides: Partial<PaperTradeRowInput> = {}): PaperTradeRowInput => ({
  id: `${from.seed.prefix}-${id}`, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId, ...overrides,
});

const KELLY = { stakeMode: "KELLY", kellyVersion: "kelly-v1", kellyFraction: "QUARTER", kellyOptimalFraction: "0.31", bankrollBasisUnits: "100", stakeUnits: "7.75" } as const;
const CANCEL = { action: "CANCEL", stakeUnits: null } as const;
const supersedes = (from: JournalCandidate, id: string) => ({ supersedesPaperTradeId: `${from.seed.prefix}-${id}`, correctionReason: "CHANGED_MIND" }) as const;

const insert = (input: PaperTradeRowInput): Promise<number> => insertPaperTradeRow(database, input);
const violates = (constraint: string): RegExp => new RegExp(`violates check constraint "${constraint}"`);

async function storedRows(fixtureId: string): Promise<Array<{ id: string; stakeMode: string; action: string; slotRevision: number; stakeUnits: string | null }>> {
  return database.$queryRawUnsafe(
    `SELECT id,"stakeMode",action,"slotRevision","stakeUnits" FROM "PaperTrade" WHERE "fixtureId"=$1 ORDER BY "stakeMode","slotRevision",id`,
    fixtureId,
  );
}

/** The insert is refused with exactly this database message and leaves the fixture's rows unchanged. */
async function expectRefused(input: PaperTradeRowInput, message: RegExp): Promise<void> {
  const before = await storedRows(input.fixtureId);
  await expect(insert(input), `${input.id} must be refused with ${message}`).rejects.toThrow(message);
  expect(await storedRows(input.fixtureId)).toEqual(before);
}

/** Moves the kickoff of a seeded fixture; Fixture is the one table of this seed that may change. */
async function moveKickoff(fixtureId: string, kickoff: Date): Promise<void> {
  await database.$executeRawUnsafe(`UPDATE "Fixture" SET "kickoffUtc"=($2::timestamptz AT TIME ZONE 'UTC') WHERE id=$1`, fixtureId, kickoff.toISOString());
}

async function insertResultVersion(from: JournalCandidate): Promise<void> {
  const observation = `${from.seed.prefix}-result-obs`;
  await database.$executeRawUnsafe(
    `INSERT INTO "SourceObservation" (id,provider,"endpointFamily","externalIdentity","observedAt","payloadHash","rawPayload","payloadBytes") VALUES ($1,'test','RESULTS',$2,now(),$3,'{}',2)`,
    observation, from.seed.fixtureId, `${observation}-hash`,
  );
  await database.$executeRawUnsafe(
    `INSERT INTO "ResultVersion" (id,"fixtureId","observationId","effectiveAt","observedAt","homeGoals","awayGoals",status,revision) VALUES ($1,$2,$3,now(),now(),1,0,'FINISHED',1)`,
    `${from.seed.prefix}-result`, from.seed.fixtureId, observation,
  );
}

async function databaseClockMs(): Promise<number> {
  const rows = await database.$queryRawUnsafe<Array<{ ms: number }>>(`SELECT floor(extract(epoch FROM clock_timestamp())*1000)::float8 AS ms`);
  return rows[0]!.ms;
}

/** Resolves once a backend of the test database waits for an advisory lock. */
async function waitForBlockedAdvisoryLock(): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const rows = await database.$queryRawUnsafe<Array<{ waiting: number }>>(`SELECT count(*)::int AS waiting FROM pg_locks WHERE locktype='advisory' AND NOT granted`);
    if (rows[0]!.waiting > 0) return;
    await new Promise((retry) => setTimeout(retry, 25));
  }
  throw new Error("the second writer never waited for the advisory lock");
}

/**
 * Forces the interleaving of two writers: the first inserts and keeps its transaction open, the second inserts and waits on
 * the advisory lock of the trigger, and only then the first commits. Returns the outcome of both transactions.
 */
async function interleave(
  winner: PaperTradeRowInput,
  loser: PaperTradeRowInput,
  loserIsolation: "ReadCommitted" | "RepeatableRead" = "ReadCommitted",
): Promise<[PromiseSettledResult<void>, PromiseSettledResult<void>]> {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((open) => { release = open; });
  let inserted: () => void = () => undefined;
  const winnerInserted = new Promise<void>((done) => { inserted = done; });
  let snapshotTaken: () => void = () => undefined;
  const loserSnapshot = new Promise<void>((done) => { snapshotTaken = done; });

  const loserTransaction = async (): Promise<void> => {
    await second.$transaction(async (transaction) => {
      // Under REPEATABLE READ this first statement fixes a snapshot that cannot see the winner.
      await transaction.$queryRawUnsafe(`SELECT count(*)::int AS rows FROM "PaperTrade"`);
      snapshotTaken();
      await winnerInserted;
      await insertPaperTradeRow(transaction, loser);
    }, { isolationLevel: loserIsolation, maxWait: 10_000, timeout: 20_000 });
  };
  const losing = loserTransaction();
  // A handler is attached at once: the loser may fail before it is awaited below.
  const losingOutcome = Promise.allSettled([losing]);
  await loserSnapshot;

  const winning = first.$transaction(async (transaction) => {
    await insertPaperTradeRow(transaction, winner);
    inserted();
    await gate;
  }, { maxWait: 10_000, timeout: 20_000 });
  const winningOutcome = Promise.allSettled([winning]);
  try {
    await Promise.race([winnerInserted, winning]);
    await waitForBlockedAdvisoryLock();
  } finally {
    release();
  }
  const [[won], [lost]] = await Promise.all([winningOutcome, losingOutcome]);
  return [won!, lost!];
}

describe("PaperTrade constraints on real PostgreSQL, by direct SQL", () => {
  beforeAll(() => {
    docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    waitFor(postgresName, ["pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats"]);
    const port = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
    databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: "pipe" });
    database = createPrismaClient(databaseUrl);
    first = createPrismaClient(databaseUrl);
    second = createPrismaClient(databaseUrl);
  }, 240_000);

  afterAll(async () => {
    await Promise.all([database?.$disconnect(), first?.$disconnect(), second?.$disconnect()]);
    try { docker("rm", "--force", "--volumes", postgresName); } catch { /* exact owned cleanup */ }
  }, 60_000);

  describe("append-only storage (D-20)", () => {
    it("rejects UPDATE and DELETE as immutable and keeps the row", async () => {
      const subject = await candidate("immutable");
      await expect(insert(row(subject, "flat"))).resolves.toBe(1);
      const stored = await database.paperTrade.findUniqueOrThrow({ where: { id: "immutable-flat" } });

      for (const assignment of [`"stakeUnits"='9'`, `action='CANCEL'`, `"slotRevision"=2`, `"recordedAt"=now()`, `receipt='{}'::jsonb`]) {
        await expect(database.$executeRawUnsafe(`UPDATE "PaperTrade" SET ${assignment} WHERE id=$1`, stored.id), assignment).rejects.toThrow(/PaperTrade is immutable/);
      }
      await expect(database.$executeRawUnsafe(`DELETE FROM "PaperTrade" WHERE id=$1`, stored.id)).rejects.toThrow(/PaperTrade is immutable/);
      expect(await database.paperTrade.findUniqueOrThrow({ where: { id: stored.id } })).toEqual(stored);
    });

    it("restricts deletion on every foreign key (confdeltype r)", async () => {
      const keys = await database.$queryRawUnsafe<Array<{ column: string; target: string; confdeltype: string }>>(
        `SELECT a.attname::text AS "column", t.relname::text AS target, c.confdeltype::text AS confdeltype
         FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
         JOIN pg_class t ON t.oid=c.confrelid
         WHERE c.conrelid='"PaperTrade"'::regclass AND c.contype='f'
         ORDER BY 1`,
      );
      expect(keys).toEqual([
        { column: "fixtureId", target: "Fixture", confdeltype: "r" },
        { column: "supersedesPaperTradeId", target: "PaperTrade", confdeltype: "r" },
        { column: "valueReceiptId", target: "ValueReceipt", confdeltype: "r" },
      ]);
    });

    it("keeps unique indexes on the slot revision and on the predecessor", async () => {
      const indexes = await database.$queryRawUnsafe<Array<{ name: string; definition: string }>>(
        `SELECT indexname::text AS name, indexdef AS definition FROM pg_indexes WHERE tablename='PaperTrade' AND indexdef LIKE 'CREATE UNIQUE INDEX%' ORDER BY 1`,
      );
      expect(indexes.map((index) => index.name)).toEqual(["PaperTrade_pkey", "PaperTrade_slot_revision_key", "PaperTrade_supersedesPaperTradeId_key"]);
      expect(indexes[1]!.definition).toContain(`("fixtureId", market, selection, "stakeMode", "slotRevision")`);
      expect(indexes[2]!.definition).toContain(`("supersedesPaperTradeId")`);
    });

    it("replaces a client recordedAt with the database clock", async () => {
      const subject = await candidate("clock");
      const before = await databaseClockMs();
      await insert(row(subject, "flat", { recordedAt: "2025-01-01T00:00:00.000Z" }));
      const after = await databaseClockMs();
      const stored = await database.$queryRawUnsafe<Array<{ ms: number }>>(`SELECT (extract(epoch FROM "recordedAt")*1000)::float8 AS ms FROM "PaperTrade" WHERE id=$1`, "clock-flat");
      expect(stored[0]!.ms).toBeGreaterThanOrEqual(before);
      expect(stored[0]!.ms).toBeLessThanOrEqual(after);
    });
  });

  describe("lineage (D-05)", () => {
    it.each([
      ["a NO_VALUE receipt", "lineage-novalue", { outcome: "NO_VALUE" }],
      ["a BACKTEST snapshot", "lineage-backtest", { origin: "BACKTEST" }],
      ["an INITIAL snapshot", "lineage-initial", { kind: "INITIAL" }],
    ] as const)("refuses a row for %s as a lineage mismatch", async (_label, prefix, options) => {
      const subject = await candidate(prefix, options);
      await expectRefused(row(subject, "flat"), /paper trade lineage mismatch/);
    });

    it.each(["BUILDING", "FAILED"] as const)("refuses a row whose snapshot is %s, not ISSUED, as a lineage mismatch", async (state) => {
      const prefix = `lineage-${state.toLowerCase()}`;
      const seed = await seedScannerFixture(database, { prefix, kickoff: new Date(Date.now() + 2 * HOUR), forecast: { state } });
      const odds = await seedScannerOdds(database, seed, { market: "ONE_X_TWO", selections: [["HOME", "2.4"], ["DRAW", "3.3"], ["AWAY", "3.1"]], tag: "journal" });
      // The receipt guard of newer phases cannot accept such a pair, so this one receipt is seeded with the trigger bracketed.
      const receiptId = await insertScannerReceiptUnguarded(database, seed, buildCoreValueReceipt(seed, odds, "ONE_X_TWO", "HOME"));
      await expectRefused(row({ seed, odds, receiptId }, "flat"), /paper trade lineage mismatch/);
    });

    it("refuses a row that disagrees with its receipt or with its own receipt document", async () => {
      const subject = await candidate("lineage-identity");
      const elsewhere = await candidate("lineage-elsewhere");
      const claims = { valueReceiptId: subject.receiptId, action: "RECORD", stakeMode: "FLAT", stakeUnits: "1" };
      const deviations: ReadonlyArray<Partial<PaperTradeRowInput>> = [
        { valueReceiptId: "lineage-identity-missing-receipt" },
        { fixtureId: elsewhere.seed.fixtureId },
        { market: "BTTS" },
        { selection: "DRAW" },
        { receipt: { ...claims, valueReceiptId: elsewhere.receiptId } },
        { receipt: { ...claims, action: "CANCEL" } },
        { receipt: { ...claims, stakeMode: "KELLY" } },
        { receipt: { ...claims, stakeUnits: "2" } },
        { receipt: {} },
      ];
      for (const [position, deviation] of deviations.entries()) {
        await expectRefused(row(subject, `deviation-${position}`, deviation), /paper trade lineage mismatch/);
      }
      expect(await storedRows(subject.seed.fixtureId)).toEqual([]);
      expect(await storedRows(elsewhere.seed.fixtureId)).toEqual([]);
      // The undeviated row is accepted: each refusal above was caused by its one deviation.
      await expect(insert(row(subject, "flat", { receipt: claims }))).resolves.toBe(1);
    });
  });

  describe("timing (D-21)", () => {
    it("refuses a record and a cancel after kickoff", async () => {
      const started = await candidate("kickoff-past", { kickoff: new Date(Date.now() - HOUR) });
      await expectRefused(row(started, "flat"), /paper trade after kickoff/);

      const subject = await candidate("kickoff-moved");
      await insert(row(subject, "flat"));
      await moveKickoff(subject.seed.fixtureId, new Date(Date.now() - 60_000));
      await expectRefused(row(subject, "cancel", { ...CANCEL, ...supersedes(subject, "flat"), slotRevision: 2 }), /paper trade after kickoff/);
    });

    it("reads the kickoff as UTC when the database time zone is Pacific/Auckland", async () => {
      const upcoming = await candidate("zone-upcoming", { kickoff: new Date(Date.now() + HOUR) });
      const started = await candidate("zone-started", { kickoff: new Date(Date.now() - HOUR) });
      await database.$executeRawUnsafe(`ALTER DATABASE bet_stats SET timezone TO 'Pacific/Auckland'`);
      // Only sessions opened after the ALTER see the setting, hence a client of its own.
      const zoned = createPrismaClient(databaseUrl);
      try {
        const setting = await zoned.$queryRawUnsafe<Array<{ zone: string }>>(`SELECT current_setting('TimeZone') AS zone`);
        expect(setting[0]!.zone).toBe("Pacific/Auckland");
        await expect(insertPaperTradeRow(zoned, row(upcoming, "flat"))).resolves.toBe(1);
        await expect(insertPaperTradeRow(zoned, row(started, "flat"))).rejects.toThrow(/paper trade after kickoff/);
      } finally {
        await zoned.$disconnect();
        await database.$executeRawUnsafe(`ALTER DATABASE bet_stats RESET timezone`);
      }
      expect(await storedRows(upcoming.seed.fixtureId)).toHaveLength(1);
      expect(await storedRows(started.seed.fixtureId)).toEqual([]);
    });

    it("refuses a record and a cancel after a result exists, before kickoff too", async () => {
      const subject = await candidate("settled");
      await insert(row(subject, "flat"));
      await insertResultVersion(subject);
      await expectRefused(row(subject, "kelly", KELLY), /paper trade after settlement/);
      await expectRefused(row(subject, "cancel", { ...CANCEL, ...supersedes(subject, "flat"), slotRevision: 2 }), /paper trade after settlement/);
    });
  });

  describe("one active row per slot (D-07, D-22)", () => {
    it("keeps flat and Kelly of one selection side by side and refuses a second record of an occupied slot", async () => {
      const subject = await candidate("slot");
      await insert(row(subject, "flat"));
      await insert(row(subject, "kelly", KELLY));
      await expectRefused(row(subject, "flat-again", { slotRevision: 2 }), /paper trade slot occupied/);
      await expectRefused(row(subject, "kelly-again", { ...KELLY, kellyFraction: "EIGHTH", slotRevision: 2 }), /paper trade slot occupied/);

      // A newer receipt of the same selection shares the slot.
      const odds = await seedScannerOdds(database, subject.seed, { market: "ONE_X_TWO", selections: [["HOME", "2.6"], ["DRAW", "3.3"], ["AWAY", "3.1"]], tag: "newer" });
      const newer = await insertScannerReceipt(database, subject.seed, buildCoreValueReceipt(subject.seed, odds, "ONE_X_TWO", "HOME"));
      await expectRefused(row(subject, "flat-newer", { valueReceiptId: newer, slotRevision: 2 }), /paper trade slot occupied/);

      expect((await storedRows(subject.seed.fixtureId)).map((stored) => stored.id)).toEqual(["slot-flat", "slot-kelly"]);
    });

    it("refuses a slot revision that is not the next one", async () => {
      const subject = await candidate("revision");
      for (const slotRevision of [0, 2]) await expectRefused(row(subject, `empty-${slotRevision}`, { slotRevision }), /paper trade slot revision mismatch/);
      await insert(row(subject, "flat"));
      for (const slotRevision of [1, 3]) await expectRefused(row(subject, `occupied-${slotRevision}`, { slotRevision }), /paper trade slot revision mismatch/);
      await expectRefused(row(subject, "cancel", { ...CANCEL, ...supersedes(subject, "flat"), slotRevision: 3 }), /paper trade slot revision mismatch/);
    });

    it("lets a cancelled slot take a new record with the next slot revision", async () => {
      const subject = await candidate("cancelled");
      await insert(row(subject, "flat"));
      await insert(row(subject, "cancel", { ...CANCEL, ...supersedes(subject, "flat"), slotRevision: 2 }));
      await expectRefused(row(subject, "reused-revision", { slotRevision: 2 }), /paper trade slot revision mismatch/);
      await expect(insert(row(subject, "flat-new", { slotRevision: 3 }))).resolves.toBe(1);
      expect((await storedRows(subject.seed.fixtureId)).map((stored) => [stored.id, stored.action, stored.slotRevision])).toEqual([
        ["cancelled-flat", "RECORD", 1], ["cancelled-cancel", "CANCEL", 2], ["cancelled-flat-new", "RECORD", 3],
      ]);
    });
  });

  describe("correction chain (D-21, D-22)", () => {
    it("accepts a change from QUARTER to EIGHTH and from FLAT to KELLY", async () => {
      const fraction = await candidate("change-fraction");
      await insert(row(fraction, "quarter", KELLY));
      await expect(insert(row(fraction, "eighth", { ...KELLY, kellyFraction: "EIGHTH", stakeUnits: "3.875", ...supersedes(fraction, "quarter"), slotRevision: 2 }))).resolves.toBe(1);

      const mode = await candidate("change-mode");
      await insert(row(mode, "flat"));
      await expect(insert(row(mode, "kelly", { ...KELLY, ...supersedes(mode, "flat") }))).resolves.toBe(1);
      // The old slot is free again.
      await expect(insert(row(mode, "flat-new", { slotRevision: 2 }))).resolves.toBe(1);
    });

    it("refuses a replacement that changes neither mode nor fraction", async () => {
      const subject = await candidate("unchanged");
      await insert(row(subject, "flat"));
      await insert(row(subject, "kelly", KELLY));
      await expectRefused(row(subject, "flat-same", { ...supersedes(subject, "flat"), slotRevision: 2 }), /paper trade predecessor mismatch/);
      await expectRefused(row(subject, "kelly-same", { ...KELLY, stakeUnits: "5", ...supersedes(subject, "kelly"), slotRevision: 2 }), /paper trade predecessor mismatch/);
    });

    it("refuses a predecessor of another receipt, selection or mode, a CANCEL predecessor and an unknown one", async () => {
      const subject = await candidate("predecessor");
      await insert(row(subject, "flat"));
      const odds = await seedScannerOdds(database, subject.seed, { market: "ONE_X_TWO", selections: [["HOME", "2.6"], ["DRAW", "3.3"], ["AWAY", "3.1"]], tag: "other" });
      const otherReceipt = await insertScannerReceipt(database, subject.seed, buildCoreValueReceipt(subject.seed, odds, "ONE_X_TWO", "HOME"));
      const drawReceipt = await insertScannerReceipt(database, subject.seed, buildCoreValueReceipt(subject.seed, subject.odds, "ONE_X_TWO", "DRAW"));

      await expectRefused(row(subject, "other-receipt", { ...KELLY, valueReceiptId: otherReceipt, ...supersedes(subject, "flat") }), /paper trade predecessor mismatch/);
      await expectRefused(row(subject, "other-selection", { ...KELLY, selection: "DRAW", valueReceiptId: drawReceipt, ...supersedes(subject, "flat") }), /paper trade predecessor mismatch/);
      await expectRefused(row(subject, "cancel-other-mode", { ...CANCEL, stakeMode: "KELLY", ...supersedes(subject, "flat") }), /paper trade predecessor mismatch/);
      await expectRefused(row(subject, "unknown", { ...KELLY, ...supersedes(subject, "missing") }), /paper trade predecessor mismatch/);
      await expectRefused(row(subject, "self", { ...KELLY, ...supersedes(subject, "self") }), /paper trade predecessor mismatch/);

      await insert(row(subject, "cancel", { ...CANCEL, ...supersedes(subject, "flat"), slotRevision: 2 }));
      await expectRefused(row(subject, "after-cancel", { ...KELLY, ...supersedes(subject, "cancel") }), /paper trade predecessor mismatch/);
      await expectRefused(row(subject, "cancel-cancel", { ...CANCEL, ...supersedes(subject, "cancel"), slotRevision: 3 }), /paper trade predecessor mismatch/);
    });

    it("refuses to supersede one row twice through the unique predecessor", async () => {
      const unique = /violates unique constraint "PaperTrade_supersedesPaperTradeId_key"/;
      const replaced = await candidate("twice-replaced");
      await insert(row(replaced, "flat"));
      await insert(row(replaced, "kelly", { ...KELLY, ...supersedes(replaced, "flat") }));
      await expectRefused(row(replaced, "cancel", { ...CANCEL, ...supersedes(replaced, "flat"), slotRevision: 2 }), unique);

      const cancelled = await candidate("twice-cancelled");
      await insert(row(cancelled, "flat"));
      await insert(row(cancelled, "cancel", { ...CANCEL, ...supersedes(cancelled, "flat"), slotRevision: 2 }));
      await expectRefused(row(cancelled, "cancel-again", { ...CANCEL, ...supersedes(cancelled, "flat"), slotRevision: 3 }), unique);
      await expectRefused(row(cancelled, "kelly", { ...KELLY, ...supersedes(cancelled, "flat") }), unique);
    });
  });

  describe("shape of a row (D-09)", () => {
    it("refuses values outside the CHECK constraints", async () => {
      const subject = await candidate("check");
      const refusedFirstRows: ReadonlyArray<readonly [string, Partial<PaperTradeRowInput>]> = [
        ["PaperTrade_stake_mode_check", { stakeMode: "MARTINGALE" }],
        ["PaperTrade_action_check", { action: "EDIT" }],
        ["PaperTrade_policy_version_check", { policyVersion: "journal-policy-v2" }],
        // CANCEL without a predecessor.
        ["PaperTrade_cancel_shape_check", { ...CANCEL }],
        ["PaperTrade_flat_shape_check", { stakeUnits: "2" }],
        ["PaperTrade_flat_shape_check", { stakeUnits: "1.0000" }],
        ["PaperTrade_flat_shape_check", { stakeUnits: null }],
        ["PaperTrade_flat_shape_check", { kellyVersion: "kelly-v1" }],
        ["PaperTrade_flat_shape_check", { kellyFraction: "QUARTER" }],
        ["PaperTrade_flat_shape_check", { kellyOptimalFraction: "0.31" }],
        ["PaperTrade_flat_shape_check", { bankrollBasisUnits: "100" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyFraction: "HALF" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyFraction: null }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyVersion: "kelly-v2" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyVersion: null }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyOptimalFraction: "1.5" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyOptimalFraction: "0" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, kellyOptimalFraction: null }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, bankrollBasisUnits: "-100" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, bankrollBasisUnits: "0.00" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, bankrollBasisUnits: null }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, stakeUnits: "1e1" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, stakeUnits: "0" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, stakeUnits: "07.75" }],
        ["PaperTrade_kelly_shape_check", { ...KELLY, stakeUnits: null }],
      ];
      for (const [position, [constraint, deviation]] of refusedFirstRows.entries()) {
        await expectRefused(row(subject, `refused-${position}`, deviation), violates(constraint));
      }
      expect(await storedRows(subject.seed.fixtureId)).toEqual([]);

      // Corrections: reason and predecessor only together, the reason from the closed set, a CANCEL without stake or Kelly values.
      await insert(row(subject, "flat"));
      const link = supersedes(subject, "flat");
      await expectRefused(row(subject, "no-reason", { ...KELLY, supersedesPaperTradeId: link.supersedesPaperTradeId }), violates("PaperTrade_correction_pair_check"));
      await expectRefused(row(subject, "reason-only", { ...KELLY, correctionReason: "INPUT_ERROR" }), violates("PaperTrade_correction_pair_check"));
      await expectRefused(row(subject, "other-reason", { ...KELLY, ...link, correctionReason: "OTHER" }), violates("PaperTrade_correction_reason_check"));
      await expectRefused(row(subject, "cancel-stake", { ...CANCEL, ...link, stakeUnits: "1", slotRevision: 2 }), violates("PaperTrade_cancel_shape_check"));
      await expectRefused(row(subject, "cancel-kelly", { ...CANCEL, ...link, kellyFraction: "QUARTER", slotRevision: 2 }), violates("PaperTrade_cancel_shape_check"));
      for (const correctionReason of ["INPUT_ERROR", "WRONG_RECEIPT", "CHANGED_MIND"]) {
        const accepted = await candidate(`reason-${correctionReason.toLowerCase().replaceAll("_", "-")}`);
        await insert(row(accepted, "flat"));
        await expect(insert(row(accepted, "cancel", { ...CANCEL, ...supersedes(accepted, "flat"), correctionReason, slotRevision: 2 }))).resolves.toBe(1);
      }
    });

    it("refuses a slot revision below one by its CHECK as well as by the trigger", async () => {
      const definition = await database.$queryRawUnsafe<Array<{ definition: string }>>(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='"PaperTrade"'::regclass AND conname='PaperTrade_slot_revision_check'`,
      );
      // The trigger answers first (see the slot revision test), so the CHECK is proven by its catalog definition.
      expect(definition[0]?.definition).toBe(`CHECK (("slotRevision" >= 1))`);
    });
  });

  describe("insert race (D-07)", () => {
    it("lets exactly one of two concurrent transactions fill an empty slot", async () => {
      await Promise.all([first.$queryRawUnsafe("SELECT 1"), second.$queryRawUnsafe("SELECT 1")]);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const subject = await candidate(`race-${attempt}`);
        const write = (client: PrismaClient, id: string) => client.$transaction(
          async (transaction) => { await insertPaperTradeRow(transaction, row(subject, id)); },
          { maxWait: 10_000, timeout: 20_000 },
        );
        const outcomes = await Promise.allSettled([write(first, "left"), write(second, "right")]);
        expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
        const refused = outcomes.find((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")!;
        expect(String(refused.reason.message)).toMatch(/paper trade slot revision mismatch/);
        expect(await storedRows(subject.seed.fixtureId)).toHaveLength(1);
      }
    }, 60_000);

    // The waiting writer must see the row committed by the lock holder (research assumption A2): with a stale snapshot the
    // next revision would pass both checks and the answer would not be "slot occupied".
    it.each([
      [1, /paper trade slot revision mismatch/],
      [2, /paper trade slot occupied/],
    ] as const)("shows the committed row to a writer that waited on the lock (slot revision %i)", async (slotRevision, message) => {
      const subject = await candidate(`waiting-${slotRevision}`);
      const [won, lost] = await interleave(row(subject, "winner"), row(subject, "loser", { slotRevision }));
      expect(won.status).toBe("fulfilled");
      expect(lost.status).toBe("rejected");
      expect(String((lost as PromiseRejectedResult).reason.message)).toMatch(message);
      expect((await storedRows(subject.seed.fixtureId)).map((stored) => stored.id)).toEqual([`waiting-${slotRevision}-winner`]);
    }, 60_000);

    it("stops a writer with a stale snapshot at the unique slot revision index", async () => {
      const subject = await candidate("stale");
      const [won, lost] = await interleave(row(subject, "winner"), row(subject, "loser"), "RepeatableRead");
      expect(won.status).toBe("fulfilled");
      expect(lost.status).toBe("rejected");
      // The trigger cannot see the winner in that snapshot; the index is the last barrier.
      expect(String((lost as PromiseRejectedResult).reason.message)).toMatch(/violates unique constraint "PaperTrade_slot_revision_key"/);
      expect((await storedRows(subject.seed.fixtureId)).map((stored) => stored.id)).toEqual(["stale-winner"]);
    }, 60_000);
  });
});
