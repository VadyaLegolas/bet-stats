import { createSettlementPipelineService, type PrismaClient } from "@bet-stats/database";

import {
  buildCoreValueReceipt,
  buildExtendedValueReceipt,
  insertScannerReceipt,
  seedScannerFixture,
  seedScannerOdds,
  type ScannerSeed,
  type SeededOdds,
} from "./scanner-seed.js";

/** Seed helpers of the Phase 16 journal tests. Built on the scanner seed: every step is an INSERT of new rows. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface JournalSeedOptions {
  /** Unique id prefix: many seeds live in one database. */
  readonly prefix: string;
  /**
   * Default: two hours from now. The seeded snapshot's cutoff is kickoff minus 3 hours, and a test that settles the
   * match first moves the kickoff to now minus 5 minutes, so a match that will be settled must start earlier than now
   * plus 2 hours 55 minutes. Otherwise settlement refuses the cutoff for not being before kickoff.
   */
  readonly kickoff?: Date | string;
  readonly kind?: "INITIAL" | "PRE_MATCH" | "LINEUP_CONFIRMED";
  readonly origin?: "PRODUCTION" | "BACKTEST";
  readonly outcome?: string;
  readonly homeName?: string;
  readonly awayName?: string;
  /** Price of the HOME selection of the seeded 1X2 book. */
  readonly decimalOdds?: string;
}

export interface JournalCandidate {
  readonly seed: ScannerSeed;
  readonly odds: SeededOdds;
  readonly receiptId: string;
}

/** Columns of one directly inserted journal row. Only the identity of the row has no default. */
export interface PaperTradeRowInput {
  readonly id: string;
  readonly fixtureId: string;
  readonly valueReceiptId: string;
  readonly market?: string;
  readonly selection?: string;
  readonly stakeMode?: string;
  readonly action?: string;
  readonly slotRevision?: number;
  readonly supersedesPaperTradeId?: string | null;
  readonly correctionReason?: string | null;
  readonly policyVersion?: string;
  readonly kellyVersion?: string | null;
  readonly kellyFraction?: string | null;
  readonly kellyOptimalFraction?: string | null;
  readonly bankrollBasisUnits?: string | null;
  readonly stakeUnits?: string | null;
  /** Default: the four claims the table trigger compares with the columns of this row. */
  readonly receipt?: Readonly<Record<string, unknown>>;
  /** Offered to the database, whose trigger overwrites it with its own clock. */
  readonly recordedAt?: string;
}

/**
 * Direct SQL INSERT of every PaperTrade column, bypassing the journal service: the database alone decides. The default row
 * is the first flat record of the HOME selection of the 1X2 market. Accepts a transaction client as well.
 */
export async function insertPaperTradeRow(db: Pick<PrismaClient, "$executeRawUnsafe">, row: PaperTradeRowInput): Promise<number> {
  const action = row.action ?? "RECORD";
  const stakeMode = row.stakeMode ?? "FLAT";
  // null is a deliberate value here, so only an omitted stake takes the default.
  const stakeUnits = row.stakeUnits === undefined ? "1" : row.stakeUnits;
  const receipt = row.receipt ?? { valueReceiptId: row.valueReceiptId, action, stakeMode, stakeUnits };
  return db.$executeRawUnsafe(
    `INSERT INTO "PaperTrade" (id,"fixtureId","valueReceiptId",market,selection,"stakeMode",action,"slotRevision","supersedesPaperTradeId","correctionReason","policyVersion","kellyVersion","kellyFraction","kellyOptimalFraction","bankrollBasisUnits","stakeUnits",receipt,"recordedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,COALESCE($18::timestamptz, now()))`,
    row.id, row.fixtureId, row.valueReceiptId, row.market ?? "ONE_X_TWO", row.selection ?? "HOME", stakeMode, action, row.slotRevision ?? 1,
    row.supersedesPaperTradeId ?? null, row.correctionReason ?? null, row.policyVersion ?? "journal-policy-v1", row.kellyVersion ?? null,
    row.kellyFraction ?? null, row.kellyOptimalFraction ?? null, row.bankrollBasisUnits ?? null, stakeUnits, JSON.stringify(receipt), row.recordedAt ?? null,
  );
}

/** One fixture with one value receipt on the HOME selection of a 1X2 book submitted 90 minutes ago. */
export async function seedJournalCandidate(db: PrismaClient, options: JournalSeedOptions): Promise<JournalCandidate> {
  const seed = await seedScannerFixture(db, {
    prefix: options.prefix,
    kickoff: options.kickoff ?? new Date(Date.now() + 2 * HOUR),
    ...(options.homeName ? { homeName: options.homeName } : {}),
    ...(options.awayName ? { awayName: options.awayName } : {}),
    forecast: { ...(options.kind ? { kind: options.kind } : {}), ...(options.origin ? { origin: options.origin } : {}) },
  });
  const odds = await seedScannerOdds(db, seed, {
    market: "ONE_X_TWO",
    selections: [["HOME", options.decimalOdds ?? "2.4"], ["DRAW", "3.3"], ["AWAY", "3.1"]],
    tag: "journal",
    submittedAt: new Date(Date.now() - 90 * MINUTE),
  });
  const row = buildCoreValueReceipt(seed, odds, "ONE_X_TWO", "HOME", options.outcome ? { outcome: options.outcome } : {});
  const receiptId = await insertScannerReceipt(db, seed, row);
  return { seed, odds, receiptId };
}

