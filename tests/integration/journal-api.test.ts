import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import type { JournalResponse, JournalTradeRow } from "@bet-stats/domain";
import { PrismaPg } from "../../packages/database/node_modules/@prisma/adapter-pg/dist/index.mjs";
import { PrismaClient as CountingPrismaClient } from "../../packages/database/src/generated/prisma/client.js";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { JournalModule } from "../../apps/api/src/modules/journal/journal.module.js";
import { createPrismaJournalRepository, type JournalRepository } from "../../apps/api/src/modules/journal/journal.repository.js";
import { JournalService } from "../../apps/api/src/modules/journal/journal.service.js";
import {
  insertPaperTradeRow,
  recordResultAndSettle,
  seedJournalCandidate,
  seedJournalExtendedCandidate,
  type JournalCandidate,
  type JournalSeedOptions,
  type PaperTradeRowInput,
} from "../helpers/journal-seed.js";
import { buildCoreValueReceipt, exactScoreSelections, insertScannerReceipt, seedScannerOdds } from "../helpers/scanner-seed.js";

/**
 * Phase 16: the journal API over HTTP on real PostgreSQL (D-05..D-19, D-21, D-22). One disposable container owned by this
 * file; the schema is applied once with `prisma migrate deploy` and every test works on its own clone of it with its own
 * Nest application, so no test sees the rows or the bankroll of another. The development database is never touched.
 */

const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const prismaCli = resolve(databaseRoot, "node_modules/prisma/build/index.js");
const postgresName = `bet-stats-p16-api-pg-${process.pid}`;
const TEMPLATE = "bet_stats";
const CREDENTIAL = "test-only-operator-credential";
const PRIVATE_NO_STORE = "private, no-store, max-age=0";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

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

const ENVIRONMENT = ["DATABASE_URL", "OPERATOR_CREDENTIAL"] as const;
const previousEnvironment = new Map(ENVIRONMENT.map((name) => [name, process.env[name]]));

interface Stack {
  readonly db: PrismaClient;
  readonly url: string;
  readonly origin: string;
}

let port = "";
let stackCount = 0;
const closers: Array<() => Promise<void>> = [];

/** A fresh database cloned from the migrated one, with its own journal application on a free port. */
async function startStack(): Promise<Stack> {
  stackCount += 1;
  const name = `journal_${stackCount}`;
  docker("exec", postgresName, "createdb", "-U", "postgres", "-T", TEMPLATE, name);
  const url = `postgresql://postgres:postgres@127.0.0.1:${port}/${name}`;
  const db = createPrismaClient(url);
  process.env.DATABASE_URL = url;
  const app = await NestFactory.create(JournalModule, { logger: false });
  await app.listen(0, "127.0.0.1");
  closers.push(async () => { await app.close(); await db.$disconnect(); });
  return { db, url, origin: `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}` };
}

interface Reply { status: number; cacheControl: string | null; body: Record<string, any> }

async function call(stack: Stack, path: string, init: { method?: string; credential?: string | null } = {}): Promise<Reply> {
  const credential = init.credential === undefined ? CREDENTIAL : init.credential;
  const response = await fetch(`${stack.origin}${path}`, { method: init.method ?? "GET", headers: credential === null ? {} : { "x-operator-credential": credential } });
  const text = await response.text();
  return { status: response.status, cacheControl: response.headers.get("cache-control"), body: text.startsWith("{") ? JSON.parse(text) as Record<string, any> : {} };
}

async function read(stack: Stack, query = ""): Promise<JournalResponse> {
  const reply = await call(stack, `/internal/journal${query}`);
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  return reply.body as unknown as JournalResponse;
}

const post = (stack: Stack, params: Readonly<Record<string, string>>): Promise<Reply> =>
  call(stack, `/internal/journal/trades?${new URLSearchParams(params).toString()}`, { method: "POST" });

const flat = (receiptId: string): Record<string, string> => ({ action: "RECORD", valueReceiptId: receiptId, stakeMode: "FLAT" });

/** Records a trade through the API and returns its id; the test fails on any other answer than a new row. */
async function recorded(stack: Stack, params: Readonly<Record<string, string>>): Promise<string> {
  const reply = await post(stack, params);
  expect(reply.status, JSON.stringify(reply.body)).toBe(201);
  return reply.body.tradeId as string;
}

