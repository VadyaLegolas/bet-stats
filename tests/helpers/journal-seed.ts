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
