import { randomUUID } from "node:crypto";

import { HttpException, Inject, Injectable, Logger, Optional, ServiceUnavailableException, type OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { reservePriorityRequest } from "@bet-stats/domain";

import { PropLineError, SPORT_BY_COMPETITION, fetchStsOdds, findEvent, readEvents, type PropLineErrorCode } from "./prop-line.js";

const PROVIDER = "prop-line";
const FIXTURE_PROVIDER = "football-data.org";
/** The free plan allows 1,000 requests a day; one press spends one request per league. */
const DAILY_ALLOWANCE = 500;
const WINDOW_MS = 7 * 86_400_000;
/** Repeated presses inside a minute read the same answer. */
const CACHE_MS = 60_000;

export type StsFixtureOdds = Readonly<{ fixtureId: string; status: "FOUND" | "NOT_FOUND" | "FAILED"; odds: Readonly<Record<string, string>> }>;
type LeagueErrorCode = PropLineErrorCode | "BUDGET_EXHAUSTED";

export interface StsOddsOptions {
  client?: PrismaClient;
  fetchImpl?: typeof fetch;
  apiKey?: string;
  now?: () => Date;
}

/** Reads STS prices for the scanner form. Nothing is stored here: the operator reviews the prices and saves them. */
@Injectable()
export class StsOddsService implements OnModuleDestroy {
  private client: PrismaClient | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKey: string | undefined;
  private readonly now: () => Date;
  private readonly answers = new Map<string, { readonly at: number; readonly payload: Promise<unknown> }>();

  constructor(@Optional() @Inject("STS_ODDS_OPTIONS") options: StsOddsOptions = {}) {
    this.client = options.client;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.apiKey = options.apiKey ?? (process.env.PROPLINE_API_KEY?.trim() || undefined);
    this.now = options.now ?? (() => new Date());
  }

  private get prisma(): PrismaClient {
    return (this.client ??= createPrismaClient());
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.$disconnect();
  }

  async load(): Promise<{ readonly items: readonly StsFixtureOdds[] }> {
    const apiKey = this.apiKey;
    if (!apiKey) throw new ServiceUnavailableException({ code: "NOT_CONFIGURED" });
    try {
      const now = this.now();
      const leagues = await this.fixturesByLeague(now);
      const errors: LeagueErrorCode[] = [];
      const loaded = await Promise.all([...leagues].map(async ([sport, fixtures]): Promise<readonly StsFixtureOdds[]> => {
        try {
          const events = readEvents(await this.answer(sport, apiKey, now), now);
          return fixtures.map((fixture) => {
            const odds = findEvent(fixture, events)?.odds ?? {};
            return { fixtureId: fixture.id, status: Object.keys(odds).length > 0 ? "FOUND" : "NOT_FOUND", odds };
          });
        } catch (error) {
          if (!(error instanceof PropLineError || error instanceof BudgetError)) throw error;
          errors.push(error.code);
          return fixtures.map((fixture) => ({ fixtureId: fixture.id, status: "FAILED", odds: {} }));
        }
      }));
      // One failed league leaves the others usable; when every league failed the reason is worth more than empty rows.
      if (errors.length > 0 && errors.length === leagues.size) throw new ServiceUnavailableException({ code: errors[0] });
      return { items: loaded.flat() };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      new Logger("StsOddsService").warn(JSON.stringify({ code: "STS_ODDS_UNAVAILABLE", reason: error instanceof Error ? error.message : String(error) }));
      throw new ServiceUnavailableException({ code: "STS_ODDS_UNAVAILABLE" });
    }
  }

  private async fixturesByLeague(now: Date) {
    const rows = await this.prisma.fixture.findMany({
      where: {
        status: "SCHEDULED", kickoffUtc: { gt: now, lte: new Date(now.getTime() + WINDOW_MS) },
        league: { externalRefs: { some: { provider: FIXTURE_PROVIDER, externalId: { in: Object.keys(SPORT_BY_COMPETITION) } } } },
      },
      select: {
        id: true, kickoffUtc: true, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } },
        league: { select: { externalRefs: { where: { provider: FIXTURE_PROVIDER }, select: { externalId: true } } } },
      },
    });
    const leagues = new Map<string, { id: string; home: string; away: string; kickoff: Date }[]>();
    for (const row of rows) {
      const sport = row.league.externalRefs.map((ref) => SPORT_BY_COMPETITION[ref.externalId]).find((key) => key !== undefined);
      if (sport === undefined) continue;
      leagues.set(sport, [...(leagues.get(sport) ?? []), { id: row.id, home: row.homeTeam.name, away: row.awayTeam.name, kickoff: row.kickoffUtc }]);
    }
    return leagues;
  }

  private answer(sport: string, apiKey: string, now: Date): Promise<unknown> {
    const cached = this.answers.get(sport);
    if (cached && now.getTime() - cached.at < CACHE_MS) return cached.payload;
    const payload = this.request(sport, apiKey, now);
    this.answers.set(sport, { at: now.getTime(), payload });
    payload.catch(() => { if (this.answers.get(sport)?.payload === payload) this.answers.delete(sport); });
    return payload;
  }

  private async request(sport: string, apiKey: string, now: Date): Promise<unknown> {
    const reservation = await reservePriorityRequest({
      database: this.prisma, provider: PROVIDER, resetDate: now.toISOString().slice(0, 10), resetTimezone: "UTC", endpointFamily: "ODDS",
      lane: "standard", configuredAllowance: DAILY_ALLOWANCE, jobKey: `sts-odds:${sport}:${randomUUID()}`,
    });
    if (!reservation.reserved) throw new BudgetError();
    return fetchStsOdds({ fetchImpl: this.fetchImpl, apiKey, sport });
  }
}

class BudgetError extends Error {
  readonly code = "BUDGET_EXHAUSTED";
}
