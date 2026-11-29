import type { PrismaClient } from "@bet-stats/database";

import {
  buildCoreValueReceipt,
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
