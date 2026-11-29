import { createHash } from "node:crypto";

import type { PrismaClient } from "@bet-stats/database";
import {
  JOURNAL_KELLY_VERSION, JOURNAL_POLICY_V1, SCANNER_MARKET_ORDER, SCANNER_SELECTION_ORDER, decideJournalStake, evaluateJournalAdmission, realizedBankrollUnits,
  type JournalCommand, type JournalMutationResult, type JournalReceiptFacts, type JournalRefusalCode, type JournalStakeMode, type JournalTradeFact,
} from "@bet-stats/domain";

/**
 * The only door to the PaperTrade table (D-23). Writes are inserts only: the table trigger refuses UPDATE and DELETE and
 * re-checks lineage, timing and the slot chain. Odds and probability are read here from the stored receipt (D-06);
 * the command carries identifiers and enumeration values only. No operator identity is read or stored.
 */

export interface JournalRepository {
  /** The injected server clock: every time rule of a read or a write uses it. */
  now(): Date;
  /** Every stored row with the facts its status is derived from, in one statement. */
  loadTrades(): Promise<readonly JournalTradeFact[]>;
  /** The facts of the receipts in `ids` and of every receipt that may still be recorded, in display order, in one statement. */
  loadReceiptFacts(input: { readonly ids: readonly string[]; readonly now: Date }): Promise<readonly JournalReceiptFacts[]>;
  /** Records one flat or Kelly trade without a predecessor. Throws an error with a typed `code` on a refusal. */
  record(command: JournalCommand): Promise<JournalMutationResult>;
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

function activeRecord(reader: SlotReader, slot: Slot) {
  return reader.paperTrade.findFirst({
    where: { ...slot, action: "RECORD", supersededBy: { is: null } },
    select: { id: true, valueReceiptId: true, kellyFraction: true, stakeUnits: true },
  });
}

/**
 * The answer the stored rows already give to a command, or null when the slot is free: the same receipt and Kelly fraction
 * in the slot is a replay of the stored trade, anything else is a conflict (D-07).
 */
async function storedAnswer(reader: SlotReader, command: JournalCommand, slot: Slot): Promise<JournalMutationResult | null> {
  const existing = await activeRecord(reader, slot);
  if (existing === null) return null;
  if (existing.valueReceiptId !== command.valueReceiptId || existing.kellyFraction !== command.kellyFraction) throw refusal("SLOT_OCCUPIED");
  return { created: false, tradeId: existing.id, action: "RECORD", stakeMode: command.stakeMode, stakeUnits: existing.stakeUnits };
}

/** Deterministic identity of a trade. The stake is not part of it; the slot revision keeps a re-recorded slot distinct. */
function tradeIdOf(command: JournalCommand, slotRevision: number): string {
  const identity = [JOURNAL_POLICY_V1.version, command.action, command.valueReceiptId, command.stakeMode, command.kellyFraction ?? null, command.supersedesPaperTradeId ?? null, slotRevision];
  return `paper_${createHash("sha256").update(JSON.stringify(identity), "utf8").digest("hex")}`;
}

type Reader = Pick<PrismaClient, "$queryRaw">;

type TradeRow = Omit<JournalTradeFact, "settlement" | "decimalOdds" | "modelProbability"> & {
  readonly decimalOdds: string | null;
  readonly modelProbability: string | null;
  readonly settlementResult: string | null;
  readonly settlementProfitUnits: string | null;
  readonly settlementPolicyVersion: string | null;
};

/** A stored row that cannot be shown fails the whole read: no trade disappears from the journal silently. */
function toTradeFact({ settlementResult, settlementProfitUnits, settlementPolicyVersion, decimalOdds, modelProbability, ...row }: TradeRow): JournalTradeFact {
  if (decimalOdds === null || modelProbability === null) throw Object.assign(new Error("JOURNAL_ROW_INCOMPLETE"), { code: "JOURNAL_ROW_INCOMPLETE" });
  const settlement = settlementResult === null || settlementProfitUnits === null || settlementPolicyVersion === null
    ? null
    : { result: settlementResult, profitUnits: settlementProfitUnits, policyVersion: settlementPolicyVersion };
  return { ...row, decimalOdds, modelProbability, settlement };
}

/**
 * Every journal row in one statement. The outcome comes from the head settlement receipt only (highest revision for the
 * fixture and forecast of the value receipt) and from the value settlement of exactly that receipt: after a correction to a
 * non-scored result the older value settlement stays stored but is not reached. The columns of a value settlement are
 * listed one by one (D-18). timestamptz is read AT TIME ZONE 'UTC'; kickoffUtc already holds the UTC wall clock.
 */
async function queryTrades(reader: Reader): Promise<readonly JournalTradeFact[]> {
  const rows = await reader.$queryRaw<TradeRow[]>`
SELECT t.id AS "tradeId", t."valueReceiptId" AS "receiptId", t.action, t."stakeMode", t."kellyFraction", t."supersedesPaperTradeId",
       t."correctionReason", t."stakeUnits", t."kellyOptimalFraction", t."bankrollBasisUnits", t."policyVersion", t."kellyVersion",
       (t."recordedAt" AT TIME ZONE 'UTC') AS "recordedAt", t."fixtureId", hteam.name AS "homeTeam", ateam.name AS "awayTeam",
       lg.name AS competition, fx."kickoffUtc" AS "kickoffAt", fx.status AS "fixtureStatus",
       (EXISTS (SELECT 1 FROM "ResultVersion" rv WHERE rv."fixtureId" = t."fixtureId")
         OR EXISTS (SELECT 1 FROM "SettlementReceipt" anyreceipt WHERE anyreceipt."fixtureId" = t."fixtureId")) AS "fixtureSettled",
       t.market, t.selection, sel."decimalOdds", vr."modelProbability", head.scoreability,
       settled.result AS "settlementResult", settled."profitUnits" AS "settlementProfitUnits",
       settled."policyVersion" AS "settlementPolicyVersion"
FROM "PaperTrade" t
JOIN "ValueReceipt" vr ON vr.id = t."valueReceiptId"
JOIN "Fixture" fx ON fx.id = t."fixtureId"
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
LEFT JOIN "ManualOddsSelection" sel ON sel."oddsSnapshotId" = vr."oddsSnapshotId" AND sel.selection = vr.selection
LEFT JOIN LATERAL (
  SELECT sr.id, sr.scoreability FROM "SettlementReceipt" sr
  WHERE sr."fixtureId" = vr."fixtureId" AND sr."forecastSnapshotId" = vr."forecastSnapshotId"
  ORDER BY sr.revision DESC LIMIT 1
) head ON true
LEFT JOIN LATERAL (
  SELECT vs.result, vs."profitUnits", vs."policyVersion" FROM "ValueSettlement" vs
  WHERE vs."settlementReceiptId" = head.id AND vs."valueReceiptId" = vr.id
  ORDER BY vs."policyVersion" DESC LIMIT 1
) settled ON true
ORDER BY t."recordedAt" DESC, t.id DESC`;
  return rows.map(toTradeFact);
}

/**
 * The admission facts of the receipts in `ids` and, when `candidatesAfter` is given, of every VALUE_CANDIDATE receipt of a
 * scheduled fixture that starts later. "Superseded" is the scanner's definition (the latest receipt per fixture, market
 * and selection over every outcome of ISSUED PRODUCTION forecasts) plus the supersession pointer. The admission rule
 * itself lives in the domain. Rows come in display order: kickoff, fixture, market family, market, selection.
 */
async function queryReceiptFacts(reader: Reader, ids: readonly string[], candidatesAfter: Date | null): Promise<readonly JournalReceiptFacts[]> {
  const wantedIds = [...ids];
  const includeCandidates = candidatesAfter !== null;
  const after = candidatesAfter ?? new Date(0);
  const marketOrder = [...SCANNER_MARKET_ORDER] as string[];
  const selectionOrder = [...SCANNER_SELECTION_ORDER] as string[];
  return reader.$queryRaw<JournalReceiptFacts[]>`
WITH wanted AS (
  SELECT vr.id, vr."fixtureId"
  FROM "ValueReceipt" vr
  JOIN "Fixture" fx ON fx.id = vr."fixtureId"
  WHERE vr.id = ANY(${wantedIds}::text[])
     OR (${includeCandidates}::boolean AND vr.outcome = 'VALUE_CANDIDATE' AND fx.status = 'SCHEDULED' AND fx."kickoffUtc" > ${after})
),
latest AS (
  SELECT DISTINCT ON (vr."fixtureId", vr.market, vr.selection) vr.id, vr."fixtureId", vr.market, vr.selection
  FROM "ValueReceipt" vr
  JOIN "ForecastSnapshot" fs ON fs.id = vr."forecastSnapshotId"
  WHERE fs.state = 'ISSUED' AND fs.origin = 'PRODUCTION' AND vr."fixtureId" IN (SELECT "fixtureId" FROM wanted)
  ORDER BY vr."fixtureId", vr.market, vr.selection, vr."createdAt" DESC, vr.id DESC
)
SELECT vr.id AS "receiptId", vr."fixtureId", hteam.name AS "homeTeam", ateam.name AS "awayTeam", lg.name AS competition,
       vr.outcome, fs.state::text AS "forecastState", fs.origin::text AS "forecastOrigin", fs.kind::text AS "forecastKind",
       (latest.id IS DISTINCT FROM vr.id
         OR EXISTS (SELECT 1 FROM "ValueReceipt" sup WHERE sup."supersedesValueReceiptId" = vr.id)) AS superseded,
       fx.status AS "fixtureStatus", fx."kickoffUtc" AS "kickoffAt", (fs.cutoff AT TIME ZONE 'UTC') AS "forecastCutoff",
       (o."submittedAt" AT TIME ZONE 'UTC') AS "oddsSubmittedAt",
       (EXISTS (SELECT 1 FROM "ResultVersion" rv WHERE rv."fixtureId" = vr."fixtureId")
         OR EXISTS (SELECT 1 FROM "SettlementReceipt" anyreceipt WHERE anyreceipt."fixtureId" = vr."fixtureId")) AS "fixtureSettled",
       vr.market, vr.selection, sel."decimalOdds", vr."modelProbability",
       vr.receipt #> '{receipt,extended,breakdown}' AS "ahBreakdown"
FROM wanted
JOIN "ValueReceipt" vr ON vr.id = wanted.id
JOIN "ForecastSnapshot" fs ON fs.id = vr."forecastSnapshotId"
JOIN "ManualOddsSnapshot" o ON o.id = vr."oddsSnapshotId"
JOIN "Fixture" fx ON fx.id = vr."fixtureId"
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
LEFT JOIN latest ON latest."fixtureId" = vr."fixtureId" AND latest.market = vr.market AND latest.selection = vr.selection
LEFT JOIN "ManualOddsSelection" sel ON sel."oddsSnapshotId" = vr."oddsSnapshotId" AND sel.selection = vr.selection
ORDER BY fx."kickoffUtc", vr."fixtureId", array_position(${marketOrder}::text[], split_part(vr.market, ':', 1)), vr.market,
         array_position(${selectionOrder}::text[], vr.selection), vr.selection, vr.id`;
}

async function receiptFactsOf(reader: Reader, receiptId: string): Promise<JournalReceiptFacts | null> {
  const [facts] = await queryReceiptFacts(reader, [receiptId], null);
  return facts ?? null;
}

/** What the table trigger refuses by time, judged by the database clock: the kickoff has passed or an outcome exists. */
async function timingRefusal(reader: Reader, receiptId: string): Promise<"FIXTURE_STARTED" | "FIXTURE_SETTLED" | null> {
  const [clockRow] = await reader.$queryRaw<Array<{ now: Date }>>`SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS now`;
  const facts = await receiptFactsOf(reader, receiptId);
  if (!clockRow || facts === null) return null;
  if (clockRow.now.getTime() >= facts.kickoffAt.getTime()) return "FIXTURE_STARTED";
  return facts.fixtureSettled ? "FIXTURE_SETTLED" : null;
}

export function createPrismaJournalRepository(options: { database: PrismaClient; clock?: () => Date }): JournalRepository {
  const { database } = options;
  const clock = options.clock ?? (() => new Date());

  return {
    now: clock,

    loadTrades: () => queryTrades(database),

    loadReceiptFacts: ({ ids, now }) => queryReceiptFacts(database, ids, now),

    async record(command) {
      // Remembered outside the transaction: a failed insert aborts it, and the facts are then read again.
      let attempted: Slot | null = null;
      try {
        // Default isolation (READ COMMITTED): every statement after the lock sees the rows committed by the previous holder.
        return await database.$transaction(async (transaction) => {
          const located = await receiptFactsOf(transaction, command.valueReceiptId);
          if (located === null) throw refusal("RECEIPT_NOT_FOUND");
          const slot: Slot = { fixtureId: located.fixtureId, market: located.market, selection: located.selection, stakeMode: command.stakeMode };
          // The same key as the table trigger: one lock per (fixture, market, selection) for both stake modes.
          await transaction.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `${slot.fixtureId}:${slot.market}:${slot.selection}:paper-trade`);

          // Idempotency comes before any rule or stake: a repeated request answers with the stored trade.
          const stored = await storedAnswer(transaction, command, slot);
          if (stored !== null) return stored;

          // The facts are read again under the lock and judged by the server clock (D-05).
          const facts = await receiptFactsOf(transaction, command.valueReceiptId);
          const admission = evaluateJournalAdmission(facts, clock());
          if (facts === null || !admission.ok) throw refusal(admission.ok ? "RECEIPT_NOT_FOUND" : admission.code);

          // D-11: the basis is the realized bankroll of the Kelly series at this moment; a flat stake ignores it.
          const bankrollUnits = command.stakeMode === "KELLY" ? realizedBankrollUnits(await queryTrades(transaction), "KELLY") : "0";
          const decision = decideJournalStake({ stakeMode: command.stakeMode, kellyFraction: command.kellyFraction, pricing: admission.pricing, bankrollUnits });
          if (!decision.ok) throw refusal(decision.code);

          const latest = await transaction.paperTrade.aggregate({ where: { ...slot }, _max: { slotRevision: true } });
          const slotRevision = (latest._max.slotRevision ?? 0) + 1;
          const id = tradeIdOf(command, slotRevision);
          // Everything a later read must never recompute (D-09, D-11, D-12).
          const stake = {
            stakeUnits: decision.stakeUnits,
            kellyVersion: command.stakeMode === "KELLY" ? JOURNAL_KELLY_VERSION : null,
            kellyFraction: command.kellyFraction,
            kellyOptimalFraction: decision.kellyOptimalFraction,
            bankrollBasisUnits: decision.bankrollBasisUnits,
          };
          attempted = slot;
          await transaction.paperTrade.create({
            data: {
              id, ...slot, valueReceiptId: command.valueReceiptId, action: command.action, slotRevision, policyVersion: JOURNAL_POLICY_V1.version, ...stake,
              receipt: {
                policyVersion: JOURNAL_POLICY_V1.version, action: command.action, valueReceiptId: command.valueReceiptId, ...slot, ...stake,
                decimalOdds: admission.pricing.decimalOdds, modelProbability: facts.modelProbability,
                ...(admission.pricing.kind === "ASIAN_HANDICAP" ? { ahBreakdown: { ...admission.pricing.breakdown } } : {}),
                supersedesPaperTradeId: null, correctionReason: null,
              },
            },
          });
          return { created: true, tradeId: id, action: command.action, stakeMode: command.stakeMode, stakeUnits: decision.stakeUnits };
        }, { maxWait: TRANSACTION_MAX_WAIT_MS, timeout: TRANSACTION_TIMEOUT_MS });
      } catch (error) {
        // The error text is never parsed. The facts are asked again: the slot first, then what the trigger refuses.
        const slot = attempted as Slot | null;
        if (slot === null) throw error;
        const stored = await storedAnswer(database, command, slot);
        if (stored !== null) return stored;
        const late = await timingRefusal(database, command.valueReceiptId);
        if (late !== null) throw refusal(late);
        throw error;
      }
    },
  };
}
