import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import {
  BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException, UnprocessableEntityException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { createPrismaClient, isExperimentalModelSwitchedOff, readSettingsEnv, type PrismaClient } from "@bet-stats/database";
import {
  buildReviewMessages, checkPrediction, completeReviewAnswer, displayTimeZone, experimentalProbability, parseReviewRequest, readReviewWhy, scoreReviews, selectReviewCandidates,
  type ReviewAnswer, type ReviewCandidate, type ReviewCheckResponse, type ReviewExperimental, type ReviewFixture, type ReviewListResponse, type ReviewReceipt, type ReviewScore,
} from "@bet-stats/domain";

import { resolveExperimentalForecast } from "../experimental-forecast/experimental-forecast.service.js";
import { OpenRouterError, completeChat, fetchFreeModels, type FreeModel } from "./openrouter.js";
import { reviewBatches } from "./review-batches.js";

const EXPERIMENT_FILE = resolve(import.meta.dirname, "../../../../..", ".cache/strength-forecasts/latest.json");
const DAY_MS = 86_400_000;
const MODELS_TTL_MS = 10 * 60_000;
/** A request still PENDING after this long lost its process: the model call itself is capped well below. */
const PENDING_LIMIT_MS = 12 * 60_000;
const HISTORY_LIMIT = 20;
const REVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AiReviewOptions {
  client?: PrismaClient;
  fetchImpl?: typeof fetch;
  apiKey?: string;
  experimentFile?: string;
  now?: () => Date;
}


@Injectable()
export class AiReviewService implements OnModuleDestroy {
  private client: PrismaClient | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKey: string | undefined;
  private readonly experimentFile: string;
  private readonly now: () => Date;
  private models: { readonly at: number; readonly list: readonly FreeModel[] } | undefined;
  private starting = false;

  constructor(@Optional() @Inject("AI_REVIEW_OPTIONS") options: AiReviewOptions = {}) {
    this.client = options.client;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.apiKey = options.apiKey ?? (process.env.OPENROUTER_API_KEY?.trim() || undefined);
    this.experimentFile = options.experimentFile ?? EXPERIMENT_FILE;
    this.now = options.now ?? (() => new Date());
  }

  private get prisma(): PrismaClient {
    return (this.client ??= createPrismaClient());
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.$disconnect();
  }

  async freeModels(): Promise<{ readonly models: readonly FreeModel[] }> {
    try {
      return { models: await this.modelList() };
    } catch {
      throw new ServiceUnavailableException({ code: "MODELS_UNAVAILABLE" });
    }
  }

  private async modelList(): Promise<readonly FreeModel[]> {
    const now = this.now().getTime();
    if (!this.models || now - this.models.at > MODELS_TTL_MS) this.models = { at: now, list: await fetchFreeModels(this.fetchImpl) };
    return this.models.list;
  }

  async list(): Promise<ReviewListResponse> {
    try {
      const rows = await this.prisma.aiReview.findMany({ orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT });
      const now = this.now();
      const stored = rows.map((row) => ({ row, candidates: row.candidates as unknown as ReviewCandidate[] }));
      const experimental = await this.experimentalByFixture(stored.flatMap((entry) => entry.candidates.map((candidate) => candidate.fixtureId)));
      return {
        configured: this.apiKey !== undefined,
        reviews: stored.map(({ row, candidates }) => {
          const interrupted = row.status === "PENDING" && now.getTime() - row.createdAt.getTime() > PENDING_LIMIT_MS;
          return {
            id: row.id,
            from: row.periodFrom.toISOString().slice(0, 10),
            to: row.periodTo.toISOString().slice(0, 10),
            model: row.model,
            createdAt: row.createdAt.toISOString(),
            status: interrupted ? "FAILED" : row.status,
            errorCode: interrupted ? "INTERRUPTED" : row.errorCode,
            candidates: candidates.map((candidate) => ({
              ...candidate,
              // Reviews stored before these fields existed.
              marketProbability: candidate.marketProbability ?? null, expectedGoals: candidate.expectedGoals ?? null, factors: candidate.factors ?? null,
              experimentalProbability: experimentalProbability(experimental.get(candidate.fixtureId) ?? null, candidate.market, candidate.selection),
            })),
            answer: row.answer as unknown as ReviewAnswer | null,
          };
        }),
      };
    } catch (error) {
      throw this.unavailable(error);
    }
  }

  async start(query: unknown): Promise<ReviewListResponse> {
    const request = parseReviewRequest(query);
    if (!request) throw new BadRequestException({ code: "INVALID_REVIEW_REQUEST" });
    const apiKey = this.apiKey;
    if (!apiKey) throw new ServiceUnavailableException({ code: "NOT_CONFIGURED" });
    const { models } = await this.freeModels();
    const selectedModel = models.find((model) => model.id === request.model);
    if (!selectedModel) throw new UnprocessableEntityException({ code: "MODEL_NOT_FREE" });
    // One review at a time: the free allowance is small.
    if (this.starting) throw new ConflictException({ code: "BUSY" });
    this.starting = true;
    try {
      const running = await this.prisma.aiReview.count({ where: { status: "PENDING", createdAt: { gt: new Date(this.now().getTime() - PENDING_LIMIT_MS) } } });
      if (running > 0) throw new ConflictException({ code: "BUSY" });
      const candidates = selectReviewCandidates(await this.loadFixtures(request.from, request.to));
      if (candidates.length === 0) throw new UnprocessableEntityException({ code: "NO_CANDIDATES" });
      const row = await this.prisma.aiReview.create({
        data: {
          periodFrom: new Date(`${request.from}T00:00:00Z`), periodTo: new Date(`${request.to}T00:00:00Z`), model: request.model,
          candidates: candidates.map((candidate) => ({ ...candidate, experimentalProbability: null })) as never,
          createdAt: this.now(),
        },
      });
      // Free models answer slowly and the gateway waits 10 s: the answer is stored later and the page polls for it.
      void this.answer(row.id, apiKey, selectedModel, candidates);
    } catch (error) {
      throw error instanceof HttpException ? error : this.unavailable(error);
    } finally {
      this.starting = false;
    }
    return this.list();
  }

  /** Stored results only: a check never calls a provider and never calls the model. */
  async check(id: string): Promise<ReviewCheckResponse> {
    const row = await this.stored(id);
    const candidates = row.candidates as unknown as ReviewCandidate[];
    try {
      const latest = await this.latestResults(candidates);
      return {
        checks: Object.fromEntries(candidates.map((candidate) => [
          candidate.key, checkPrediction(candidate.market, candidate.selection, latest.get(candidate.fixtureId) ?? null),
        ])),
      };
    } catch (error) {
      throw this.unavailable(error);
    }
  }

  /** All stored reviews against stored results; a prediction repeated in several reviews counts once. */
  async score(): Promise<ReviewScore> {
    try {
      const rows = await this.prisma.aiReview.findMany({ where: { status: "DONE" }, orderBy: { createdAt: "asc" }, select: { candidates: true } });
      const reviews = rows.map((row) => row.candidates as unknown as ReviewCandidate[]);
      return scoreReviews(reviews, await this.latestResults(reviews.flat()));
    } catch (error) {
      throw this.unavailable(error);
    }
  }

  private async latestResults(candidates: readonly ReviewCandidate[]) {
    const results = await this.prisma.resultVersion.findMany({
      where: { fixtureId: { in: [...new Set(candidates.map((candidate) => candidate.fixtureId))] } },
      orderBy: [{ fixtureId: "asc" }, { revision: "desc" }],
      distinct: ["fixtureId"],
      select: { fixtureId: true, status: true, homeGoals: true, awayGoals: true },
    });
    return new Map(results.map((result) => [result.fixtureId, result]));
  }

  async remove(id: string): Promise<ReviewListResponse> {
    await this.stored(id);
    try {
      await this.prisma.aiReview.deleteMany({ where: { id } });
    } catch (error) {
      throw this.unavailable(error);
    }
    return this.list();
  }

  /** Removes one prediction from a finished review; a review left without predictions is removed too. */
  async removePick(id: string, key: string): Promise<ReviewListResponse> {
    const row = await this.stored(id);
    if (row.status === "PENDING" && this.now().getTime() - row.createdAt.getTime() <= PENDING_LIMIT_MS) throw new ConflictException({ code: "BUSY" });
    const candidates = row.candidates as unknown as ReviewCandidate[];
    const kept = candidates.filter((candidate) => candidate.key !== key);
    if (kept.length === candidates.length) throw new NotFoundException({ code: "NOT_FOUND" });
    if (kept.length === 0) return this.remove(id);
    const answer = row.answer as unknown as ReviewAnswer | null;
    try {
      await this.prisma.aiReview.update({
        where: { id },
        data: {
          candidates: kept as never,
          ...(answer ? { answer: { ...answer, picks: answer.picks.filter((pick) => pick.key !== key) } as never } : {}),
        },
      });
    } catch (error) {
      throw this.unavailable(error);
    }
    return this.list();
  }

  private async stored(id: string) {
    const missing = new NotFoundException({ code: "NOT_FOUND" });
    if (!REVIEW_ID.test(id)) throw missing;
    const row = await this.prisma.aiReview.findUnique({ where: { id } }).catch((error: unknown) => { throw this.unavailable(error); });
    if (!row) throw missing;
    return row;
  }

  /** Только сохранённые варианты определяют лиги и даты загрузки. */
  async resultCandidates(id: string): Promise<readonly ReviewCandidate[]> {
    const row = await this.stored(id);
    if (row.status !== "DONE") throw new ConflictException({ code: "REVIEW_NOT_READY" });
    return row.candidates as unknown as ReviewCandidate[];
  }

  private async answer(id: string, apiKey: string, model: FreeModel, candidates: readonly ReviewCandidate[]): Promise<void> {
    try {
      const parsed = await reviewBatches(candidates, (batch) => completeChat({ fetchImpl: this.fetchImpl, apiKey, model: model.id,
        ...(model.maxCompletionTokens === undefined ? {} : { maxCompletionTokens: model.maxCompletionTokens }), messages: buildReviewMessages(batch) }));
      await this.prisma.aiReview.update({
        where: { id },
        data: parsed ? { status: "DONE", answer: completeReviewAnswer(parsed, candidates) as never } : { status: "FAILED", errorCode: "BAD_ANSWER" },
      });
    } catch (error) {
      const errorCode = error instanceof OpenRouterError ? error.code : "MODEL_FAILED";
      this.log(errorCode, error);
      await this.prisma.aiReview.update({ where: { id }, data: { status: "FAILED", errorCode } }).catch((failure: unknown) => this.log("REVIEW_NOT_SAVED", failure));
    }
  }

  private async experimentalByFixture(ids: readonly string[]): Promise<ReadonlyMap<string, ReviewExperimental>> {
    const result = new Map<string, ReviewExperimental>();
    if (await isExperimentalModelSwitchedOff(this.prisma)) return result;
    const fileText = await readFile(this.experimentFile, "utf8").catch(() => null);
    if (fileText === null || ids.length === 0) return result;
    const fixtures = await this.prisma.fixture.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, kickoffUtc: true, status: true } });
    const now = this.now();
    for (const fixture of fixtures) {
      const view = resolveExperimentalForecast({ fixture, fileText, now });
      if (view.state === "AVAILABLE") result.set(fixture.id, view);
    }
    return result;
  }

  /** Matches of the period that have not started, with the latest issued forecast and the latest receipt per outcome. */
  private async loadFixtures(from: string, to: string): Promise<readonly ReviewFixture[]> {
    const now = this.now();
    const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: displayTimeZone(await readSettingsEnv(this.prisma, process.env)), year: "numeric", month: "2-digit", day: "2-digit" });
    // The period is in days of the site time zone; the query is widened by a day and filtered by the local date below.
    const fixtures = (await this.prisma.fixture.findMany({
      where: {
        status: "SCHEDULED",
        kickoffUtc: { gt: now, gte: new Date(Date.parse(`${from}T00:00:00Z`) - DAY_MS), lt: new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS) },
      },
      include: { homeTeam: true, awayTeam: true, league: true },
      orderBy: { kickoffUtc: "asc" },
    })).filter((fixture) => {
      const day = localDay.format(fixture.kickoffUtc);
      return day >= from && day <= to;
    });
    const ids = fixtures.map((fixture) => fixture.id);
    const issued = { state: "ISSUED", origin: "PRODUCTION" } as const;
    const [forecasts, receipts, experimental, books] = await Promise.all([
      this.prisma.forecastSnapshot.findMany({
        where: { fixtureId: { in: ids }, ...issued }, orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
        distinct: ["fixtureId"], select: { fixtureId: true, probabilities: true, receipt: true },
      }),
      this.prisma.valueReceipt.findMany({
        where: { fixtureId: { in: ids }, supersededBy: { is: null }, forecastSnapshot: issued },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: { oddsSnapshot: { include: { selections: true } } },
      }),
      this.experimentalByFixture(ids),
      this.prisma.manualOddsSnapshot.findMany({
        where: { fixtureId: { in: ids } }, orderBy: [{ submittedAt: "desc" }, { id: "desc" }], distinct: ["fixtureId", "market"],
        select: { fixtureId: true, market: true, receipt: true },
      }),
    ]);
    const why = new Map(forecasts.map((forecast) => [forecast.fixtureId, readReviewWhy(forecast.receipt)]));
    const market = new Map<string, Record<string, Record<string, number>>>();
    for (const book of books) {
      const selections = (book.receipt as { selections?: readonly { selection: string; noVigProbability?: string }[] } | null)?.selections ?? [];
      const fair = Object.fromEntries(selections.map((entry) => [entry.selection, Number(entry.noVigProbability)] as const).filter(([, value]) => value > 0 && value < 1));
      market.set(book.fixtureId, { ...market.get(book.fixtureId), [book.market]: fair });
    }
    const probabilities = new Map(forecasts.map((forecast) => [forecast.fixtureId, forecast.probabilities as unknown as ReviewFixture["probabilities"]]));
    const latest = new Map<string, { fixtureId: string; receipt: ReviewReceipt }>();
    for (const row of receipts) {
      const key = JSON.stringify([row.fixtureId, row.market, row.selection]);
      if (latest.has(key)) continue;
      const decimalOdds = Number(row.oddsSnapshot.selections.find((entry) => entry.selection === row.selection)?.decimalOdds);
      const modelProbability = Number(row.modelProbability);
      const edge = Number(row.edge);
      // Only a complete candidate may be offered; any other receipt still marks the match as checked against odds.
      const complete = row.modelProbability !== null && row.edge !== null && [decimalOdds, modelProbability, edge].every(Number.isFinite);
      latest.set(key, {
        fixtureId: row.fixtureId,
        receipt: {
          market: row.market, selection: row.selection, outcome: complete ? row.outcome : "INCOMPLETE",
          modelProbability: complete ? modelProbability : 0, decimalOdds: complete ? decimalOdds : 0, edge: complete ? edge : 0,
          expectedValue: row.expectedValue === null ? null : Number(row.expectedValue),
          marketProbability: row.noVigProbability === null ? null : Number(row.noVigProbability),
        },
      });
    }
    return fixtures.flatMap((fixture) => {
      const forecast = probabilities.get(fixture.id);
      if (!forecast) return [];
      return [{
        fixtureId: fixture.id, kickoffAt: fixture.kickoffUtc.toISOString(), competition: fixture.league.name,
        home: fixture.homeTeam.name, away: fixture.awayTeam.name, probabilities: forecast,
        receipts: [...latest.values()].filter((entry) => entry.fixtureId === fixture.id).map((entry) => entry.receipt),
        experimental: experimental.get(fixture.id) ?? null, why: why.get(fixture.id) ?? null, market: market.get(fixture.id) ?? {},
      }];
    });
  }

  private log(code: string, error: unknown): void {
    new Logger("AiReviewService").warn(JSON.stringify({ code, reason: error instanceof Error ? error.message : String(error) }));
  }

  private unavailable(error: unknown): ServiceUnavailableException {
    this.log("AI_REVIEW_UNAVAILABLE", error);
    return new ServiceUnavailableException({ code: "AI_REVIEW_UNAVAILABLE" });
  }
}
