import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { recordResultAndSettle, seedJournalCandidate } from "../helpers/journal-seed.js";
import { buildCoreValueReceipt, insertScannerReceipt, seedScannerOdds } from "../helpers/scanner-seed.js";

/**
 * A VALUE_CANDIDATE receipt whose book was submitted at or after kickoff can never be settled (guard_value_settlement).
 * It must not roll back the rest of the snapshot's settlement. Disposable container owned by this file.
 */

const root = resolve(import.meta.dirname, "../..");
const databaseRoot = resolve(root, "packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const container = `bet-stats-post-kickoff-odds-${process.pid}`;
let prisma: PrismaClient;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function waitForPostgres(): void {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "bet_stats"); return; }
    catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); }
  }
  throw new Error("PostgreSQL did not become ready");
}

describe("settlement with a value receipt on a book submitted after kickoff", () => {
  beforeAll(async () => {
    docker("run", "--detach", "--name", container, "--env", "POSTGRES_PASSWORD=postgres", "--env", "POSTGRES_DB=bet_stats", "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    waitForPostgres();
    const port = docker("port", container, "5432/tcp").split(":").at(-1)!;
    const url = `postgresql://postgres:postgres@127.0.0.1:${port}/bet_stats`;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
    prisma = createPrismaClient(url);
  }, 120_000);

  afterAll(async () => { await prisma?.$disconnect(); try { docker("rm", "--force", "--volumes", container); } catch { /* owned cleanup */ } });

  it("settles scores and the eligible candidate, and leaves the late one unsettled, through a result correction", async () => {
    const { seed, receiptId } = await seedJournalCandidate(prisma, { prefix: "late" });
    // recordResultAndSettle moves kickoff to now - 5 minutes, so a book submitted now - 1 minute is after kickoff.
    const lateOdds = await seedScannerOdds(prisma, seed, {
      market: "ONE_X_TWO",
      selections: [["HOME", "2.5"], ["DRAW", "3.2"], ["AWAY", "3"]],
      tag: "after-kickoff",
      submittedAt: new Date(Date.now() - 60_000),
    });
    const lateReceiptId = await insertScannerReceipt(prisma, seed, buildCoreValueReceipt(seed, lateOdds, "ONE_X_TWO", "HOME"));

    await recordResultAndSettle(prisma, seed);
    await recordResultAndSettle(prisma, seed, { homeGoals: 0, awayGoals: 2 });

    const settlements = await prisma.settlementReceipt.findMany({ where: { fixtureId: seed.fixtureId } });
    expect(settlements).toHaveLength(2);
    expect(await prisma.forecastScore.count({ where: { settlementReceiptId: { in: settlements.map(({ id }) => id) } } })).toBe(6);
    const values = await prisma.$queryRawUnsafe<Array<{ valueReceiptId: string; result: string }>>(
      `SELECT "valueReceiptId",result FROM current_value_settlements WHERE "fixtureId"=$1`, seed.fixtureId,
    );
    expect(values).toEqual([{ valueReceiptId: receiptId, result: "LOSS" }]);
    expect(await prisma.$queryRawUnsafe(`SELECT id FROM "ValueSettlement" WHERE "valueReceiptId"=$1`, lateReceiptId)).toEqual([]);
  });
});
