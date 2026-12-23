import { describe, expect, it, vi } from "vitest";

import { createActions, type SiteWrite, type WriteResult } from "../../workers/data-sync/src/jobs/telegram-actions.js";
import { handleTelegramUpdate, pollTelegram, splitMessage, type TelegramReply, type UpcomingMatch } from "../../workers/data-sync/src/jobs/telegram-bot.js";

const start = new Date("2027-01-01T12:00:00.000Z");
const match = (fixtureId: string, homeTeam: string, awayTeam: string, probabilities: unknown = {}): UpcomingMatch => ({
  fixtureId, leagueId: "pl", competition: "Premier League", kickoffAt: new Date("2027-01-02T15:00:00.000Z"),
  homeId: `${fixtureId}h`, homeTeam, awayId: `${fixtureId}a`, awayTeam, probabilities, confidence: null,
});
const matches = [match("fx1", "Arsenal", "Chelsea"), match("fx2", "Leeds", "Fulham"), match("fx3", "Everton", "Burnley"), match("fx4", "Inter", "Milan", null), match("late", "Lyon", "Lille")];
const full = { HOME: "2.10", DRAW: "3.40", AWAY: "3.20", OVER_2_5: "1.80", UNDER_2_5: "2.00", YES: "1.70", NO: "2.10" };
const items = [
  { fixtureId: "fx1", status: "FOUND", odds: full },
  { fixtureId: "fx2", status: "FOUND", odds: { HOME: "2.50", DRAW: "3.30", AWAY: "2.70", YES: "1.90" } },
  { fixtureId: "fx3", status: "NOT_FOUND", odds: {} },
  { fixtureId: "fx4", status: "FOUND", odds: full },
];
const ok = (body: unknown): WriteResult => ({ ok: true, code: "", body });

function setup(answer: WriteResult = ok({ items }), rest: SiteWrite = async (path) => ok(path === "/value-receipts" ? { outcome: "NO_VALUE", edge: "0.01" } : {})) {
  let now = start;
  const write = vi.fn<SiteWrite>(async (path, body, method) => path === "/internal/sts-odds" ? answer : rest(path, body, method));
  const actions = createActions({
    api: async (path) => path.endsWith("/forecasts") ? [{ id: "f", cutoff: "2027-01-01T00:00:00.000Z" }] : null,
    write, download: async () => null, matchTitle: async () => null, upcoming: async () => matches, timeZone: "Europe/Warsaw", now: () => now,
  });
  const press = async (data: string) => (await actions.handle({ data, text: "" }))!;
  return { actions, write, press, later: (ms: number) => { now = new Date(start.getTime() + ms); } };
}
const data = (reply: TelegramReply, label: string) => reply.keyboard!.flat().find((button) => button.text.includes(label))!.callback_data;
const saves = (write: ReturnType<typeof setup>["write"]) => write.mock.calls.filter(([path]) => path.endsWith("/odds"));