export interface JournalExtendedSeedOptions extends Pick<JournalSeedOptions, "prefix" | "kickoff" | "homeName" | "awayName"> {
  /** An Asian handicap line (for example `ASIAN_HANDICAP:-1`) or `EXACT_SCORE`. */
  readonly market: string;
  readonly selection: string;
  /** Every selection of the manual odds book with its price. */
  readonly book: ReadonlyArray<readonly [string, string]>;
}

/**
 * One fixture with one VALUE_CANDIDATE receipt of an extended market, priced from the sealed score matrix. The kickoff
 * horizon is the one of `seedJournalCandidate`.
 */
export async function seedJournalExtendedCandidate(db: PrismaClient, options: JournalExtendedSeedOptions): Promise<JournalCandidate> {
  const seed = await seedScannerFixture(db, {
    prefix: options.prefix,
    kickoff: options.kickoff ?? new Date(Date.now() + 2 * HOUR),
    ...(options.homeName ? { homeName: options.homeName } : {}),
    ...(options.awayName ? { awayName: options.awayName } : {}),
  });
  const odds = await seedScannerOdds(db, seed, { market: options.market, selections: options.book, tag: "journal", submittedAt: new Date(Date.now() - 90 * MINUTE) });
  const row = buildExtendedValueReceipt(seed, odds, options.market, options.selection, { outcome: "VALUE_CANDIDATE" });
  const receiptId = await insertScannerReceipt(db, seed, row);
  return { seed, odds, receiptId };
}

export interface JournalResultOptions {
  /** Lifecycle of the new result version. Default FINISHED. */
  readonly status?: "FINISHED" | "VOID" | "CANCELLED" | "ABANDONED" | "POSTPONED";
  /** Default 1-0 for a finished match; other lifecycles carry no score. */
  readonly homeGoals?: number;
  readonly awayGoals?: number;
}

/**
 * Appends the next result version of the seeded fixture (a correction supersedes the previous one) and runs the production
 * settlement pipeline for the base forecast snapshot. The first call moves the kickoff to now minus 5 minutes, after the
 * forecast cutoff and the odds submission; trades therefore have to be recorded before it.
 */
export async function recordResultAndSettle(db: PrismaClient, seed: ScannerSeed, options: JournalResultOptions = {}): Promise<void> {
  const { fixtureId, forecastSnapshotId, prefix } = seed;
  const latest = await db.resultVersion.findFirst({ where: { fixtureId }, orderBy: { revision: "desc" }, select: { id: true, revision: true } });
  if (!latest) {
    const moved = new Date(Date.now() - 5 * MINUTE);
    const { cutoff } = await db.forecastSnapshot.findUniqueOrThrow({ where: { id: forecastSnapshotId }, select: { cutoff: true } });
    if (cutoff.getTime() >= moved.getTime()) {
      throw new Error(`Cannot settle ${prefix}: the forecast cutoff (seeded kickoff minus 3 hours) must be earlier than now minus 5 minutes, so seed a kickoff earlier than now plus 2 hours 55 minutes.`);
    }
    // kickoffUtc is a timestamp without time zone: store the UTC wall clock explicitly.
    await db.$executeRawUnsafe(`UPDATE "Fixture" SET "kickoffUtc"=($2::timestamptz AT TIME ZONE 'UTC') WHERE id=$1`, fixtureId, moved.toISOString());
  }
  const { kickoffUtc } = await db.fixture.findUniqueOrThrow({ where: { id: fixtureId }, select: { kickoffUtc: true } });
  const status = options.status ?? "FINISHED";
  const finished = status === "FINISHED";
  const revision = (latest?.revision ?? 0) + 1;
  const resultVersionId = `${prefix}-result-${revision}`;
  const observationId = `${resultVersionId}-observation`;
  const observedAt = new Date().toISOString();
  await db.$executeRawUnsafe(
    `INSERT INTO "SourceObservation" (id,provider,"endpointFamily","externalIdentity","observedAt","payloadHash","rawPayload","payloadBytes") VALUES ($1,'test','RESULTS',$2,$3::timestamptz,$4,'{}',2)`,
    observationId, fixtureId, observedAt, `${observationId}-hash`,
  );
  await db.$executeRawUnsafe(
    `INSERT INTO "ResultVersion" (id,"fixtureId","observationId","effectiveAt","observedAt","homeGoals","awayGoals",status,revision,"supersedesResultVersionId") VALUES ($1,$2,$3,$4::timestamptz,$5::timestamptz,$6,$7,$8,$9,$10)`,
    resultVersionId, fixtureId, observationId, kickoffUtc.toISOString(), observedAt,
    finished ? options.homeGoals ?? 1 : null, finished ? options.awayGoals ?? 0 : null, status, revision, latest?.id ?? null,
  );
  await createSettlementPipelineService({ database: db }).process({
    fixtureId, resultVersionId, forecastSnapshotId, policyVersion: "settlement-policy-v1", correlationId: `${resultVersionId}-correlation`,
  });
}
