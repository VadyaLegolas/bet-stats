import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { decideJournalStake, type AhResult, type JournalResponse, type JournalTradeRow } from "@bet-stats/domain";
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
import {
  buildCoreValueReceipt,
  buildExtendedValueReceipt,
  exactScoreSelections,
  insertScannerReceipt,
  insertScannerReceiptUnguarded,
  seedScannerFixture,
  seedScannerOdds,
} from "../helpers/scanner-seed.js";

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
const DAY = 24 * HOUR;
const CORE_BOOK: ReadonlyArray<readonly [string, string]> = [["HOME", "2.4"], ["DRAW", "3.3"], ["AWAY", "3.1"]];
const HANDICAP_BOOK: ReadonlyArray<readonly [string, string]> = [["HOME", "2.5"], ["AWAY", "1.55"]];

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

const kelly = (receiptId: string, kellyFraction: string): Record<string, string> => ({ action: "RECORD", valueReceiptId: receiptId, stakeMode: "KELLY", kellyFraction });

const cancel = (receiptId: string, stakeMode: string, supersedesPaperTradeId: string, reasonCode: string): Record<string, string> =>
  ({ action: "CANCEL", valueReceiptId: receiptId, stakeMode, supersedesPaperTradeId, reasonCode });

/** A change to a Kelly fraction of the trade `supersedesPaperTradeId`. */
const replacement = (receiptId: string, kellyFraction: string, supersedesPaperTradeId: string): Record<string, string> =>
  ({ ...kelly(receiptId, kellyFraction), supersedesPaperTradeId, reasonCode: "CHANGED_MIND" });

/** Fixture is the one table of these seeds that may change. kickoffUtc holds the UTC wall clock. */
async function moveKickoff(stack: Stack, fixtureId: string, kickoff: Date): Promise<void> {
  await stack.db.$executeRawUnsafe(`UPDATE "Fixture" SET "kickoffUtc"=($2::timestamptz AT TIME ZONE 'UTC') WHERE id=$1`, fixtureId, kickoff.toISOString());
}

async function storedKickoff(stack: Stack, fixtureId: string): Promise<Date> {
  return (await stack.db.fixture.findUniqueOrThrow({ where: { id: fixtureId } })).kickoffUtc;
}

/** The kickoff a trade was decided by, as its receipt keeps it. */
async function receiptKickoff(stack: Stack, tradeId: string): Promise<unknown> {
  return ((await stack.db.paperTrade.findUniqueOrThrow({ where: { id: tradeId } })).receipt as { kickoffAtRecord?: unknown }).kickoffAtRecord;
}

/** The journal as it answers once the server clock is `ahead` milliseconds past now; the database clock is not moved. */
const serviceAhead = (stack: Stack, ahead: number): JournalService =>
  new JournalService(createPrismaJournalRepository({ database: stack.db, clock: () => new Date(Date.now() + ahead) }));

/** The HTTP refusal of a record made through a service, or null when it was accepted. */
const refusalOf = (service: JournalService, params: Readonly<Record<string, string>>) =>
  service.record(params).then(() => null, (error: unknown) => error as { getStatus(): number; getResponse(): unknown });

type ScheduleProvider = "football-data.org" | "api-football";

let scheduleRows = 0;

/**
 * One stored provider payload of a fixture's schedule, shaped like the provider that wrote it. `announced` is when that
 * schedule appeared: football-data.org reports it itself (sourceUpdatedAt), api-football leaves only the moment of the
 * observation. `observed` is a later observation of the same payload by a repeated synchronisation.
 */
async function scheduleRow(stack: Stack, fixtureId: string, input: { provider?: ScheduleProvider; kickoff: Date | string; announced: Date; observed?: Date }): Promise<void> {
  scheduleRows += 1;
  const provider = input.provider ?? "football-data.org";
  const kickoff = typeof input.kickoff === "string" ? input.kickoff : input.kickoff.toISOString();
  const footballData = provider === "football-data.org";
  await stack.db.fixtureProvenance.create({
    data: {
      fixtureId, provider, payloadHash: `journal-schedule-${scheduleRows}`,
      observedAt: input.observed ?? input.announced,
      sourceUpdatedAt: footballData ? input.announced : null,
      rawPayload: footballData ? { utcDate: kickoff } : { fixture: { date: kickoff.replace("Z", "+00:00") } },
    },
  });
}

const ago = (milliseconds: number): Date => new Date(Date.now() - milliseconds);
const ahead = (milliseconds: number): Date => new Date(Date.now() + milliseconds);