describe("STS odds in the bot", () => {
  it("shows the prices and stores nothing before the confirmation", async () => {
    const bot = setup();
    const preview = await bot.press("sts");
    expect(preview.text).toContain("матчей: 2 из 3");
    expect(preview.text).toContain("Arsenal — Chelsea\n02.01, 16:00\n1X2: 2.10 / 3.40 / 3.20");
    expect(preview.text).toContain("Тотал 2.5 (больше / меньше): 1.80 / 2.00");
    expect(preview.text).toContain("Нет свежей цены STS:\nEverton — Burnley");
    // No forecast, or outside the loaded days: not offered, as on the site.
    expect(preview.text).not.toContain("Inter");
    expect(preview.text).not.toContain("Lyon");
    expect(bot.write).toHaveBeenCalledTimes(1);
  });

  it("saves only whole markets, once, under the STS name", async () => {
    const bot = setup();
    const save = data(await bot.press("sts"), "Сохранить всё");
    expect((await bot.press(save)).text).toContain("Сохранено матчей: 2 из 2");
    expect(saves(bot.write).map(([path, body]) => [path, (body as { market: string }).market])).toEqual([
      ["/fixtures/fx1/odds", "ONE_X_TWO"], ["/fixtures/fx1/odds", "OVER_UNDER_2_5"], ["/fixtures/fx1/odds", "BTTS"], ["/fixtures/fx2/odds", "ONE_X_TWO"],
    ]);
    expect(saves(bot.write)[0]![1]).toMatchObject({ sourceLabel: "STS", selections: [{ selection: "HOME", decimalOdds: "2.10" }, { selection: "DRAW", decimalOdds: "3.40" }, { selection: "AWAY", decimalOdds: "3.20" }] });
    expect(new Set(saves(bot.write).map(([, body]) => (body as { oddsSnapshotId: string }).oddsSnapshotId)).size).toBe(4);
    expect((await bot.press(save)).text).toContain("устарело");
    expect(saves(bot.write)).toHaveLength(4);
  });

  it("stores nothing on cancel or after ten minutes", async () => {
    const bot = setup();
    const first = data(await bot.press("sts"), "Сохранить всё");
    await bot.press("no");
    await bot.press(first);
    const second = data(await bot.press("sts"), "Сохранить всё");
    bot.later(10 * 60_000 + 1);
    expect((await bot.press(second)).text).toContain("устарело");
    expect(saves(bot.write)).toHaveLength(0);
  });

  it("loads one match from its page", async () => {
    const bot = setup();
    const preview = await bot.press("sts:fx2");
    expect(preview.text).toContain("Leeds — Fulham");
    expect(preview.text).not.toContain("Arsenal");
    expect((await bot.press("sts:late")).text).toContain("ближайших 7 дней");
  });

  it("reports candidates, the large edge warning and a refused match", async () => {
    const bot = setup(undefined, async (path, body) => {
      if (path === "/fixtures/fx2/odds") return { ok: false, code: "ODDS_SUBMITTED_NOT_BEFORE_KICKOFF", body: null };
      const { selection } = body as { selection?: string };
      return ok(selection === "HOME" ? { outcome: "VALUE_CANDIDATE", edge: "0.12" } : selection === "YES" ? { outcome: "VALUE_CANDIDATE", edge: "0.04" } : { outcome: "NO_VALUE", edge: null });
    });
    const { text } = await bot.press(data(await bot.press("sts"), "Сохранить всё"));
    expect(text).toContain("Сохранено матчей: 1 из 2");
    expect(text).toContain("Кандидаты value (2)");
    expect(text).toContain("⚠️ Arsenal — Chelsea, 1X2: хозяева, перевес 12.0 п.п.");
    expect(text).toContain("10 процентных пунктов");
    expect(text).toContain("Leeds — Fulham, 1X2: не сохранено (матч уже начался)");
  });

  it("names the reason when nothing was loaded", async () => {
    for (const [code, text] of [["NOT_CONFIGURED", "PROPLINE_API_KEY"], ["RATE_LIMITED", "Лимит запросов"], ["PROVIDER_FAILED", "PROVIDER_FAILED"]] as const) {
      expect((await setup({ ok: false, code, body: { code } }).press("sts")).text).toContain(text);
    }
    expect((await setup(ok({ items: [{ fixtureId: "fx1", status: "FAILED", odds: {} }] })).press("sts")).text).toContain("Лигу не удалось загрузить:\nArsenal — Chelsea");
  });

  it("is offered in a private chat only", async () => {
    const { actions } = setup();
    const open = (chatId: string, pressed: string) => handleTelegramUpdate({ update_id: 1, callback_query: { id: "q", data: pressed, message: { chat: { id: Number(chatId) } } } }, { chatId, matches: async () => matches, timeZone: "Europe/Warsaw", now: () => start, actions, api: async (path) => path === "/value/scanner" ? { items: [] } : null });
    const labels = (reply: TelegramReply | null) => reply!.keyboard!.flat().map((button) => button.callback_data);
    expect(labels(await open("7", "m:scanner"))).toContain("sts");
    expect(labels(await open("7", "g:fx1"))).toContain("sts:fx1");
    expect(labels(await open("-7", "m:scanner"))).not.toContain("sts");
    expect(labels(await open("-7", "sts"))).not.toContain("no");
  });
});

describe("long answers", () => {
  it("cuts a long block between its lines and loses none of them", () => {
    const lines = Array.from({ length: 300 }, (_, index) => `строка номер ${index} с текстом`);
    const parts = splitMessage(`Итог\n\n${lines.join("\n")}`);
    expect(parts.every((part) => part.length <= 4000)).toBe(true);
    expect(lines.every((line) => parts.some((part) => part.split("\n").includes(line)))).toBe(true);
  });

  it("still replies when Telegram refuses to close the button spinner", async () => {
    const controller = new AbortController();
    const sent: string[] = [];
    let polls = 0;
    await pollTelegram({
      call: async (method) => {
        if (method === "answerCallbackQuery") throw new Error("query is too old");
        if (method === "sendMessage") sent.push(method);
        if (method !== "getUpdates") return {};
        polls += 1;
        if (polls > 1) { controller.abort(); return []; }
        return [{ update_id: 1, callback_query: { id: "q", data: "m:menu", message: { chat: { id: 7 } } } }];
      },
      context: { chatId: "7", matches: async () => [], timeZone: "UTC" }, signal: controller.signal, onError: () => {},
    });
    expect(sent).toEqual(["sendMessage"]);
  });
});
