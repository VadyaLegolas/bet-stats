import { describe, expect, it, vi } from "vitest";

import { handleTelegramUpdate, pollTelegram, splitMessage, type UpcomingMatch } from "../../workers/data-sync/src/jobs/telegram-bot.js";

const match = (over: Partial<UpcomingMatch>): UpcomingMatch => ({
  fixtureId: "fx", leagueId: "pl", competition: "Premier League", kickoffAt: new Date("2027-01-02T15:00:00.000Z"),
  homeId: "ars", homeTeam: "Arsenal FC", awayId: "che", awayTeam: "Chelsea FC",
  probabilities: {
    ONE_X_TWO: [{ selection: "HOME", probability: 0.5 }, { selection: "DRAW", probability: 0.3 }, { selection: "AWAY", probability: 0.2 }],
    OVER_UNDER_2_5: [{ selection: "OVER_2_5", probability: 0.55 }, { selection: "UNDER_2_5", probability: 0.45 }],
    BTTS: [{ selection: "YES", probability: 0.6 }, { selection: "NO", probability: 0.4 }],
  },
  confidence: { score: 0.72 }, ...over,
});
const matches = [match({}), match({ kickoffAt: new Date("2027-01-09T15:00:00.000Z"), homeId: "liv", homeTeam: "Liverpool FC", awayId: "ars", awayTeam: "Arsenal FC", probabilities: null, confidence: null })];
const context = { chatId: "42", matches: async () => matches, timeZone: "UTC", now: () => new Date("2027-01-01T12:00:00.000Z") };
const message = (text: string, chat = 42) => ({ update_id: 1, message: { chat: { id: chat }, text } });
const press = (data: string) => ({ update_id: 2, callback_query: { id: "q", data, message: { chat: { id: 42 } } } });
const buttons = (reply: Awaited<ReturnType<typeof handleTelegramUpdate>>) => reply?.keyboard?.flat().map((button) => button.text) ?? [];

describe("handleTelegramUpdate", () => {
  it("answers nobody but the configured chat", async () => {
    expect(await handleTelegramUpdate(message("/start", 7), context)).toBeNull();
    expect(await handleTelegramUpdate({ update_id: 3 }, context)).toBeNull();
  });

  it("offers all matches for a few days first, then a league and its teams", async () => {
    expect(buttons(await handleTelegramUpdate(press("m:matches"), context))).toEqual(["Все матчи: 1 день", "3 дня", "7 дней", "Список матчей", "Premier League", "⬅️ Меню"]);
    expect(buttons(await handleTelegramUpdate(press("l:pl"), context))).toEqual(["Arsenal FC", "Chelsea FC", "Liverpool FC"]);
  });

  it("sends the forecast of the nearest match of the chosen team", async () => {
    const reply = await handleTelegramUpdate(press("t:ars"), context);
    expect(reply?.text).toContain("Arsenal FC — Chelsea FC");
    expect(reply?.text).toContain("П1 50.0% · ничья 30.0% · П2 20.0%");
    expect(reply?.text).toContain("Уверенность 72%");
    expect(reply?.text).toContain("не совет");
  });

  it("finds a team by a part of its name", async () => {
    expect((await handleTelegramUpdate(message("arsen"), context))?.text).toContain("Arsenal FC — Chelsea FC");
    expect(buttons(await handleTelegramUpdate(message("fc"), context))).toHaveLength(3);
    expect((await handleTelegramUpdate(message("Zenit"), context))?.text).toContain("не нашёл");
  });

  it("sends every match of the chosen number of days", async () => {
    const short = (await handleTelegramUpdate(press("d:3"), context))!.text;
    expect(short).toContain("Arsenal FC — Chelsea FC");
    expect(short).toContain("П1 50% · Х 30% · П2 20% | ТБ 55% | ОЗ 60%");
    expect(short).not.toContain("Liverpool FC");
    const long = (await handleTelegramUpdate(message("14"), context))!.text;
    expect(long).toContain("Liverpool FC — Arsenal FC");
    expect(long).toContain("прогноза пока нет");
    expect((await handleTelegramUpdate(message("/all"), context))!.text).toBe(short);
  });

  it("says when there is no forecast yet", async () => {
    expect((await handleTelegramUpdate(press("t:liv"), context))?.text).toContain("Прогноза пока нет");
  });
});

describe("splitMessage", () => {
  it("cuts between blocks and keeps every part inside the limit", () => {
    expect(splitMessage("aaaa\n\nbbbb\n\ncc", 10)).toEqual(["aaaa\n\nbbbb", "cc"]);
  });
});

describe("pollTelegram", () => {
  it("replies, closes the button spinner and moves the offset forward", async () => {
    const controller = new AbortController();
    const calls: [string, unknown][] = [];
    const call = vi.fn(async (method: string, body: unknown) => {
      calls.push([method, body]);
      if (method !== "getUpdates") return {};
      if (calls.filter(([name]) => name === "getUpdates").length > 1) { controller.abort(); return []; }
      return [press("t:ars")];
    });
    await pollTelegram({ call, context, signal: controller.signal, onError: () => {} });
    expect(calls.map(([method]) => method)).toEqual(["getUpdates", "answerCallbackQuery", "sendMessage", "getUpdates"]);
    expect(calls.at(-1)![1]).toMatchObject({ offset: 3 });
  });
});
