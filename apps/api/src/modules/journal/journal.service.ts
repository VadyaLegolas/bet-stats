import { BadRequestException, ConflictException, HttpException, Injectable,Logger, NotFoundException, Optional, ServiceUnavailableException, UnprocessableEntityException, type OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import {
  JOURNAL_ID_PATTERN, JOURNAL_KELLY_VERSION, JOURNAL_POLICY_V1, JOURNAL_REFUSAL_CODES, JOURNAL_SCHEDULE_VOID_RULE, JOURNAL_STAKE_MODES,
  buildJournalChains, buildJournalSeries, evaluateJournalAdmission, journalStateOf, parseJournalCommand, previewJournalStakes, realizedBankrollUnits,
  type ForecastKind, type JournalChain, type JournalMutationResult, type JournalPolicyInfo, type JournalReceiptFacts, type JournalReceiptOption,
  type JournalRefusalCode, type JournalResponse, type JournalStakeMode, type JournalTradeFact,
} from "@bet-stats/domain";

import { forecastsCsv, loadExportForecasts, tradesCsv } from "./journal-export.js";
import { createPrismaJournalRepository, type JournalRepository } from "./journal.repository.js";

function refusalCode(error: unknown): JournalRefusalCode | null {
  const code = (error as { code?: unknown } | null)?.code;
  return JOURNAL_REFUSAL_CODES.find((known) => known === code) ?? null;
}

/** A rule refusal as HTTP: an unknown identifier is 404, a taken slot or a replaced row 409, every other rule 422. */
function refused(code: JournalRefusalCode): HttpException {
  if (code === "RECEIPT_NOT_FOUND" || code === "TRADE_NOT_FOUND") return new NotFoundException({ code });
  if (code === "SLOT_OCCUPIED" || code === "TRADE_ALREADY_SUPERSEDED") return new ConflictException({ code });
  return new UnprocessableEntityException({ code });
}

/** Clients only ever see typed codes; the internal reason goes to the operator log. */
function unavailable(operation: "read" | "record" | "export", error: unknown): ServiceUnavailableException {
  new Logger("JournalService").warn(JSON.stringify({ code: "JOURNAL_UNAVAILABLE", operation, reason: error instanceof Error ? error.message : String(error) }));
  return new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
}

const POLICY: JournalPolicyInfo = Object.freeze({
  version: JOURNAL_POLICY_V1.version,
  kellyVersion: JOURNAL_KELLY_VERSION,
  startingBankrollUnits: JOURNAL_POLICY_V1.startingBankrollUnits,
  flatStakeUnits: JOURNAL_POLICY_V1.flatStakeUnits,
  sampleGate: JOURNAL_POLICY_V1.sampleGate,
  scheduleVoidVersion: JOURNAL_SCHEDULE_VOID_RULE.version,
  scheduleVoidWindowHours: JOURNAL_SCHEDULE_VOID_RULE.windowHours,
});

/** The only accepted query of a read is one optional `receipt` identifier; a repeated key arrives as an array. */
function requestedReceiptId(query: unknown): string | null {
  const invalid = () => new BadRequestException({ code: "INVALID_JOURNAL_COMMAND" });
  if (typeof query !== "object" || query === null || Array.isArray(query)) throw invalid();
  const input = query as Readonly<Record<string, unknown>>;
  const keys = Object.keys(input);
  if (keys.length === 0) return null;
  const receipt = input.receipt;
  if (keys.length !== 1 || typeof receipt !== "string" || !JOURNAL_ID_PATTERN.test(receipt)) throw invalid();
  return receipt;
}

const tripleOf = (row: { readonly fixtureId: string; readonly market: string; readonly selection: string }): string => JSON.stringify([row.fixtureId, row.market, row.selection]);

/** The unsuperseded records of each (fixture, market, selection): each one occupies the slot of its stake mode (D-07). */
function activeRecords(trades: readonly JournalTradeFact[]): ReadonlyMap<string, readonly JournalTradeFact[]> {
  const superseded = new Set(trades.map((trade) => trade.supersedesPaperTradeId));
  const active = new Map<string, JournalTradeFact[]>();
  for (const trade of trades) {
    if (trade.action !== "RECORD" || superseded.has(trade.tradeId)) continue;
    const key = tripleOf(trade);
    active.set(key, [...(active.get(key) ?? []), trade]);
  }
  return active;
}

/** The whole page payload, derived from the two reads and one instant (D-08, D-10, D-13..D-17, D-19, D-21). */
function assembleJournal(input: Readonly<{
  trades: readonly JournalTradeFact[];
  chains: readonly JournalChain[];
  receipts: readonly JournalReceiptFacts[];
  requested: string | null;
  now: Date;
}>): JournalResponse {
  const { trades, receipts, requested, now } = input;
  const bankrollUnits = realizedBankrollUnits(trades, "KELLY", now);
  const active = activeRecords(trades);
  const receiptById = new Map(receipts.map((facts) => [facts.receiptId, facts]));
  const admissionOf = (receiptId: string) => evaluateJournalAdmission(receiptById.get(receiptId) ?? null, now);
  const occupiedModes = (key: string, ownTradeId: string | null): readonly JournalStakeMode[] => {
    const modes = new Set((active.get(key) ?? []).filter((trade) => trade.tradeId !== ownTradeId).map((trade) => trade.stakeMode));
    return JOURNAL_STAKE_MODES.filter((mode) => modes.has(mode));
  };

  const availableReceipts = receipts.flatMap((facts): JournalReceiptOption[] => {
    const admission = evaluateJournalAdmission(facts, now);
    if (!admission.ok) return [];
    return [{
      receiptId: facts.receiptId, fixtureId: facts.fixtureId, kickoffAt: facts.kickoffAt.toISOString(), competition: facts.competition,
      homeTeam: facts.homeTeam, awayTeam: facts.awayTeam, market: facts.market, selection: facts.selection,
      // Admission has just proven both stored strings and a settleable forecast kind.
      decimalOdds: facts.decimalOdds!, modelProbability: facts.modelProbability!, forecastKind: facts.forecastKind as ForecastKind,
      previews: previewJournalStakes({ admission, bankrollUnits, occupiedModes: occupiedModes(tripleOf(facts), null), current: null }),
    }];
  });

  // A correctable row shows what a replacement would store now; its own slot does not count as occupied.
  const chains = input.chains.map((chain): JournalChain => ({
    ...chain,
    rows: chain.rows.map((row) => row.correctable
      ? {
        ...row,
        correctionPreviews: previewJournalStakes({
          admission: admissionOf(row.receiptId), bankrollUnits, occupiedModes: occupiedModes(tripleOf(chain), row.tradeId),
          current: { stakeMode: row.stakeMode, kellyFraction: row.kellyFraction },
        }),
      }
      : row),
  }));

  const series = JOURNAL_STAKE_MODES.map((stakeMode) => buildJournalSeries(trades, stakeMode, now));
  const requestedAdmission = requested === null ? null : admissionOf(requested);
  return {
    state: journalStateOf(trades, series),
    generatedAt: now.toISOString(),
    policy: POLICY,
    availableReceipts,
    requestedReceipt: requested === null || requestedAdmission === null ? null : { receiptId: requested, refusal: requestedAdmission.ok ? null : requestedAdmission.code },
    series,
    chains,
  };
}

@Injectable()
export class JournalService implements OnModuleDestroy {
  private readonly client: PrismaClient | null;
  private readonly repository: JournalRepository | null;

  constructor(@Optional() repository?: JournalRepository) {
    this.client = repository ? null : process.env.DATABASE_URL ? createPrismaClient(process.env.DATABASE_URL) : null;
    this.repository = repository ?? (this.client ? createPrismaJournalRepository({ database: this.client }) : null);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.$disconnect();
  }

  /** Two statements whatever the number of trades: the rows first, then the receipts they and the form need. */
  async read(query: unknown): Promise<JournalResponse> {
    const requested = requestedReceiptId(query);
    const repository = this.repository;
    if (!repository) throw new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
    try {
      const now = repository.now();
      const trades = await repository.loadTrades();
      const chains = buildJournalChains(trades, now);
      const corrected = chains.flatMap((chain) => chain.rows.filter((row) => row.correctable).map((row) => row.receiptId));
      const ids = [...new Set(requested === null ? corrected : [requested, ...corrected])];
      const receipts = await repository.loadReceiptFacts({ ids, now });
      return assembleJournal({ trades, chains, receipts, requested, now });
    } catch (error) {
      throw unavailable("read", error);
    }
  }

  /** CSV of the whole journal; a failed read refuses like the page does. */
  async exportTrades(): Promise<string> {
    const repository = this.repository;
    if (!repository) throw new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
    try {
      return tradesCsv(buildJournalChains(await repository.loadTrades(), repository.now()));
    } catch (error) {
      throw unavailable("export", error);
    }
  }

  /** CSV of every issued production forecast with its result. */
  async exportForecasts(): Promise<string> {
    if (!this.client) throw new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
    try {
      return forecastsCsv(await loadExportForecasts(this.client));
    } catch (error) {
      throw unavailable("export", error);
    }
  }

  async record(query: unknown): Promise<JournalMutationResult> {
    const command = parseJournalCommand(query);
    if (!command) throw new BadRequestException({ code: "INVALID_JOURNAL_COMMAND" });
    if (!this.repository) throw new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
    try {
      return await this.repository.record(command);
    } catch (error) {
      const code = refusalCode(error);
      throw code === null ? unavailable("record", error) : refused(code);
    }
  }
}
