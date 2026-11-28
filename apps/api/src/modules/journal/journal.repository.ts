import { createHash } from "node:crypto";

import type { PrismaClient } from "@bet-stats/database";
import { JOURNAL_POLICY_V1, type JournalChain, type JournalCommand, type JournalMutationResult, type JournalRefusalCode, type JournalStakeMode, type JournalTradesSnapshot } from "@bet-stats/domain";

/**
 * The only door to the PaperTrade table (D-23). Writes are inserts only: the table trigger refuses UPDATE and DELETE and
 * re-checks lineage, timing and the slot chain. Odds and probability are read here from the stored receipt (D-06);
 * the command carries identifiers and enumeration values only. No operator identity is read or stored.
 */

export interface JournalRepository {
  /** Records one flat trade without a predecessor. Throws an error with a typed `code` on a refusal. */
  record(command: JournalCommand): Promise<JournalMutationResult>;
  read(): Promise<JournalTradesSnapshot>;
}

function refusal(code: JournalRefusalCode): Error & { readonly code: JournalRefusalCode } {
  return Object.assign(new Error(code), { code, name: "JournalRefusal" });
}

/** A slot holds at most one unsuperseded record (D-07). */
interface Slot {
  readonly fixtureId: string;
  readonly market: string;
  readonly selection: string;
  readonly stakeMode: JournalStakeMode;
}

type SlotReader = Pick<PrismaClient, "paperTrade">;

const TRANSACTION_MAX_WAIT_MS = 5_000;
const TRANSACTION_TIMEOUT_MS = 8_000;
const STAKE_DECIMAL_PLACES = JOURNAL_POLICY_V1.stakeDecimalPlaces;

function activeRecord(reader: SlotReader, slot: Slot) {
  return reader.paperTrade.findFirst({
    where: { ...slot, action: "RECORD", supersededBy: { is: null } },
    select: { id: true, valueReceiptId: true, stakeUnits: true },
  });
}

/** The same receipt in an occupied slot is a replay of the stored trade; another receipt is a conflict. */
function replayOrOccupied(existing: { id: string; valueReceiptId: string; stakeUnits: string | null }, command: JournalCommand): JournalMutationResult {
  if (existing.valueReceiptId !== command.valueReceiptId) throw refusal("SLOT_OCCUPIED");
  return { created: false, tradeId: existing.id, action: "RECORD", stakeMode: command.stakeMode, stakeUnits: existing.stakeUnits };
}

/** Deterministic identity of a trade. The stake is not part of it; the slot revision keeps a re-recorded slot distinct. */
function tradeIdOf(command: JournalCommand, slotRevision: number): string {
  const identity = [JOURNAL_POLICY_V1.version, command.action, command.valueReceiptId, command.stakeMode, command.kellyFraction ?? null, command.supersedesPaperTradeId ?? null, slotRevision];
  return `paper_${createHash("sha256").update(JSON.stringify(identity), "utf8").digest("hex")}`;
}

/** Pads a stored plain decimal stake (at most four places by policy) to the fixed display scale, without rounding. */
function stakeText(stored: string): string {
  const [whole = "0", fraction = ""] = stored.split(".");
  return `${whole}.${fraction.padEnd(STAKE_DECIMAL_PLACES, "0")}`;
}

interface TradeRecord {
  readonly tradeId: string;
  readonly receiptId: string;
  readonly fixtureId: string;
  readonly market: string;
  readonly selection: string;
  readonly action: "RECORD" | "CANCEL";
  readonly stakeMode: JournalStakeMode;
  readonly kellyFraction: "QUARTER" | "EIGHTH" | null;
  readonly correctionReason: "INPUT_ERROR" | "WRONG_RECEIPT" | "CHANGED_MIND" | null;
  readonly stakeUnits: string | null;
  readonly kellyOptimalFraction: string | null;
  readonly bankrollBasisUnits: string | null;
  readonly policyVersion: string;
  readonly kellyVersion: string | null;
  readonly recordedAt: Date;
  readonly decimalOdds: string;
  readonly modelProbability: string;
  readonly kickoffAt: Date;
  readonly fixtureStatus: string;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly competition: string;
}

/** Every stored row is its own pending chain; settlement, chains and corrections are added by the full read model. */
function toPendingChain(row: TradeRecord): JournalChain {
  return {
    chainId: row.tradeId, fixtureId: row.fixtureId, homeTeam: row.homeTeam, awayTeam: row.awayTeam, competition: row.competition,
    kickoffAt: row.kickoffAt.toISOString(), fixtureStatus: row.fixtureStatus, market: row.market, selection: row.selection,
    rows: [{
      tradeId: row.tradeId, receiptId: row.receiptId, action: row.action, status: "PENDING", stakeMode: row.stakeMode,
      kellyFraction: row.kellyFraction, correctionReason: row.correctionReason, cancellationReason: null,
      stakeUnits: row.stakeUnits === null ? null : stakeText(row.stakeUnits), decimalOdds: row.decimalOdds, modelProbability: row.modelProbability,
      outcome: null, resultUnits: null, settlementPolicyVersion: null, kellyOptimalFraction: row.kellyOptimalFraction,
      bankrollBasisUnits: row.bankrollBasisUnits, policyVersion: row.policyVersion, kellyVersion: row.kellyVersion,
      recordedAt: row.recordedAt.toISOString(), correctable: false, correctionPreviews: null,
    }],
  };
}