/** The journal refuses to record the receipt as a started match everywhere: the form list, `?receipt=` and the write. */
async function expectClosedForRecording(stack: Stack, receiptId: string): Promise<void> {
  const journal = await read(stack, `?receipt=${receiptId}`);
  expect(journal.availableReceipts.map((option) => option.receiptId)).not.toContain(receiptId);
  expect(journal.requestedReceipt).toEqual({ receiptId, refusal: "FIXTURE_STARTED" });
  for (const params of [flat(receiptId), kelly(receiptId, "QUARTER")]) {
    expect(await post(stack, params), params.stakeMode).toMatchObject({ status: 422, body: { code: "FIXTURE_STARTED" } });
  }
}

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

  describe("recording (D-05..D-07, D-09, D-11, D-12)", () => {
    it("record: every admission rule answers with its own status and code and writes nothing", async () => {
      const stack = await startStack();
      const noValue = await candidate(stack, "no-value", { outcome: "NO_VALUE" });
      const building = await seedScannerFixture(stack.db, { prefix: "building", kickoff: new Date(Date.now() + 2 * HOUR), forecast: { state: "BUILDING" } });
      const buildingOdds = await seedScannerOdds(stack.db, building, { market: "ONE_X_TWO", selections: CORE_BOOK, tag: "journal", submittedAt: new Date(Date.now() - 90 * MINUTE) });
      const buildingReceipt = await insertScannerReceiptUnguarded(stack.db, building, buildCoreValueReceipt(building, buildingOdds, "ONE_X_TWO", "HOME"));
      const backtest = await candidate(stack, "backtest", { origin: "BACKTEST" });
      const initial = await candidate(stack, "initial", { kind: "INITIAL" });
      const outbid = await candidate(stack, "outbid");
      await secondReceipt(stack, outbid, "newer", { outcome: "NO_VALUE" });
      const postponed = await candidate(stack, "postponed");
      await stack.db.fixture.update({ where: { id: postponed.seed.fixtureId }, data: { status: "POSTPONED" } });
      const started = await candidate(stack, "started", { kickoff: new Date(Date.now() - 10 * MINUTE) });
      const settled = await candidate(stack, "settled");
      await insertResultVersion(stack, settled);
      // Odds stamped after kickoff: the settlement triggers would refuse such a receipt for ever.
      const late = await seedScannerFixture(stack.db, { prefix: "late", kickoff: new Date(Date.now() + 2 * HOUR) });
      const lateOdds = await seedScannerOdds(stack.db, late, { market: "ONE_X_TWO", selections: CORE_BOOK, tag: "journal", submittedAt: new Date(Date.now() + 3 * HOUR) });
      const lateReceipt = await insertScannerReceipt(stack.db, late, buildCoreValueReceipt(late, lateOdds, "ONE_X_TWO", "HOME"));
      // A handicap receipt without its stored breakdown cannot be priced.
      const bare = await seedScannerFixture(stack.db, { prefix: "bare", kickoff: new Date(Date.now() + 2 * HOUR) });
      const bareOdds = await seedScannerOdds(stack.db, bare, { market: "ASIAN_HANDICAP:-0.25", selections: HANDICAP_BOOK, tag: "journal", submittedAt: new Date(Date.now() - 90 * MINUTE) });
      const bareRow = buildExtendedValueReceipt(bare, bareOdds, "ASIAN_HANDICAP:-0.25", "HOME", { outcome: "VALUE_CANDIDATE" });
      const bareReceipt = await insertScannerReceiptUnguarded(stack.db, bare, { ...bareRow, receipt: { ...bareRow.receipt, extended: null } });

      const refusals: ReadonlyArray<readonly [string, number, string]> = [
        ["missing-receipt", 404, "RECEIPT_NOT_FOUND"],
        [noValue.receiptId, 422, "NOT_VALUE_CANDIDATE"],
        [buildingReceipt, 422, "FORECAST_NOT_ISSUED"],
        [backtest.receiptId, 422, "FORECAST_NOT_PRODUCTION"],
        [initial.receiptId, 422, "FORECAST_KIND_NOT_SETTLEABLE"],
        [outbid.receiptId, 422, "RECEIPT_SUPERSEDED"],
        [postponed.receiptId, 422, "FIXTURE_NOT_SCHEDULED"],
        [started.receiptId, 422, "FIXTURE_STARTED"],
        [settled.receiptId, 422, "FIXTURE_SETTLED"],
        [lateReceipt, 422, "RECEIPT_NOT_SETTLEABLE"],
        [bareReceipt, 422, "RECEIPT_DATA_UNAVAILABLE"],
      ];
      for (const [receiptId, status, code] of refusals) {
        for (const params of [flat(receiptId), kelly(receiptId, "QUARTER")]) {
          const reply = await post(stack, params);
          expect(reply, `${code} ${params.stakeMode}`).toMatchObject({ status, cacheControl: PRIVATE_NO_STORE, body: { code } });
          expect(Object.keys(reply.body)).toEqual(["code"]);
        }
      }
      expect(await stack.db.paperTrade.count()).toBe(0);
    }, 120_000);

    it("record: a client supplies identifiers and enumeration values only", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "strict");
      const invalid: ReadonlyArray<Record<string, string>> = [
        { ...flat(from.receiptId), decimalOdds: "9" },
        { ...flat(from.receiptId), stakeUnits: "50" },
        { ...flat(from.receiptId), kellyFraction: "QUARTER" },
        { action: "RECORD", valueReceiptId: from.receiptId, stakeMode: "KELLY" },
        kelly(from.receiptId, "HALF"),
      ];
      for (const params of invalid) {
        expect(await post(stack, params), JSON.stringify(params)).toMatchObject({ status: 400, body: { code: "INVALID_JOURNAL_COMMAND" } });
      }
      expect(await stack.db.paperTrade.count()).toBe(0);
    }, 60_000);

    it("record: Kelly quarter and eighth store the domain decision for 1X2 and for a handicap", async () => {
      const stack = await startStack();
      const cases = [
        { from: await candidate(stack, "core-quarter"), fraction: "QUARTER" },
        { from: await candidate(stack, "core-eighth"), fraction: "EIGHTH" },
        { from: await seedJournalExtendedCandidate(stack.db, { prefix: "ah-quarter", market: "ASIAN_HANDICAP:-0.25", selection: "HOME", book: HANDICAP_BOOK }), fraction: "QUARTER" },
        { from: await seedJournalExtendedCandidate(stack.db, { prefix: "ah-eighth", market: "ASIAN_HANDICAP:-0.25", selection: "HOME", book: HANDICAP_BOOK }), fraction: "EIGHTH" },
      ] as const;
      for (const { from, fraction } of cases) {
        const receipt = await stack.db.valueReceipt.findUniqueOrThrow({ where: { id: from.receiptId } });
        const breakdown = (receipt.receipt as { receipt: { extended?: { breakdown: Record<AhResult, string> } } }).receipt.extended?.breakdown;
        const decimalOdds = (await stack.db.manualOddsSelection.findUniqueOrThrow({ where: { oddsSnapshotId_selection: { oddsSnapshotId: receipt.oddsSnapshotId, selection: receipt.selection } } })).decimalOdds;
        const expected = decideJournalStake({
          stakeMode: "KELLY", kellyFraction: fraction, bankrollUnits: "100",
          pricing: breakdown ? { kind: "ASIAN_HANDICAP", breakdown, decimalOdds } : { kind: "BINARY", probability: receipt.modelProbability!, decimalOdds },
        });
        if (!expected.ok) throw new Error(`the seeded candidate ${from.seed.prefix} must have a positive Kelly stake`);

        const reply = await post(stack, kelly(from.receiptId, fraction));
        expect(reply.status, JSON.stringify(reply.body)).toBe(201);
        expect(reply.body).toEqual({ created: true, tradeId: reply.body.tradeId, action: "RECORD", stakeMode: "KELLY", stakeUnits: expected.stakeUnits });
        const row = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: reply.body.tradeId as string } });
        const stored = { stakeUnits: expected.stakeUnits, kellyVersion: "kelly-v1", kellyFraction: fraction, kellyOptimalFraction: expected.kellyOptimalFraction, bankrollBasisUnits: "100" };
        expect(row).toMatchObject({ ...stored, stakeMode: "KELLY", action: "RECORD", slotRevision: 1, policyVersion: "journal-policy-v1" });
        expect(row.receipt).toMatchObject({ ...stored, decimalOdds, modelProbability: receipt.modelProbability, valueReceiptId: from.receiptId });
        expect((row.receipt as { ahBreakdown?: unknown }).ahBreakdown).toEqual(breakdown);
      }
      const journal = await read(stack);
      expect(rowsOf(journal).map((row) => row.status)).toEqual(["PENDING", "PENDING", "PENDING", "PENDING"]);
    }, 90_000);

    it("record: the Kelly basis is the realized Kelly bankroll, and a corrected result leaves stored stakes alone", async () => {
      const stack = await startStack();
      const first = await candidate(stack, "basis-first");
      const firstKelly = await recorded(stack, kelly(first.receiptId, "QUARTER"));
      await recorded(stack, flat(first.receiptId));
      await recordResultAndSettle(stack.db, first.seed, { homeGoals: 1, awayGoals: 0 });
      const stake = Number((await stack.db.paperTrade.findUniqueOrThrow({ where: { id: firstKelly } })).stakeUnits);

      const second = await candidate(stack, "basis-second");
      const secondKelly = await recorded(stack, kelly(second.receiptId, "QUARTER"));
      const row = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: secondKelly } });
      // Only the Kelly win moves the basis: the settled flat trade belongs to the other series (D-10, D-11).
      expect(row.bankrollBasisUnits).not.toBe("100");
      expect(Number(row.bankrollBasisUnits)).toBeCloseTo(100 + stake * 1.4, 8);
      const receipt = await stack.db.valueReceipt.findUniqueOrThrow({ where: { id: second.receiptId } });
      expect(decideJournalStake({ stakeMode: "KELLY", kellyFraction: "QUARTER", bankrollUnits: row.bankrollBasisUnits!, pricing: { kind: "BINARY", probability: receipt.modelProbability!, decimalOdds: "2.4" } }))
        .toMatchObject({ ok: true, stakeUnits: row.stakeUnits });

      const before = await stack.db.paperTrade.findMany({ orderBy: { id: "asc" } });
      await recordResultAndSettle(stack.db, first.seed, { homeGoals: 0, awayGoals: 1 });
      expect(rowById(await read(stack), firstKelly)).toMatchObject({ outcome: "LOSS" });
      expect(await stack.db.paperTrade.findMany({ orderBy: { id: "asc" } })).toEqual(before);
      // A replay after the correction still answers with the stake stored then.
      expect(await post(stack, kelly(second.receiptId, "QUARTER"))).toMatchObject({ status: 200, body: { created: false, tradeId: secondKelly, stakeUnits: row.stakeUnits } });
    }, 90_000);

    it("record: a Kelly stake that is not positive is refused while the flat trade is accepted", async () => {
      const stack = await startStack();
      const poor = await candidate(stack, "poor-price", { decimalOdds: "1.2" });
      expect(await post(stack, kelly(poor.receiptId, "QUARTER"))).toMatchObject({ status: 422, body: { code: "KELLY_NOT_POSITIVE" } });
      expect(await post(stack, flat(poor.receiptId))).toMatchObject({ status: 201, body: { stakeUnits: "1" } });
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 60_000);

    it.each([
      { name: "negative", stake: "250", bankroll: "-150.0000", code: "BANKROLL_EXHAUSTED" },
      { name: "almost empty", stake: "99.99999", bankroll: "0.0000", code: "STAKE_ROUNDS_TO_ZERO" },
    ])("record: a $name Kelly bankroll refuses Kelly with $code and still accepts a flat trade", async ({ stake, bankroll, code }) => {
      const stack = await startStack();
      const lost = await candidate(stack, "exhaust");
      await insertPaperTradeRow(stack.db, kellyRow(lost, "exhaust-kelly", { stakeUnits: stake }));
      await recordResultAndSettle(stack.db, lost.seed, { homeGoals: 0, awayGoals: 1 });
      const next = await candidate(stack, "after");

      const journal = await read(stack);
      expect(seriesOf(journal, "KELLY").realizedBankrollUnits).toBe(bankroll);
      expect(journal.availableReceipts[0]!.previews.map((preview) => preview.refusal)).toEqual([null, code, code]);
      expect(await post(stack, kelly(next.receiptId, "QUARTER"))).toMatchObject({ status: 422, body: { code } });
      expect(await post(stack, flat(next.receiptId))).toMatchObject({ status: 201, body: { stakeUnits: "1" } });
      expect(await stack.db.paperTrade.count()).toBe(2);
    }, 90_000);

    it("record: a repeated request answers 200 without a new row and another trade in the slot answers 409", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "replay");
      const created = await post(stack, flat(from.receiptId));
      expect(created.status).toBe(201);
      const replay = await post(stack, flat(from.receiptId));
      expect(replay.status).toBe(200);
      expect(replay.body).toEqual({ ...created.body, created: false });
      // FLAT and KELLY are separate slots of one receipt; another fraction competes for the Kelly slot (D-07).
      expect((await post(stack, kelly(from.receiptId, "QUARTER"))).status).toBe(201);
      expect(await post(stack, kelly(from.receiptId, "EIGHTH"))).toMatchObject({ status: 409, body: { code: "SLOT_OCCUPIED" } });

      const newer = await secondReceipt(stack, from, "newer");
      expect(await post(stack, flat(newer))).toMatchObject({ status: 409, body: { code: "SLOT_OCCUPIED" } });
      // The stored trade is answered even when the receipt would no longer be admitted.
      await moveKickoff(stack, from.seed.fixtureId, new Date(Date.now() - MINUTE));
      expect(await post(stack, flat(from.receiptId))).toMatchObject({ status: 200, body: { created: false, tradeId: created.body.tradeId } });
      expect(await stack.db.paperTrade.count()).toBe(2);
    }, 60_000);

    it("record: concurrent requests into one slot add exactly one row", async () => {
      const stack = await startStack();
      for (let round = 0; round < 4; round += 1) {
        const same = await candidate(stack, `race-same-${round}`);
        const identical = await Promise.all([post(stack, flat(same.receiptId)), post(stack, flat(same.receiptId))]);
        expect(identical.map((reply) => reply.status).sort(), `identical round ${round}`).toEqual([200, 201]);
        expect(identical[0]!.body.tradeId).toBe(identical[1]!.body.tradeId);
        expect(await stack.db.paperTrade.count({ where: { fixtureId: same.seed.fixtureId } })).toBe(1);

        const differing = await candidate(stack, `race-different-${round}`);
        const different = await Promise.all([post(stack, kelly(differing.receiptId, "QUARTER")), post(stack, kelly(differing.receiptId, "EIGHTH"))]);
        expect(different.map((reply) => reply.status).sort(), `different round ${round}`).toEqual([201, 409]);
        expect(different.find((reply) => reply.status === 409)!.body).toEqual({ code: "SLOT_OCCUPIED" });
        expect(await stack.db.paperTrade.count({ where: { fixtureId: differing.seed.fixtureId } })).toBe(1);
      }
    }, 90_000);

    it("record: an insert the database refuses is answered by the rule it broke, never by its message", async () => {
      const stack = await startStack();
      // The application clock runs an hour behind: admission passes and only the table trigger sees the kickoff.
      const started = await candidate(stack, "behind", { kickoff: new Date(Date.now() - 10 * MINUTE) });
      const slow = new JournalService(createPrismaJournalRepository({ database: stack.db, clock: () => new Date(Date.now() - HOUR) }));
      const failure = await slow.record(flat(started.receiptId)).then(() => null, (error: unknown) => error as { getStatus(): number; getResponse(): unknown });
      expect(failure!.getStatus()).toBe(422);
      expect(failure!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
      expect(await stack.db.paperTrade.count()).toBe(0);
    }, 60_000);
  });

  describe("corrections (D-21, D-22)", () => {
    it("correction: a cancel adds one row, replays with 200 and cannot be repeated with other parameters", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "cancel");
      const tradeId = await recorded(stack, flat(from.receiptId));
      const original = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: tradeId } });

      const created = await post(stack, cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"));
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body).toEqual({ created: true, tradeId: created.body.tradeId, action: "CANCEL", stakeMode: "FLAT", stakeUnits: null });
      expect(await stack.db.paperTrade.count()).toBe(2);
      const row = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: created.body.tradeId as string } });
      expect(row).toMatchObject({
        action: "CANCEL", fixtureId: from.seed.fixtureId, market: "ONE_X_TWO", selection: "HOME", stakeMode: "FLAT", slotRevision: 2,
        supersedesPaperTradeId: tradeId, correctionReason: "INPUT_ERROR", stakeUnits: null, kellyVersion: null, kellyFraction: null,
        kellyOptimalFraction: null, bankrollBasisUnits: null,
      });
      expect(await stack.db.paperTrade.findUniqueOrThrow({ where: { id: tradeId } })).toEqual(original);

      const replay = await post(stack, cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"));
      expect(replay).toMatchObject({ status: 200, body: { ...created.body, created: false } });
      expect(await post(stack, cancel(from.receiptId, "FLAT", tradeId, "CHANGED_MIND"))).toMatchObject({ status: 409, body: { code: "TRADE_ALREADY_SUPERSEDED" } });
      expect(await post(stack, replacement(from.receiptId, "QUARTER", tradeId))).toMatchObject({ status: 409, body: { code: "TRADE_ALREADY_SUPERSEDED" } });
      // A cancel record is the end of its chain.
      expect(await post(stack, cancel(from.receiptId, "FLAT", created.body.tradeId as string, "INPUT_ERROR"))).toMatchObject({ status: 422, body: { code: "TRADE_NOT_CORRECTABLE" } });
      expect(await stack.db.paperTrade.count()).toBe(2);
    }, 60_000);

    it("correction: a foreign receipt, a wrong mode and an unknown predecessor are refused; a cancel needs no admission", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "foreign");
      const other = await candidate(stack, "foreign-other");
      const tradeId = await recorded(stack, flat(from.receiptId));
      const refusals: ReadonlyArray<readonly [Record<string, string>, number, string]> = [
        [cancel(other.receiptId, "FLAT", tradeId, "WRONG_RECEIPT"), 422, "TRADE_NOT_CORRECTABLE"],
        [replacement(other.receiptId, "QUARTER", tradeId), 422, "TRADE_NOT_CORRECTABLE"],
        [cancel(from.receiptId, "KELLY", tradeId, "INPUT_ERROR"), 422, "TRADE_NOT_CORRECTABLE"],
        // The same mode and fraction would change nothing.
        [{ ...flat(from.receiptId), supersedesPaperTradeId: tradeId, reasonCode: "CHANGED_MIND" }, 422, "TRADE_NOT_CORRECTABLE"],
        [cancel(from.receiptId, "FLAT", "paper_missing", "INPUT_ERROR"), 404, "TRADE_NOT_FOUND"],
        [replacement(from.receiptId, "QUARTER", "paper_missing"), 404, "TRADE_NOT_FOUND"],
        [cancel("missing-receipt", "FLAT", tradeId, "INPUT_ERROR"), 404, "RECEIPT_NOT_FOUND"],
      ];
      for (const [params, status, code] of refusals) {
        expect(await post(stack, params), JSON.stringify(params)).toMatchObject({ status, body: { code } });
      }
      expect(await stack.db.paperTrade.count()).toBe(1);

      // The receipt is now superseded: a replacement passes the full selection rule and fails, the cancel is still possible.
      await secondReceipt(stack, from, "newer", { outcome: "NO_VALUE" });
      expect(await post(stack, replacement(from.receiptId, "QUARTER", tradeId))).toMatchObject({ status: 422, body: { code: "RECEIPT_SUPERSEDED" } });
      expect((await post(stack, cancel(from.receiptId, "FLAT", tradeId, "WRONG_RECEIPT"))).status).toBe(201);
      expect(await stack.db.paperTrade.count()).toBe(2);
    }, 60_000);

    it("correction: a change of mode or fraction adds one row whose stake is decided at that moment", async () => {
      const stack = await startStack();
      const moved = await candidate(stack, "to-kelly");
      const flatId = await recorded(stack, flat(moved.receiptId));
      const toEighth = await post(stack, replacement(moved.receiptId, "EIGHTH", flatId));
      expect(toEighth.status, JSON.stringify(toEighth.body)).toBe(201);
      expect(await stack.db.paperTrade.count()).toBe(2);
      const eighth = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: toEighth.body.tradeId as string } });
      expect(eighth).toMatchObject({ stakeMode: "KELLY", kellyFraction: "EIGHTH", slotRevision: 1, bankrollBasisUnits: "100", supersedesPaperTradeId: flatId, correctionReason: "CHANGED_MIND" });
      expect(toEighth.body.stakeUnits).toBe(eighth.stakeUnits);
      expect(await post(stack, replacement(moved.receiptId, "EIGHTH", flatId))).toMatchObject({ status: 200, body: { created: false, tradeId: eighth.id, stakeUnits: eighth.stakeUnits } });
      // The replacement freed the flat slot of the same receipt.
      expect((await post(stack, flat(moved.receiptId))).status).toBe(201);

      const refraction = await candidate(stack, "to-eighth");
      const quarterId = await recorded(stack, kelly(refraction.receiptId, "QUARTER"));
      const quarter = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: quarterId } });
      // Another Kelly trade settles in between, so the correction sees a different bankroll.
      const winner = await candidate(stack, "winner");
      await recorded(stack, kelly(winner.receiptId, "QUARTER"));
      await recordResultAndSettle(stack.db, winner.seed, { homeGoals: 1, awayGoals: 0 });
      expect(await post(stack, replacement(refraction.receiptId, "QUARTER", quarterId))).toMatchObject({ status: 422, body: { code: "TRADE_NOT_CORRECTABLE" } });

      const before = await stack.db.paperTrade.count();
      const corrected = await post(stack, replacement(refraction.receiptId, "EIGHTH", quarterId));
      expect(corrected.status, JSON.stringify(corrected.body)).toBe(201);
      expect(await stack.db.paperTrade.count()).toBe(before + 1);
      const row = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: corrected.body.tradeId as string } });
      expect(row).toMatchObject({ kellyFraction: "EIGHTH", slotRevision: 2, supersedesPaperTradeId: quarterId });
      expect(Number(row.bankrollBasisUnits)).toBeGreaterThan(100);
      const receipt = await stack.db.valueReceipt.findUniqueOrThrow({ where: { id: refraction.receiptId } });
      expect(decideJournalStake({ stakeMode: "KELLY", kellyFraction: "EIGHTH", bankrollUnits: row.bankrollBasisUnits!, pricing: { kind: "BINARY", probability: receipt.modelProbability!, decimalOdds: "2.4" } }))
        .toMatchObject({ ok: true, stakeUnits: row.stakeUnits });
      expect(await stack.db.paperTrade.findUniqueOrThrow({ where: { id: quarterId } })).toEqual(quarter);
    }, 90_000);

    it("correction: a replacement into an occupied slot answers 409", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "occupied");
      const flatId = await recorded(stack, flat(from.receiptId));
      const kellyId = await recorded(stack, kelly(from.receiptId, "QUARTER"));
      expect(await post(stack, replacement(from.receiptId, "EIGHTH", flatId))).toMatchObject({ status: 409, body: { code: "SLOT_OCCUPIED" } });
      expect(await post(stack, { ...flat(from.receiptId), supersedesPaperTradeId: kellyId, reasonCode: "CHANGED_MIND" })).toMatchObject({ status: 409, body: { code: "SLOT_OCCUPIED" } });
      expect(await stack.db.paperTrade.count()).toBe(2);
    }, 60_000);

    it.each([
      { moment: "kickoff", code: "FIXTURE_STARTED" },
      { moment: "a result", code: "FIXTURE_SETTLED" },
    ])("correction: after $moment neither a cancel nor a replacement is accepted ($code)", async ({ code }) => {
      const stack = await startStack();
      const from = await candidate(stack, "closed");
      const tradeId = await recorded(stack, flat(from.receiptId));
      if (code === "FIXTURE_STARTED") await moveKickoff(stack, from.seed.fixtureId, new Date(Date.now() - MINUTE));
      else await insertResultVersion(stack, from);

      for (const params of [cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"), replacement(from.receiptId, "QUARTER", tradeId)]) {
        expect(await post(stack, params), params.action).toMatchObject({ status: 422, body: { code } });
      }
      expect(await stack.db.paperTrade.count()).toBe(1);
      expect(rowById(await read(stack), tradeId)).toMatchObject({ status: "PENDING", correctable: false, correctionPreviews: null });
    }, 60_000);

    it("correction: a cancel the database refuses is answered by the rule it broke", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "late-cancel");
      const tradeId = await recorded(stack, flat(from.receiptId));
      await moveKickoff(stack, from.seed.fixtureId, new Date(Date.now() - MINUTE));
      // The application clock runs an hour behind, so only the table trigger sees that the match has started.
      const slow = new JournalService(createPrismaJournalRepository({ database: stack.db, clock: () => new Date(Date.now() - HOUR) }));
      const failure = await slow.record(cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR")).then(() => null, (error: unknown) => error as { getStatus(): number; getResponse(): unknown });
      expect(failure!.getStatus()).toBe(422);
      expect(failure!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 60_000);

    it("correction: after a cancel the same receipt is recorded again with a new id and the next slot revision", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "again");
      const firstId = await recorded(stack, flat(from.receiptId));
      await recorded(stack, cancel(from.receiptId, "FLAT", firstId, "CHANGED_MIND"));
      const again = await recorded(stack, flat(from.receiptId));
      expect(again).not.toBe(firstId);
      expect(await stack.db.paperTrade.findUniqueOrThrow({ where: { id: again } })).toMatchObject({ slotRevision: 3, supersedesPaperTradeId: null, correctionReason: null });
      expect(await post(stack, flat(from.receiptId))).toMatchObject({ status: 200, body: { created: false, tradeId: again } });
      expect(await stack.db.paperTrade.count()).toBe(3);
      expect((await read(stack)).chains.map((chain) => chain.rows.map((row) => row.status))).toEqual([["PENDING"], ["CANCELLED", "CANCEL_RECORD"]]);
    }, 60_000);

    it("correction: the history keeps the whole chain and only its active end enters a series", async () => {
      const stack = await startStack();
      const dropped = await candidate(stack, "dropped");
      const droppedFlat = await recorded(stack, flat(dropped.receiptId));
      const droppedKelly = await recorded(stack, replacement(dropped.receiptId, "QUARTER", droppedFlat));
      const droppedCancel = await recorded(stack, cancel(dropped.receiptId, "KELLY", droppedKelly, "WRONG_RECEIPT"));
      const kept = await candidate(stack, "kept");
      const keptFlat = await recorded(stack, flat(kept.receiptId));
      const keptKelly = await recorded(stack, replacement(kept.receiptId, "EIGHTH", keptFlat));
      await recordResultAndSettle(stack.db, kept.seed, { homeGoals: 1, awayGoals: 0 });

      const journal = await read(stack);
      expect(journal.chains.map((chain) => chain.chainId)).toEqual([keptFlat, droppedFlat]);
      expect(journal.chains[1]!.rows.map((row) => [row.tradeId, row.status, row.correctionReason, row.cancellationReason])).toEqual([
        [droppedFlat, "REPLACED", null, null],
        [droppedKelly, "CANCELLED", "CHANGED_MIND", "WRONG_RECEIPT"],
        [droppedCancel, "CANCEL_RECORD", "WRONG_RECEIPT", null],
      ]);
      expect(journal.chains[0]!.rows.map((row) => [row.tradeId, row.status])).toEqual([[keptFlat, "REPLACED"], [keptKelly, "SETTLED"]]);
      // A replaced row never counts, although its receipt has a settlement.
      expect(seriesOf(journal, "FLAT")).toMatchObject({ state: "NO_TRADES", realizedBankrollUnits: "100.0000", counts: { settled: 0, pending: 0, voided: 0, cancelled: 0 } });
      expect(seriesOf(journal, "KELLY")).toMatchObject({ state: "AVAILABLE", counts: { settled: 1, pending: 0, voided: 0, cancelled: 1 } });
      expect(splitOf(journal, "KELLY", "flat-one-unit-v1").stakedUnits).toBe(rowById(journal, keptKelly).stakeUnits);
    }, 90_000);

    it("correction: concurrent corrections of one trade add exactly one row", async () => {
      const stack = await startStack();
      for (let round = 0; round < 3; round += 1) {
        const same = await candidate(stack, `twice-${round}`);
        const sameId = await recorded(stack, flat(same.receiptId));
        const params = cancel(same.receiptId, "FLAT", sameId, "INPUT_ERROR");
        const identical = await Promise.all([post(stack, params), post(stack, params)]);
        expect(identical.map((reply) => reply.status).sort(), `identical round ${round}`).toEqual([200, 201]);

        const rival = await candidate(stack, `rival-${round}`);
        const rivalId = await recorded(stack, flat(rival.receiptId));
        const different = await Promise.all([post(stack, cancel(rival.receiptId, "FLAT", rivalId, "INPUT_ERROR")), post(stack, replacement(rival.receiptId, "QUARTER", rivalId))]);
        expect(different.map((reply) => reply.status).sort(), `different round ${round}`).toEqual([201, 409]);
        expect(different.find((reply) => reply.status === 409)!.body).toEqual({ code: "TRADE_ALREADY_SUPERSEDED" });
        for (const { seed } of [same, rival]) expect(await stack.db.paperTrade.count({ where: { fixtureId: seed.fixtureId } })).toBe(2);
      }
    }, 90_000);

    it("reschedule: a trade whose stored kickoff has passed stays frozen after the match is moved into the future", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "moved");
      const tradeId = await recorded(stack, flat(from.receiptId));
      const previous = await storedKickoff(stack, from.seed.fixtureId);
      expect(await receiptKickoff(stack, tradeId)).toBe(previous.toISOString());
      await moveKickoff(stack, from.seed.fixtureId, new Date(previous.getTime() + 7 * DAY));

      // Past the previous kickoff (two hours from the seed) and a week before the new one: the table trigger sees only the latter.
      const later = serviceAhead(stack, 3 * HOUR);
      expect(rowById(await later.read({}), tradeId)).toMatchObject({ status: "PENDING", correctable: false, correctionPreviews: null });
      for (const params of [cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"), replacement(from.receiptId, "QUARTER", tradeId)]) {
        const failure = await refusalOf(later, params);
        expect(failure?.getStatus(), params.action).toBe(422);
        expect(failure!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
      }
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 60_000);

    it.each([
      { name: "an instant an hour ago", stored: () => new Date(Date.now() - HOUR).toISOString() },
      { name: "unreadable text", stored: () => "not-an-instant" },
    ])("reschedule: over HTTP a trade whose stored kickoff is $name cannot be corrected although the match is ahead", async ({ stored }) => {
      const stack = await startStack();
      const from = await candidate(stack, "stored");
      const tradeId = "stored-kickoff-trade";
      await insertPaperTradeRow(stack.db, {
        id: tradeId, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId,
        receipt: { valueReceiptId: from.receiptId, action: "RECORD", stakeMode: "FLAT", stakeUnits: "1", kickoffAtRecord: stored() },
      });

      expect(rowById(await read(stack), tradeId)).toMatchObject({ status: "PENDING", correctable: false, correctionPreviews: null });
      for (const params of [cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"), replacement(from.receiptId, "QUARTER", tradeId)]) {
        expect(await post(stack, params), params.action).toMatchObject({ status: 422, body: { code: "FIXTURE_STARTED" } });
      }
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 60_000);

    it("reschedule: a postponement before the previous kickoff leaves cancel and replacement open and stores the new time", async () => {
      const stack = await startStack();
      const dropped = await candidate(stack, "early-cancel");
      const changed = await candidate(stack, "early-change");
      const droppedId = await recorded(stack, flat(dropped.receiptId));
      const changedId = await recorded(stack, flat(changed.receiptId));
      const postponedTo = new Date(Date.now() + 7 * DAY);
      for (const { seed } of [dropped, changed]) await moveKickoff(stack, seed.fixtureId, postponedTo);

      const open = await read(stack);
      for (const tradeId of [droppedId, changedId]) expect(rowById(open, tradeId)).toMatchObject({ correctable: true });
      const cancelId = await recorded(stack, cancel(dropped.receiptId, "FLAT", droppedId, "INPUT_ERROR"));
      const successorId = await recorded(stack, replacement(changed.receiptId, "QUARTER", changedId));
      for (const tradeId of [cancelId, successorId]) expect(await receiptKickoff(stack, tradeId)).toBe(postponedTo.toISOString());
      // The successor was decided by the new time, so the previous one no longer closes it.
      expect(rowById(await serviceAhead(stack, 3 * HOUR).read({}), successorId)).toMatchObject({ correctable: true });
    }, 90_000);

    it("reschedule: a row stored without a kickoff is judged by the current schedule and can be cancelled", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "unkeyed");
      const tradeId = "unkeyed-trade";
      await insertPaperTradeRow(stack.db, { id: tradeId, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId });
      expect(await receiptKickoff(stack, tradeId)).toBeUndefined();
      expect(rowById(await read(stack), tradeId)).toMatchObject({ status: "PENDING", correctable: true });
      expect((await post(stack, cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"))).status).toBe(201);
    }, 60_000);
  });

  describe("schedule history of a rescheduled fixture (D-05, D-21)", () => {
    it.each<{ provider: ScheduleProvider }>([{ provider: "football-data.org" }, { provider: "api-football" }])(
      "reschedule: a started match moved into the future takes no new trade without any earlier one ($provider)",
      async ({ provider }) => {
        const stack = await startStack();
        const from = await candidate(stack, "started-moved");
        const movedTo = ahead(7 * DAY);
        await scheduleRow(stack, from.seed.fixtureId, { provider, kickoff: ago(30 * MINUTE), announced: ago(2 * DAY) });
        await scheduleRow(stack, from.seed.fixtureId, { provider, kickoff: movedTo, announced: ago(10 * MINUTE) });
        await moveKickoff(stack, from.seed.fixtureId, movedTo);

        await expectClosedForRecording(stack, from.receiptId);
        // The odds intake accepts a book again once the kickoff is ahead; the receipt priced from it is closed as well.
        const odds = await seedScannerOdds(stack.db, from.seed, { market: "ONE_X_TWO", selections: CORE_BOOK, tag: "after-move", submittedAt: new Date() });
        const late = await insertScannerReceipt(stack.db, from.seed, buildCoreValueReceipt(from.seed, odds, "ONE_X_TWO", "HOME", { outcome: "VALUE_CANDIDATE" }), { createdAt: ahead(1_000) });
        await expectClosedForRecording(stack, late);
        expect(await stack.db.paperTrade.count()).toBe(0);
      },
      90_000,
    );

    it("reschedule: a move seen before the previous time keeps the fixture open, also after a repeated synchronisation", async () => {
      const stack = await startStack();
      const cases: ReadonlyArray<{ provider: ScheduleProvider; observed?: Date }> = [
        // The repeated synchronisation moved observedAt past the previous time; sourceUpdatedAt still precedes it.
        { provider: "football-data.org", observed: ago(5 * MINUTE) },
        { provider: "api-football" },
      ];
      for (const [index, { provider, observed }] of cases.entries()) {
        const from = await candidate(stack, `announced-${index}`);
        const movedTo = ahead(7 * DAY);
        await scheduleRow(stack, from.seed.fixtureId, { provider, kickoff: ago(30 * MINUTE), announced: ago(2 * DAY) });
        await scheduleRow(stack, from.seed.fixtureId, { provider, kickoff: movedTo, announced: ago(DAY), ...(observed ? { observed } : {}) });
        await moveKickoff(stack, from.seed.fixtureId, movedTo);

        expect((await read(stack)).availableReceipts.map((option) => option.receiptId), provider).toContain(from.receiptId);
        const tradeId = await recorded(stack, flat(from.receiptId));
        expect(await receiptKickoff(stack, tradeId), provider).toBe(movedTo.toISOString());
        expect(rowById(await read(stack), tradeId), provider).toMatchObject({ correctable: true });
      }
    }, 90_000);

    it("reschedule: after the previous time the stored trade stays frozen and a free slot opens only if the move was seen before it", async () => {
      const stack = await startStack();
      const announced = await candidate(stack, "seen-ahead");
      const silent = await candidate(stack, "seen-never");
      const announcedId = await recorded(stack, flat(announced.receiptId));
      const silentId = await recorded(stack, flat(silent.receiptId));
      const movedTo = ahead(7 * DAY);
      // After the stored trade and before the previous kickoff, two hours from the seed.
      await scheduleRow(stack, announced.seed.fixtureId, { kickoff: movedTo, announced: ahead(30 * MINUTE) });
      for (const { seed } of [announced, silent]) await moveKickoff(stack, seed.fixtureId, movedTo);

      const later = serviceAhead(stack, 3 * HOUR);
      const journal = await later.read({});
      for (const tradeId of [announcedId, silentId]) expect(rowById(journal, tradeId)).toMatchObject({ correctable: false, correctionPreviews: null });
      expect(journal.availableReceipts.map((option) => option.receiptId)).toEqual([announced.receiptId]);
      expect((await refusalOf(later, cancel(announced.receiptId, "FLAT", announcedId, "INPUT_ERROR")))!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
      expect((await refusalOf(later, kelly(silent.receiptId, "QUARTER")))!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
      await expect(later.record(kelly(announced.receiptId, "QUARTER"))).resolves.toMatchObject({ created: true, stakeMode: "KELLY" });
      expect(await stack.db.paperTrade.count()).toBe(3);
    }, 90_000);

    it("reschedule: another time announced after the current one closes the fixture once it has passed", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "withdrawn");
      const current = ahead(7 * DAY);
      await scheduleRow(stack, from.seed.fixtureId, { kickoff: current, announced: ago(3 * DAY) });
      await scheduleRow(stack, from.seed.fixtureId, { kickoff: ago(30 * MINUTE), announced: ago(2 * DAY) });
      await moveKickoff(stack, from.seed.fixtureId, current);

      await expectClosedForRecording(stack, from.receiptId);
      expect(await stack.db.paperTrade.count()).toBe(0);
    }, 60_000);

    it("reschedule: a row without a stored kickoff is frozen by a passed time of the history", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "unkeyed-moved");
      const tradeId = "unkeyed-moved-trade";
      await insertPaperTradeRow(stack.db, { id: tradeId, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId });
      const movedTo = ahead(7 * DAY);
      await scheduleRow(stack, from.seed.fixtureId, { kickoff: ago(30 * MINUTE), announced: ago(2 * DAY) });
      await scheduleRow(stack, from.seed.fixtureId, { kickoff: movedTo, announced: ago(10 * MINUTE) });
      await moveKickoff(stack, from.seed.fixtureId, movedTo);

      expect(rowById(await read(stack), tradeId)).toMatchObject({ status: "PENDING", correctable: false, correctionPreviews: null });
      expect(await post(stack, cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR"))).toMatchObject({ status: 422, body: { code: "FIXTURE_STARTED" } });
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 60_000);

    it("reschedule: a passed kickoff stored with another trade of the fixture closes it without provider history", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "trade-history");
      await insertPaperTradeRow(stack.db, kellyRow(from, "earlier-kelly", {
        receipt: { valueReceiptId: from.receiptId, action: "RECORD", stakeMode: "KELLY", stakeUnits: "7.75", kickoffAtRecord: ago(HOUR).toISOString() },
      }));

      expect(await stack.db.fixtureProvenance.count()).toBe(0);
      expect(await post(stack, flat(from.receiptId))).toMatchObject({ status: 422, body: { code: "FIXTURE_STARTED" } });
      expect((await read(stack, `?receipt=${from.receiptId}`)).requestedReceipt).toEqual({ receiptId: from.receiptId, refusal: "FIXTURE_STARTED" });
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 60_000);

    it("reschedule: an unreadable provider kickoff closes its fixture and a payload without one is ignored", async () => {
      const stack = await startStack();
      const unreadable = await candidate(stack, "unreadable-history");
      const unrelated = await candidate(stack, "unrelated-history");
      await scheduleRow(stack, unreadable.seed.fixtureId, { kickoff: "to be confirmed", announced: ago(DAY) });
      await stack.db.fixtureProvenance.create({ data: { fixtureId: unrelated.seed.fixtureId, provider: "football-data.org", payloadHash: "journal-no-kickoff", rawPayload: { id: 1 } } });

      // The read stays available and only the unreadable fixture is closed.
      expect((await read(stack)).availableReceipts.map((option) => option.receiptId)).toEqual([unrelated.receiptId]);
      await expectClosedForRecording(stack, unreadable.receiptId);
      expect((await post(stack, flat(unrelated.receiptId))).status).toBe(201);
    }, 60_000);
  });

  describe("schedule void (D-13 as amended, the D-21 exception)", () => {
    it("void: a trade on a match postponed past the window reads as voided and a cancel frees its slot for a new record", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "void-moved");
      const movedTo = ahead(7 * DAY);
      await scheduleRow(stack, from.seed.fixtureId, { kickoff: movedTo, announced: ago(6 * DAY) });
      await moveKickoff(stack, from.seed.fixtureId, movedTo);
      const tradeId = "void-moved-trade";
      await insertPaperTradeRow(stack.db, {
        id: tradeId, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId,
        receipt: { valueReceiptId: from.receiptId, action: "RECORD", stakeMode: "FLAT", stakeUnits: "1", kickoffAtRecord: ago(5 * DAY).toISOString() },
      });
      const original = await stack.db.paperTrade.findUniqueOrThrow({ where: { id: tradeId } });

      const journal = await read(stack);
      expect(journal.policy).toMatchObject({ scheduleVoidVersion: "schedule-void-v1", scheduleVoidWindowHours: 48 });
      expect(rowById(journal, tradeId)).toMatchObject({ status: "VOIDED", voidReason: "SCHEDULE", releasable: true, outcome: null, resultUnits: null, correctable: false, correctionPreviews: null });
      expect(seriesOf(journal, "FLAT")).toMatchObject({ state: "NOTHING_SETTLED", pendingStakeUnits: "0.0000", realizedBankrollUnits: "100.0000", points: [], counts: { settled: 0, pending: 0, voided: 1, cancelled: 0 } });

      // The slot stays taken until the operator cancels the voided record.
      const newer = await secondReceipt(stack, from, "after-move");
      const occupied = await read(stack, `?receipt=${newer}`);
      expect(occupied.availableReceipts.find((option) => option.receiptId === newer)!.previews[0]).toMatchObject({ stakeMode: "FLAT", occupied: true });
      expect(await post(stack, flat(newer))).toMatchObject({ status: 409, body: { code: "SLOT_OCCUPIED" } });
      // Releasing is a cancel only: a change of stake mode stays refused.
      expect(await post(stack, replacement(from.receiptId, "QUARTER", tradeId))).toMatchObject({ status: 422, body: { code: "FIXTURE_STARTED" } });

      const cancelId = await recorded(stack, cancel(from.receiptId, "FLAT", tradeId, "CHANGED_MIND"));
      const againId = await recorded(stack, flat(newer));
      for (const id of [cancelId, againId]) expect(await receiptKickoff(stack, id)).toBe(movedTo.toISOString());
      const rows = await stack.db.paperTrade.findMany({ orderBy: { slotRevision: "asc" } });
      expect(rows.map((row) => [row.id, row.slotRevision])).toEqual([[tradeId, 1], [cancelId, 2], [againId, 3]]);
      expect(rows[0]).toEqual(original);

      const after = await read(stack);
      expect(rowById(after, tradeId)).toMatchObject({ status: "CANCELLED", voidReason: null, releasable: false });
      expect(rowById(after, againId)).toMatchObject({ status: "PENDING", voidReason: null, releasable: false, correctable: true });
      expect(seriesOf(after, "FLAT")).toMatchObject({ pendingStakeUnits: "1.0000", counts: { settled: 0, pending: 1, voided: 0, cancelled: 1 } });
    }, 90_000);

    it.each([{ status: "POSTPONED" }, { status: "CANCELLED" }])(
      "void: a $status fixture without a result stays pending until the window has passed and then takes no correction",
      async ({ status }) => {
        const stack = await startStack();
        const from = await candidate(stack, "void-off");
        const tradeId = await recorded(stack, flat(from.receiptId));
        await stack.db.fixture.update({ where: { id: from.seed.fixtureId }, data: { status } });
        expect(rowById(await read(stack), tradeId)).toMatchObject({ status: "PENDING", voidReason: null, releasable: false, correctable: true });

        // Five days ahead: the window of a kickoff two hours from the seed has passed, and so has the current kickoff.
        const later = serviceAhead(stack, 5 * DAY);
        const journal = await later.read({});
        expect(rowById(journal, tradeId)).toMatchObject({ status: "VOIDED", voidReason: "SCHEDULE", releasable: false, correctable: false, correctionPreviews: null });
        expect(seriesOf(journal, "FLAT")).toMatchObject({ pendingStakeUnits: "0.0000", counts: { settled: 0, pending: 0, voided: 1, cancelled: 0 } });
        expect((await refusalOf(later, cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR")))!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
        // A repeated flat request would answer with the stored row, so the other stake mode is asked.
        expect((await refusalOf(later, kelly(from.receiptId, "QUARTER")))!.getResponse()).toEqual({ code: "FIXTURE_NOT_SCHEDULED" });
        expect(await stack.db.paperTrade.count()).toBe(1);
      },
      90_000,
    );

    it("void: a match moved past the window stays pending and correctable by the earlier rules until the window has passed", async () => {
      const stack = await startStack();
      const from = await candidate(stack, "void-early");
      const tradeId = await recorded(stack, flat(from.receiptId));
      await moveKickoff(stack, from.seed.fixtureId, ahead(7 * DAY));

      const open = await read(stack);
      expect(rowById(open, tradeId)).toMatchObject({ status: "PENDING", voidReason: null, releasable: false, correctable: true });
      expect(seriesOf(open, "FLAT")).toMatchObject({ pendingStakeUnits: "1.0000", counts: { pending: 1, voided: 0 } });
      // Past the stored kickoff, still inside the window: frozen and not releasable.
      const frozen = serviceAhead(stack, 3 * HOUR);
      expect(rowById(await frozen.read({}), tradeId)).toMatchObject({ status: "PENDING", voidReason: null, releasable: false, correctable: false });
      expect((await refusalOf(frozen, cancel(from.receiptId, "FLAT", tradeId, "INPUT_ERROR")))!.getResponse()).toEqual({ code: "FIXTURE_STARTED" });
      expect(await stack.db.paperTrade.count()).toBe(1);
    }, 90_000);

    it("void: a match played after the window stays voided, also against the saved schedule, and one played in time settles", async () => {
      const stack = await startStack();
      const late = await candidate(stack, "void-late");
      const inTime = await candidate(stack, "void-in-time");
      const decidedBy = ago(5 * DAY);
      for (const [id, from, kickoff] of [["void-late-trade", late, decidedBy], ["void-in-time-trade", inTime, ago(HOUR)]] as const) {
        await insertPaperTradeRow(stack.db, {
          id, fixtureId: from.seed.fixtureId, valueReceiptId: from.receiptId,
          receipt: { valueReceiptId: from.receiptId, action: "RECORD", stakeMode: "FLAT", stakeUnits: "1", kickoffAtRecord: kickoff.toISOString() },
        });
      }
      for (const { seed } of [late, inTime]) await recordResultAndSettle(stack.db, seed, { homeGoals: 1, awayGoals: 0 });
      expect(await stack.db.valueSettlement.count()).toBe(2);

      const expectFigures = (journal: JournalResponse): void => {
        expect(rowById(journal, "void-late-trade")).toMatchObject({ status: "VOIDED", voidReason: "SCHEDULE", releasable: false, outcome: null, resultUnits: null, settlementPolicyVersion: null });
        expect(rowById(journal, "void-in-time-trade")).toMatchObject({ status: "SETTLED", voidReason: null, releasable: false, outcome: "WIN", resultUnits: "1.4000" });
        expect(seriesOf(journal, "FLAT")).toMatchObject({ state: "AVAILABLE", realizedBankrollUnits: "101.4000", pendingStakeUnits: "0.0000", counts: { settled: 1, pending: 0, voided: 1, cancelled: 0 } });
        expect(splitOf(journal, "FLAT", "flat-one-unit-v1")).toMatchObject({ settledCount: 1, stakedUnits: "1.0000", resultUnits: "1.4000" });
      };
      expectFigures(await read(stack));

      // Synchronisation did not follow the match: the fixture shows the saved time again, the result still says when it was played.
      await moveKickoff(stack, late.seed.fixtureId, decidedBy);
      expect((await storedKickoff(stack, late.seed.fixtureId)).toISOString()).toBe(decidedBy.toISOString());
      expectFigures(await read(stack));
    }, 120_000);
  });
});