const candidate = (stack: Stack, prefix: string, options: Omit<JournalSeedOptions, "prefix"> = {}): Promise<JournalCandidate> => seedJournalCandidate(stack.db, { prefix, ...options });

/** A newer or pointing receipt of the HOME selection of a seeded 1X2 candidate, priced from a second odds book. */
async function secondReceipt(stack: Stack, from: JournalCandidate, tag: string, options: { outcome?: string; createdAt?: Date; supersedes?: string } = {}): Promise<string> {
  const odds = await seedScannerOdds(stack.db, from.seed, { market: "ONE_X_TWO", selections: [["HOME", "2.5"], ["DRAW", "3.3"], ["AWAY", "3.0"]], tag, submittedAt: new Date(Date.now() - 80 * MINUTE) });
  const row = buildCoreValueReceipt(from.seed, odds, "ONE_X_TWO", "HOME", { outcome: options.outcome ?? "VALUE_CANDIDATE" });
  return insertScannerReceipt(stack.db, from.seed, row, {
    createdAt: options.createdAt ?? new Date(Date.now() + 1_000),
    ...(options.supersedes ? { supersedesValueReceiptId: options.supersedes } : {}),
  });
}

/** A result version without moving the kickoff and without settlement: the fixture counts as having an outcome. */
async function insertResultVersion(stack: Stack, from: JournalCandidate): Promise<void> {
  const observation = `${from.seed.prefix}-early-observation`;
  await stack.db.$executeRawUnsafe(
    `INSERT INTO "SourceObservation" (id,provider,"endpointFamily","externalIdentity","observedAt","payloadHash","rawPayload","payloadBytes") VALUES ($1,'test','RESULTS',$2,now(),$3,'{}',2)`,
    observation, from.seed.fixtureId, `${observation}-hash`,
  );
  await stack.db.$executeRawUnsafe(
    `INSERT INTO "ResultVersion" (id,"fixtureId","observationId","effectiveAt","observedAt","homeGoals","awayGoals",status,revision) VALUES ($1,$2,$3,now(),now(),1,0,'FINISHED',1)`,
    `${from.seed.prefix}-early-result`, from.seed.fixtureId, observation,
  );
}

/** A Kelly row inserted past the service, for tests that need a stored stake other than the one of the policy. */
const kellyRow = (from: JournalCandidate, id: string, overrides: Partial<PaperTradeRowInput> = {}): PaperTradeRowInput => ({
  id, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId, stakeMode: "KELLY", kellyVersion: "kelly-v1", kellyFraction: "QUARTER",
  kellyOptimalFraction: "0.31", bankrollBasisUnits: "100", stakeUnits: "7.75", ...overrides,
});

const rowsOf = (journal: JournalResponse): readonly JournalTradeRow[] => journal.chains.flatMap((chain) => chain.rows);

function rowById(journal: JournalResponse, tradeId: string): JournalTradeRow {
  const row = rowsOf(journal).find((entry) => entry.tradeId === tradeId);
  if (!row) throw new Error(`trade ${tradeId} is missing from the journal`);
  return row;
}

const seriesOf = (journal: JournalResponse, stakeMode: "FLAT" | "KELLY") => journal.series.find((entry) => entry.stakeMode === stakeMode)!;
const splitOf = (journal: JournalResponse, stakeMode: "FLAT" | "KELLY", policyVersion: string) =>
  seriesOf(journal, stakeMode).policySplits.find((split) => split.policyVersion === policyVersion)!;