export function createPrismaJournalRepository(options: { database: PrismaClient; clock?: () => Date }): JournalRepository {
  const { database } = options;
  const clock = options.clock ?? (() => new Date());

  return {
    async record(command) {
      // Remembered outside the transaction: a failed insert aborts it, and the slot is then read again.
      let attempted: Slot | null = null;
      try {
        // Default isolation (READ COMMITTED): every statement after the lock sees the rows committed by the previous holder.
        return await database.$transaction(async (transaction) => {
          const receipt = await transaction.valueReceipt.findUnique({
            where: { id: command.valueReceiptId },
            select: { fixtureId: true, market: true, selection: true, outcome: true, modelProbability: true, oddsSnapshotId: true },
          });
          if (!receipt) throw refusal("RECEIPT_NOT_FOUND");
          if (receipt.outcome !== "VALUE_CANDIDATE") throw refusal("NOT_VALUE_CANDIDATE");

          const slot: Slot = { fixtureId: receipt.fixtureId, market: receipt.market, selection: receipt.selection, stakeMode: command.stakeMode };
          // The same key as the table trigger: one lock per (fixture, market, selection) for both stake modes.
          await transaction.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `${slot.fixtureId}:${slot.market}:${slot.selection}:paper-trade`);

          const existing = await activeRecord(transaction, slot);
          if (existing) return replayOrOccupied(existing, command);

          const odds = await transaction.manualOddsSelection.findUnique({
            where: { oddsSnapshotId_selection: { oddsSnapshotId: receipt.oddsSnapshotId, selection: receipt.selection } },
            select: { decimalOdds: true },
          });
          if (!odds || receipt.modelProbability === null) throw refusal("RECEIPT_DATA_UNAVAILABLE");

          const latest = await transaction.paperTrade.aggregate({ where: { ...slot }, _max: { slotRevision: true } });
          const slotRevision = (latest._max.slotRevision ?? 0) + 1;
          const stakeUnits = JOURNAL_POLICY_V1.flatStakeUnits;
          const id = tradeIdOf(command, slotRevision);
          attempted = slot;
          await transaction.paperTrade.create({
            data: {
              id, ...slot, valueReceiptId: command.valueReceiptId, action: command.action, slotRevision,
              policyVersion: JOURNAL_POLICY_V1.version, stakeUnits,
              receipt: {
                policyVersion: JOURNAL_POLICY_V1.version, action: command.action, valueReceiptId: command.valueReceiptId, ...slot, stakeUnits,
                decimalOdds: odds.decimalOdds, modelProbability: receipt.modelProbability,
                kellyVersion: null, kellyFraction: null, kellyOptimalFraction: null, bankrollBasisUnits: null,
                supersedesPaperTradeId: null, correctionReason: null,
              },
            },
          });
          return { created: true, tradeId: id, action: command.action, stakeMode: command.stakeMode, stakeUnits };
        }, { maxWait: TRANSACTION_MAX_WAIT_MS, timeout: TRANSACTION_TIMEOUT_MS });
      } catch (error) {
        // The error text is never parsed: if the slot is now taken, the answer is the replay or the conflict.
        const slot = attempted as Slot | null;
        if (slot === null) throw error;
        const collision = await activeRecord(database, slot);
        if (collision) return replayOrOccupied(collision, command);
        throw error;
      }
    },

    async read() {
      // One statement; timestamptz is read AT TIME ZONE 'UTC', kickoffUtc already holds the UTC wall clock.
      const rows = await database.$queryRaw<TradeRecord[]>`
SELECT t.id AS "tradeId", t."valueReceiptId" AS "receiptId", t."fixtureId", t.market, t.selection, t.action, t."stakeMode",
       t."kellyFraction", t."correctionReason", t."stakeUnits", t."kellyOptimalFraction", t."bankrollBasisUnits",
       t."policyVersion", t."kellyVersion", (t."recordedAt" AT TIME ZONE 'UTC') AS "recordedAt",
       sel."decimalOdds", vr."modelProbability", fx."kickoffUtc" AS "kickoffAt", fx.status AS "fixtureStatus",
       hteam.name AS "homeTeam", ateam.name AS "awayTeam", lg.name AS competition
FROM "PaperTrade" t
JOIN "ValueReceipt" vr ON vr.id = t."valueReceiptId"
JOIN "ManualOddsSelection" sel ON sel."oddsSnapshotId" = vr."oddsSnapshotId" AND sel.selection = vr.selection
JOIN "Fixture" fx ON fx.id = t."fixtureId"
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
ORDER BY t."recordedAt" DESC, t.id DESC`;
      return { state: rows.length === 0 ? "EMPTY" : "NOTHING_SETTLED", generatedAt: clock().toISOString(), chains: rows.map(toPendingChain) };
    },
  };
}
