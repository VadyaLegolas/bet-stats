import { describe, expect, it, vi } from "vitest";

import { handleTelegramUpdate, type TelegramReply, type UpcomingMatch } from "../../workers/data-sync/src/jobs/telegram-bot.js";
import { createSiteApi, type SiteApi } from "../../workers/data-sync/src/jobs/telegram-sections.js";

const match: UpcomingMatch = {
  fixtureId: "fx1", leagueId: "pl", competition: "Premier League", kickoffAt: new Date("2027-01-02T15:00:00.000Z"),
  homeId: "ars", homeTeam: "Arsenal FC", awayId: "che", awayTeam: "Chelsea FC",
  probabilities: { ONE_X_TWO: [{ selection: "HOME", probability: 0.5 }, { selection: "DRAW", probability: 0.3 }, { selection: "AWAY", probability: 0.2 }] },
  confidence: null,
};
const answers: Record<string, unknown> = {
  "/fixtures/fx1/odds": { items: [{ market: "ONE_X_TWO", sourceLabel: "bet365", submittedAt: "2027-01-01T10:00:00.000Z", selections: [{ selection: "HOME", decimalOdds: "2.5" }, { selection: "DRAW", decimalOdds: "3.4" }, { selection: "AWAY", decimalOdds: "3" }] }] },
  "/fixtures/fx1/experimental-forecast": { state: "AVAILABLE", generatedAt: "2027-01-01T00:00:00.000Z", codeCommit: "c", stale: false, leagueMissingResults: 0, oneXTwo: { home: 0.6, draw: 0.25, away: 0.15 }, over25: 0.4, bothTeamsScore: 0.5 },
  "/experimental-forecasts": { state: "AVAILABLE", generatedAt: "2027-01-01T00:00:00.000Z", stale: false, items: [{ fixtureId: "fx1", leagueMissingResults: 0, oneXTwo: { home: 0.6, draw: 0.25, away: 0.15 } }] },
  "/value/scanner": { items: [{ fixtureId: "fx1", homeTeam: "Arsenal FC", awayTeam: "Chelsea FC", competition: "Premier League", kickoffAt: "2027-01-02T15:00:00.000Z", market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.5", modelProbability: "0.5", expectedValue: "0.25", edge: "0.11", oddsSource: "bet365", freshness: "FRESH" }] },
  "/internal/bets": { bets: [{ id: "1", placedOn: "2026-12-30", selection: "Arsenal победа", odds: "2.000", stake: "50.00", currency: "PLN", status: "WON", payout: "100.00", closingOdds: "1.600" }] },
  "/internal/journal": { series: [{ stakeMode: "FLAT", counts: { settled: 2, pending: 1, voided: 0, cancelled: 0 }, startingBankrollUnits: "100", realizedBankrollUnits: "101.5", drawdown: null }], chains: [{ homeTeam: "Arsenal FC", awayTeam: "Chelsea FC", market: "ONE_X_TWO", selection: "HOME", rows: [{ status: "PENDING", stakeUnits: "1", decimalOdds: "2.5", resultUnits: null }] }] },
  "/evaluation/scorecard": { health: { state: "LIMITED" }, denominators: { fixtureCount: 10, forecastCount: 12, eventCount: 30, valueCount: 0 }, metrics: { meanBrierScore: 0.2134, meanLogLoss: 0.6012 }, financial: { count: 0, totalProfitUnits: "0", roi: null }, cohortIdentity: { market: "all", modelVersion: "v2" } },
};
const api: SiteApi = async (path) => answers[path.split("?")[0]!] ?? null;
const context = (chatId = "42", site: SiteApi = api) => ({ chatId, matches: async () => [match], timeZone: "UTC", now: () => new Date("2027-01-01T12:00:00.000Z"), api: site });
const press = (data: string, chat = 42) => ({ update_id: 1, callback_query: { id: "q", data, message: { chat: { id: chat } } } });
const open = async (data: string, over = context()) => (await handleTelegramUpdate(press(data, Number(over.chatId)), over)) as TelegramReply;
const labels = (reply: TelegramReply) => reply.keyboard?.flat().map((button) => button.text) ?? [];

describe("menu", () => {
  it("has the sections of the site", async () => {
    const reply = (await handleTelegramUpdate({ update_id: 1, message: { chat: { id: 42 }, text: "/start" } }, context()))!;
    expect(labels(reply)).toEqual(["📅 Матчи", "🔎 Сканер", "📊 Результаты", "📒 Журнал", "💰 Мои ставки", "🤖 ИИ-разбор", "🛠 Операции", "🧮 Методология", "❓ FAQ"]);
  });

  it("keeps the owner's records out of a group chat", async () => {
    const group = context("-100");
    const menu = (await handleTelegramUpdate({ update_id: 1, message: { chat: { id: -100 }, text: "/start" } }, group))!;
    expect(labels(menu)).not.toContain("💰 Мои ставки");
    expect((await open("m:bets", group)).text).toContain("только в личном чате");
    expect((await open("m:journal", group)).text).toContain("только в личном чате");
  });
});

describe("sections", () => {
  it("lists matches and opens one with its odds and candidates", async () => {
    expect(labels(await open("m:list"))).toContain("02.01 Arsenal FC — Chelsea FC");
    const page = (await open("g:fx1")).text;
    expect(page).toContain("П1 50.0%");
    expect(page).toContain("1X2 (bet365): 2.5 / 3.4 / 3");
    expect(page).toContain("хозяева, коэффициент 2.5");
  });

  it("puts the experimental model next to the main one, with its warning", async () => {
    for (const data of ["g:fx1", "t:ars"]) {
      const text = (await open(data)).text;
      expect(text).toContain("П1 50.0%");
      expect(text).toContain("П1 60% · ничья 25% · П2 15%");
      expect(text).toContain("Не прошла отложенную проверку");
    }
    const list = (await open("d:3")).text;
    expect(list).toContain("П1 50% · Х 30% · П2 20%");
    expect(list).toContain("🧪 П1 60% · Х 25% · П2 15%");
  });

  it("puts the bookmaker's estimate third, after both models", async () => {
    const base = context("42");
    const priced = { ...base, matches: async () => (await base.matches()).map((match) => ({ ...match, market: { oneXTwo: { home: 0.55, draw: 0.25, away: 0.2, sourceLabel: "bet365", enteredAt: "2027-01-01T10:00:00.000Z" }, over25: null, bothTeamsScore: null } })) };
    for (const data of ["g:fx1", "t:ars", "d:3"]) {
      const text = (await open(data, priced)).text;
      expect(text).toContain("П1 55%");
      expect(text.indexOf("📈 ")).toBeGreaterThan(text.indexOf("🧪 "));
    }
  });

  it("says when the experimental model has nothing", async () => {
    const offline = context("42", async () => null);
    expect((await open("g:fx1", offline)).text).toContain("модель сил: сейчас недоступна");
    expect((await open("d:3", offline)).text).not.toContain("🧪");
  });

  it("shows the scanner", async () => {
    expect((await open("m:scanner")).text).toContain("ожидаемая выгода +25.0%");
  });

  it("totals the bets the way the site does", async () => {
    const text = (await open("m:bets")).text;
    expect(text).toContain("Итог: 50.00 PLN");
    expect(text).toContain("Arsenal победа — 50.00 по 2.000, выиграна, выплата 100.00");
  });

  it("shows the journal series and records", async () => {
    const text = (await open("m:journal")).text;
    expect(text).toContain("Фиксированная ставка: банк 101.5 из 100");
    expect(text).toContain("Arsenal FC — Chelsea FC, 1X2: хозяева");
  });

  it("shows the results", async () => {
    expect((await open("m:results")).text).toContain("Brier 0.213");
  });

  it("answers the static sections without the API", async () => {
    const offline = context("42", async () => null);
    expect((await open("m:method", offline)).text).toContain("Уверенность");
    expect((await open("m:faq", offline)).text).toContain("Почему сканер пуст");
    expect((await open("m:scanner", offline)).text).toContain("недоступен");
    expect((await open("m:bets", offline)).text).toContain("недоступен");
  });
});

describe("createSiteApi", () => {
  const env = { API_ORIGIN: "http://api.test", OPERATOR_CREDENTIAL: "secret", ELIGIBILITY_REGION: "PL", ELIGIBILITY_AGE_ACKNOWLEDGED: "true" };
  const request = () => vi.fn(async () => new Response("{}", { status: 200 }));
  const headers = (mock: ReturnType<typeof request>) => (mock.mock.calls[0] as unknown as [URL, RequestInit])[1].headers as Record<string, string>;

  it("sends the operator credential only to operator routes and never writes", async () => {
    const own = request();
    await createSiteApi(env, own as typeof fetch)("/internal/bets");
    expect(headers(own)["x-operator-credential"]).toBe("secret");
    const open = request();
    await createSiteApi(env, open as typeof fetch)("/value/scanner");
    expect(headers(open)["x-operator-credential"]).toBeUndefined();
    expect(headers(open)["x-eligibility-region"]).toBe("PL");
    expect((open.mock.calls[0] as unknown as [URL, RequestInit])[1].method).toBeUndefined();
  });

  it("gives null for a failed request", async () => {
    expect(await createSiteApi(env, (async () => new Response("", { status: 403 })) as typeof fetch)("/value/scanner")).toBeNull();
    expect(await createSiteApi(env, (async () => { throw new Error("down"); }) as typeof fetch)("/value/scanner")).toBeNull();
  });
});
