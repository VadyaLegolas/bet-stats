import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { StsOddsModule } from "../../apps/api/src/modules/sts-odds/sts-odds.module.js";
import { StsOddsService } from "../../apps/api/src/modules/sts-odds/sts-odds.service.js";

/** STS odds on a disposable PostgreSQL container with the real migrations; PropLine is always a stub. */
const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const container = `bet-stats-sts-odds-pg-${process.pid}`;
const CREDENTIAL = "test-only-operator-credential";
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const now = new Date("2026-12-23T10:30:00.000Z");
const kickoff = "2026-12-26T12:30:00.000Z";

const event = (home: string, away: string) => ({
  home_team: home, away_team: away, commence_time: kickoff, live: false,
  bookmakers: [{ key: "sts", markets: [{ key: "h2h", last_update: "2026-12-23T10:27:00Z", outcomes: [{ name: home, price: 125 }, { name: away, price: 220 }, { name: "Draw", price: 225 }] }] }],
});

describe("STS odds API on PostgreSQL", () => {
  let db: PrismaClient;
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  let origin: string;
  const ids: Record<string, string> = {};

  const service = (fetchImpl: unknown, clock = () => now) => new StsOddsService({ client: db, apiKey: "test-key", fetchImpl: fetchImpl as typeof fetch, now: clock });
  const reservations = () => db.providerRequestReservation.count({ where: { provider: "prop-line" } });

  beforeAll(async () => {
    docker("run", "-d", "--name", container, "-e", "POSTGRES_PASSWORD=bets_test", "-p", "127.0.0.1::5432", "postgres:18.6-alpine");
    const port = docker("port", container, "5432/tcp").split(":").at(-1)!;
    const url = `postgresql://postgres:bets_test@127.0.0.1:${port}/postgres`;
    for (let attempt = 0; ; attempt += 1) {
      try {
        docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
        break;
      } catch (error) {
        if (attempt > 120) throw error;
        await new Promise((done) => setTimeout(done, 250));
      }
    }
    execFileSync(process.execPath, [resolve(databaseRoot, "node_modules/prisma/build/index.js"), "migrate", "deploy"], { cwd: databaseRoot, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
    vi.stubEnv("DATABASE_URL", url);
    vi.stubEnv("OPERATOR_CREDENTIAL", CREDENTIAL);
    vi.stubEnv("PROPLINE_API_KEY", "");
    vi.stubEnv("ELIGIBILITY_ALLOWED_REGIONS", "PL");
    db = createPrismaClient(url);
    for (const [code, matches] of [["PL", [["Aston Villa FC", "Leeds United FC"], ["Hull City AFC", "Liverpool FC"]]], ["FL1", [["Paris Saint-Germain FC", "Angers SCO"]]]] as const) {
      const league = await db.league.create({ data: { name: code, countryCode: "XX", externalRefs: { create: { provider: "football-data.org", externalId: code } } } });
      const season = await db.season.create({ data: { leagueId: league.id, label: "2026-27", startsOn: new Date("2026-08-01"), endsOn: new Date("2027-06-01") } });
      for (const [home, away] of matches) {
        const [homeTeam, awayTeam] = [await db.team.create({ data: { name: home, normalizedName: home.toLowerCase(), countryCode: "XX" } }), await db.team.create({ data: { name: away, normalizedName: away.toLowerCase(), countryCode: "XX" } })];
        const base = { leagueId: league.id, seasonId: season.id, homeTeamId: homeTeam.id, awayTeamId: awayTeam.id };
        ids[home] = (await db.fixture.create({ data: { ...base, status: "SCHEDULED", kickoffUtc: new Date(kickoff) } })).id;
        await db.fixture.create({ data: { ...base, status: "SCHEDULED", kickoffUtc: new Date("2027-01-15T12:00:00Z") } });
      }
    }
    app = await NestFactory.create(StsOddsModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    origin = await app.getUrl();
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    vi.unstubAllEnvs();
    docker("rm", "-f", "-v", container);
  });

  it("returns prices for the matched fixtures of the next seven days, one budgeted request per league", async () => {
    const before = await reservations();
    const fetchImpl = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("soccer_epl") ? [event("Aston Villa", "Leeds")] : [event("PSG", "Angers SCO")])));
    const odds = service(fetchImpl);
    const { items } = await odds.load();
    expect(items).toHaveLength(3);
    expect(items).toEqual(expect.arrayContaining([
      { fixtureId: ids["Aston Villa FC"], status: "FOUND", odds: { HOME: "2.25", DRAW: "3.25", AWAY: "3.20" } },
      { fixtureId: ids["Hull City AFC"], status: "NOT_FOUND", odds: {} },
      { fixtureId: ids["Paris Saint-Germain FC"], status: "FOUND", odds: { HOME: "2.25", DRAW: "3.25", AWAY: "3.20" } },
    ]));
    await odds.load();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(await reservations()).toBe(before + 2);
  });

  it("keeps the other leagues when one fails and names the reason when all fail", async () => {
    const partial = await service(async (url: string) => (url.includes("soccer_epl") ? new Response("[]", { status: 500 }) : new Response(JSON.stringify([event("PSG", "Angers SCO")])))).load();
    expect(partial.items.map((item) => item.status).sort()).toEqual(["FAILED", "FAILED", "FOUND"]);
    await expect(service(async () => new Response("{}", { status: 401 })).load()).rejects.toMatchObject({ response: { code: "KEY_REJECTED" } });
  });

  it("stops at the daily allowance without calling the provider", async () => {
    const day = new Date("2026-12-24T10:00:00.000Z");
    await db.providerRequestReservation.createMany({ data: Array.from({ length: 500 }, (_, index) => ({ provider: "prop-line", requestDate: new Date("2026-12-24"), endpoint: "ODDS", jobKey: `used-${index}` })) });
    const fetchImpl = vi.fn();
    await expect(service(fetchImpl, () => day).load()).rejects.toMatchObject({ response: { code: "BUDGET_EXHAUSTED" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("is hidden without the operator credential, needs eligibility and reports a missing key", async () => {
    const post = (headers: Record<string, string>) => fetch(`${origin}/internal/sts-odds`, { method: "POST", headers });
    const eligible = { "x-eligibility-region": "PL", "x-age-acknowledged": "true", "x-eligibility-checked-at": new Date().toISOString() };
    expect((await post(eligible)).status).toBe(404);
    expect((await post({ "x-operator-credential": CREDENTIAL })).status).toBe(403);
    const response = await post({ "x-operator-credential": CREDENTIAL, ...eligible });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "NOT_CONFIGURED" });
  });
});