describe("journal API on real PostgreSQL", () => {
  beforeAll(() => {
    docker("run", "--detach", "--name", postgresName, "--env", "POSTGRES_PASSWORD=postgres", "--env", `POSTGRES_DB=${TEMPLATE}`, "--publish", "127.0.0.1::5432", "postgres:18-alpine");
    waitFor(postgresName, ["pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", TEMPLATE]);
    port = docker("port", postgresName, "5432/tcp").split(":").at(-1)!;
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/${TEMPLATE}` }, stdio: "pipe" });
    process.env.OPERATOR_CREDENTIAL = CREDENTIAL;
  }, 240_000);

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  }, 60_000);

  afterAll(() => {
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    try { docker("rm", "--force", "--volumes", postgresName); } catch { /* exact owned cleanup */ }
  }, 60_000);

  describe("read model (D-08, D-10, D-13..D-19)", () => {
    it("read model: an empty journal is EMPTY with two series without trades", async () => {
      const stack = await startStack();
      const reply = await call(stack, "/internal/journal");
      expect(reply.status).toBe(200);
      expect(reply.cacheControl).toBe(PRIVATE_NO_STORE);
      expect(reply.body).toMatchObject({
        state: "EMPTY", chains: [], availableReceipts: [], requestedReceipt: null,
        policy: { version: "journal-policy-v1", kellyVersion: "kelly-v1", startingBankrollUnits: "100", flatStakeUnits: "1", sampleGate: 30 },
      });
      const journal = reply.body as unknown as JournalResponse;
      expect(journal.series.map((entry) => [entry.stakeMode, entry.state, entry.realizedBankrollUnits, entry.points.length])).toEqual([
        ["FLAT", "NO_TRADES", "100.0000", 0],
        ["KELLY", "NO_TRADES", "100.0000", 0],
      ]);
    }, 60_000);

    it("read model: the receipt list and ?receipt= apply one selection rule with typed refusals", async () => {
      const stack = await startStack();
      const good = await candidate(stack, "good", { kickoff: new Date(Date.now() + 2 * HOUR), homeName: "Good Home", awayName: "Good Away" });
      const handicap = await seedJournalExtendedCandidate(stack.db, { prefix: "handicap", kickoff: new Date(Date.now() + 90 * MINUTE), market: "ASIAN_HANDICAP:-0.25", selection: "HOME", book: [["HOME", "2.5"], ["AWAY", "1.55"]] });
      const exact = await seedJournalExtendedCandidate(stack.db, { prefix: "exact", kickoff: new Date(Date.now() + 150 * MINUTE), market: "EXACT_SCORE", selection: "1-0", book: exactScoreSelections("18") });
      const outbid = await candidate(stack, "outbid");
      const noValue = await secondReceipt(stack, outbid, "newer", { outcome: "NO_VALUE" });
      // The pointer alone supersedes: the pointing receipt is older than the one it points at.
      const pointed = await candidate(stack, "pointed");
      await secondReceipt(stack, pointed, "pointer", { outcome: "NO_VALUE", createdAt: new Date(Date.now() - HOUR), supersedes: pointed.receiptId });
      const initial = await candidate(stack, "initial", { kind: "INITIAL" });
      const started = await candidate(stack, "started", { kickoff: new Date(Date.now() - 10 * MINUTE) });
      const settled = await candidate(stack, "settled");
      await insertResultVersion(stack, settled);

      const journal = await read(stack);
      expect(journal.availableReceipts.map((option) => option.receiptId)).toEqual([handicap.receiptId, good.receiptId, exact.receiptId]);
      expect(journal.availableReceipts[1]).toMatchObject({
        fixtureId: good.seed.fixtureId, kickoffAt: good.seed.kickoff, homeTeam: "Good Home", awayTeam: "Good Away", competition: good.seed.leagueName,
        market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.4", forecastKind: "PRE_MATCH",
      });
      for (const option of journal.availableReceipts) {
        expect(option.previews.map((preview) => [preview.stakeMode, preview.kellyFraction, preview.occupied, preview.current])).toEqual([
          ["FLAT", null, false, false],
          ["KELLY", "QUARTER", false, false],
          ["KELLY", "EIGHTH", false, false],
        ]);
        expect(option.previews[0]).toMatchObject({ stakeUnits: "1.0000", refusal: null, bankrollBasisUnits: null });
        expect(option.previews[1]!.bankrollBasisUnits).toBe("100.0000");
      }
      // A positive handicap price: the breakdown of the stored receipt reaches the Kelly formula.
      expect(journal.availableReceipts[0]!.previews[1]).toMatchObject({ refusal: null });
      expect(Number(journal.availableReceipts[0]!.previews[1]!.stakeUnits)).toBeGreaterThan(0);
      expect(journal.requestedReceipt).toBeNull();
      expect(journal.state).toBe("EMPTY");

      const requested: ReadonlyArray<readonly [string, string | null]> = [
        [good.receiptId, null],
        [outbid.receiptId, "RECEIPT_SUPERSEDED"],
        [noValue, "NOT_VALUE_CANDIDATE"],
        [pointed.receiptId, "RECEIPT_SUPERSEDED"],
        [initial.receiptId, "FORECAST_KIND_NOT_SETTLEABLE"],
        [started.receiptId, "FIXTURE_STARTED"],
        [settled.receiptId, "FIXTURE_SETTLED"],
        ["missing-receipt", "RECEIPT_NOT_FOUND"],
      ];
      for (const [receiptId, refusal] of requested) {
        const answer = await read(stack, `?receipt=${receiptId}`);
        expect(answer.requestedReceipt, receiptId).toEqual({ receiptId, refusal });
        expect(answer.availableReceipts, receiptId).toEqual(journal.availableReceipts.map((option) => expect.objectContaining({ receiptId: option.receiptId })));
      }

      // Only the injected clock decides what has started.
      const later = new Date(Date.now() + 10 * HOUR);
      const future = await new JournalService(createPrismaJournalRepository({ database: stack.db, clock: () => later })).read({ receipt: good.receiptId });
      expect(future).toMatchObject({ generatedAt: later.toISOString(), availableReceipts: [], requestedReceipt: { receiptId: good.receiptId, refusal: "FIXTURE_STARTED" } });
    }, 90_000);

    it("read model: a settled 1X2 trade reports the stake times the stored profit per unit", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "settle");
      const flatId = await recorded(stack, flat(from.receiptId));
      await insertPaperTradeRow(stack.db, kellyRow(from, "settle-kelly"));

      const before = await read(stack);
      expect(before.state).toBe("NOTHING_SETTLED");
      expect(rowById(before, flatId)).toMatchObject({ status: "PENDING", outcome: null, resultUnits: null, correctable: true });
      expect(seriesOf(before, "KELLY")).toMatchObject({ state: "NOTHING_SETTLED", pendingStakeUnits: "7.7500", counts: { pending: 1, settled: 0 } });

      await recordResultAndSettle(stack.db, from.seed, { homeGoals: 1, awayGoals: 0 });
      const journal = await read(stack);
      expect(journal.state).toBe("AVAILABLE");
      expect(rowById(journal, flatId)).toMatchObject({
        status: "SETTLED", outcome: "WIN", stakeUnits: "1.0000", resultUnits: "1.4000", settlementPolicyVersion: "flat-one-unit-v1",
        correctable: false, correctionPreviews: null,
      });
      expect(rowById(journal, "settle-kelly")).toMatchObject({ status: "SETTLED", stakeUnits: "7.7500", resultUnits: "10.8500" });
      expect(seriesOf(journal, "FLAT")).toMatchObject({ state: "AVAILABLE", realizedBankrollUnits: "101.4000", belowSampleGate: true, counts: { settled: 1, pending: 0, voided: 0, cancelled: 0 } });
      expect(seriesOf(journal, "KELLY")).toMatchObject({ state: "AVAILABLE", realizedBankrollUnits: "110.8500", pendingStakeUnits: "0.0000" });
      expect(seriesOf(journal, "FLAT").points).toHaveLength(2);
      expect(splitOf(journal, "FLAT", "flat-one-unit-v1")).toMatchObject({ settledCount: 1, stakedUnits: "1.0000", resultUnits: "1.4000", gateReached: false, yieldPercent: null, roiPercent: null });
      expect(splitOf(journal, "FLAT", "flat-one-unit-v2")).toMatchObject({ settledCount: 0 });
    }, 90_000);

    it("read model: an Asian handicap push is counted in the flat-one-unit-v2 split", async () => {
      const stack = await startStack();
      const from = await seedJournalExtendedCandidate(stack.db, { prefix: "push", market: "ASIAN_HANDICAP:-1", selection: "HOME", book: [["HOME", "2.5"], ["AWAY", "1.6"]] });
      const tradeId = await recorded(stack, flat(from.receiptId));
      await recordResultAndSettle(stack.db, from.seed, { homeGoals: 1, awayGoals: 0 });

      const journal = await read(stack);
      expect(rowById(journal, tradeId)).toMatchObject({ status: "SETTLED", outcome: "PUSH", resultUnits: "0.0000", settlementPolicyVersion: "flat-one-unit-v2" });
      expect(splitOf(journal, "FLAT", "flat-one-unit-v2")).toMatchObject({ settledCount: 1, pushCount: 1, stakedUnits: "1.0000", resultUnits: "0.0000" });
      expect(splitOf(journal, "FLAT", "flat-one-unit-v1")).toMatchObject({ settledCount: 0, pushCount: 0 });
    }, 90_000);

    it("read model: a corrected result changes the figures and leaves the trade row unchanged", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "rescore");
      const tradeId = await recorded(stack, flat(from.receiptId));
      await recordResultAndSettle(stack.db, from.seed, { homeGoals: 1, awayGoals: 0 });
      const stored = await stack.db.paperTrade.findMany();
      expect(rowById(await read(stack), tradeId)).toMatchObject({ outcome: "WIN", resultUnits: "1.4000" });

      await recordResultAndSettle(stack.db, from.seed, { homeGoals: 0, awayGoals: 1 });
      const journal = await read(stack);
      expect(rowById(journal, tradeId)).toMatchObject({ status: "SETTLED", outcome: "LOSS", resultUnits: "-1.0000" });
      expect(seriesOf(journal, "FLAT")).toMatchObject({ realizedBankrollUnits: "99.0000", counts: { settled: 1 } });
      expect(await stack.db.valueSettlement.count()).toBe(2);
      expect(await stack.db.paperTrade.findMany()).toEqual(stored);
    }, 90_000);

    it("read model: FINISHED then VOID voids the trade and removes it from every denominator", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "voided");
      const tradeId = await recorded(stack, flat(from.receiptId));
      await recordResultAndSettle(stack.db, from.seed, { homeGoals: 1, awayGoals: 0 });
      await recordResultAndSettle(stack.db, from.seed, { status: "VOID" });
      // The older win stays stored and unsuperseded: only the head settlement receipt keeps it out.
      expect(await stack.db.valueSettlement.findMany({ select: { result: true, supersededBy: { select: { id: true } } } })).toEqual([{ result: "WIN", supersededBy: null }]);

      const journal = await read(stack);
      expect(journal.state).toBe("NOTHING_SETTLED");
      expect(rowById(journal, tradeId)).toMatchObject({ status: "VOIDED", outcome: null, resultUnits: null, settlementPolicyVersion: null, correctable: false });
      expect(seriesOf(journal, "FLAT")).toMatchObject({ state: "NOTHING_SETTLED", realizedBankrollUnits: "100.0000", points: [], counts: { settled: 0, pending: 0, voided: 1, cancelled: 0 } });
      expect(splitOf(journal, "FLAT", "flat-one-unit-v1")).toMatchObject({ settledCount: 0, stakedUnits: "0.0000", resultUnits: "0.0000" });
    }, 90_000);

    it("read model: a postponed fixture stays pending and shows its status", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "postponed");
      const tradeId = await recorded(stack, flat(from.receiptId));
      // The fixture sync owns the status; the settlement pipeline only records a pending receipt.
      await stack.db.fixture.update({ where: { id: from.seed.fixtureId }, data: { status: "POSTPONED" } });
      await recordResultAndSettle(stack.db, from.seed, { status: "POSTPONED" });

      const journal = await read(stack);
      expect(journal.chains[0]).toMatchObject({ fixtureStatus: "POSTPONED" });
      expect(rowById(journal, tradeId)).toMatchObject({ status: "PENDING", outcome: null, correctable: false });
      expect(seriesOf(journal, "FLAT")).toMatchObject({ state: "NOTHING_SETTLED", pendingStakeUnits: "1.0000", counts: { pending: 1, settled: 0, voided: 0 } });
    }, 90_000);

    it("read model: a correctable row previews the three configurations without its own slot", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "preview");
      const flatId = await recorded(stack, flat(from.receiptId));
      const alone = rowById(await read(stack), flatId);
      expect(alone.correctionPreviews!.map((preview) => [preview.stakeMode, preview.kellyFraction, preview.current, preview.occupied, preview.refusal])).toEqual([
        ["FLAT", null, true, false, null],
        ["KELLY", "QUARTER", false, false, null],
        ["KELLY", "EIGHTH", false, false, null],
      ]);

      await insertPaperTradeRow(stack.db, kellyRow(from, "preview-kelly"));
      const both = await read(stack);
      expect(rowById(both, flatId).correctionPreviews!.map((preview) => preview.occupied)).toEqual([false, true, true]);
      expect(rowById(both, "preview-kelly").correctionPreviews!.map((preview) => [preview.current, preview.occupied])).toEqual([[false, true], [true, false], [false, false]]);
      expect(both.availableReceipts[0]!.previews.map((preview) => preview.occupied)).toEqual([true, true, true]);

      // A superseded receipt refuses every replacement, while the rows stay correctable (a cancel needs no admission).
      await secondReceipt(stack, from, "newer", { outcome: "NO_VALUE" });
      const superseded = await read(stack);
      expect(superseded.availableReceipts).toEqual([]);
      expect(rowById(superseded, flatId).correctable).toBe(true);
      expect(rowById(superseded, flatId).correctionPreviews!.map((preview) => preview.refusal)).toEqual(["RECEIPT_SUPERSEDED", "RECEIPT_SUPERSEDED", "RECEIPT_SUPERSEDED"]);
    }, 90_000);

    it("read model: the number of SQL statements is two for 1 and for 20 trades", async () => {
      const stack = await startStack();
      const statements: string[] = [];
      const counting = new CountingPrismaClient({ adapter: new PrismaPg({ connectionString: stack.url }), log: [{ emit: "event", level: "query" }] });
      counting.$on("query", (event) => { statements.push(event.query); });
      try {
        const service = new JournalService(createPrismaJournalRepository({ database: counting as unknown as PrismaClient }));
        let seeded = 0;
        let receiptId = "";
        const countFor = async (trades: number): Promise<number> => {
          for (; seeded < trades; seeded += 1) {
            const from = await candidate(stack, `count-${seeded}`);
            await insertPaperTradeRow(stack.db, { id: `count-${seeded}-trade`, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId });
            receiptId = from.receiptId;
          }
          statements.length = 0;
          const journal = await service.read({ receipt: receiptId });
          expect(rowsOf(journal)).toHaveLength(trades);
          expect(rowsOf(journal).every((row) => row.correctionPreviews?.length === 3)).toBe(true);
          expect(journal.availableReceipts).toHaveLength(trades);
          return statements.length;
        };
        expect(await countFor(1)).toBe(2);
        expect(await countFor(20)).toBe(2);
      } finally {
        await counting.$disconnect();
      }
    }, 120_000);

    it("read model: only an operator reads, and the query accepts one receipt identifier", async () => {
      const stack = await startStack();
      expect((await call(stack, "/internal/journal", { credential: null })).status).toBe(404);
      expect((await call(stack, "/internal/journal", { credential: "wrong-credential" })).status).toBe(404);
      for (const query of ["?foo=1", "?receipt=a&receipt=b", "?receipt=", "?receipt=bad%20id", "?receipt=a&foo=1"]) {
        const reply = await call(stack, `/internal/journal${query}`);
        expect(reply, query).toMatchObject({ status: 400, cacheControl: PRIVATE_NO_STORE, body: { code: "INVALID_JOURNAL_COMMAND" } });
      }
    }, 60_000);

    it("read model: an unreadable journal is unavailable and tells the client nothing else", async () => {
      const broken = { now: () => new Date(), loadTrades: () => Promise.reject(new Error("connection string secret")) } as unknown as JournalRepository;
      const failure = await new JournalService(broken).read({}).then(() => null, (error: unknown) => error as { getStatus(): number; getResponse(): unknown });
      expect(failure!.getStatus()).toBe(503);
      expect(failure!.getResponse()).toEqual({ code: "JOURNAL_UNAVAILABLE" });
    });
  });
});
