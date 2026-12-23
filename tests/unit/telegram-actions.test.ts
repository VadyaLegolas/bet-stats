import { describe, expect, it, vi } from "vitest";

import { createActions, createSiteWriter, type SiteWrite } from "../../workers/data-sync/src/jobs/telegram-actions.js";
import { handleTelegramUpdate, type TelegramReply, type UpcomingMatch } from "../../workers/data-sync/src/jobs/telegram-bot.js";

const RECEIPT = "11111111-1111-4111-8111-111111111111";
const BET = "22222222-2222-4222-8222-222222222222";
const answers: Record<string, unknown> = {
  "/fixtures/fx1/forecasts": [{ id: "old", cutoff: "2027-01-01T00:00:00.000Z" }, { id: "new", cutoff: "2027-01-02T00:00:00.000Z" }],
  "/internal/bets": { bets: [{ id: BET, placedOn: "2027-01-01", selection: "Arsenal", odds: "2.000", stake: "50.00", currency: "PLN", status: "PENDING", payout: null, closingOdds: null }] },
  "/internal/journal": {
    availableReceipts: [{ receiptId: RECEIPT, homeTeam: "Arsenal", awayTeam: "Chelsea", market: "ONE_X_TWO", selection: "HOME", decimalOdds: "2.5", previews: [{ stakeMode: "KELLY", kellyFraction: "QUARTER", stakeUnits: "3.2" }] }],
    chains: [{ homeTeam: "Arsenal", awayTeam: "Chelsea", market: "ONE_X_TWO", selection: "HOME", rows: [{ tradeId: "t1", receiptId: RECEIPT, status: "PENDING", stakeMode: "FLAT", stakeUnits: "1", decimalOdds: "2.5", correctable: true }] }],
  },
};
const now = new Date("2027-01-01T12:00:00.000Z");

function setup() {
  const write = vi.fn<SiteWrite>(async (path) => ({ ok: true, code: "", body: path === "/value-receipts" ? { outcome: "NO_VALUE", edge: "0.01" } : {} }));
  const download = vi.fn(async () => new Uint8Array([1, 2]));
  const actions = createActions({ api: async (path) => answers[path] ?? null, write, download, upcoming: async () => [], matchTitle: async (id) => id === "fx1" ? "Arsenal — Chelsea" : null, timeZone: "Europe/Warsaw", now: () => now });
  const press = async (data: string) => (await actions.handle({ data, text: "" }))!;
  const type = async (text: string) => (await actions.handle({ text }))!;
  return { actions, write, download, press, type };
}
const data = (reply: TelegramReply, label: string) => reply.keyboard!.flat().find((button) => button.text.includes(label))!.callback_data;
const query = (path: string) => Object.fromEntries(new URL(path, "http://x").searchParams);

describe("odds", () => {
  it("writes nothing until confirmed, then stores the book and computes value on the latest forecast", async () => {
    const bot = setup();
    await bot.press("o:fx1");
    await bot.press("om:fx1:ONE_X_TWO");
    const preview = await bot.type("Bet 365 2,45 3.50 3.10");
    expect(preview.text).toContain("Bet 365");
    expect(preview.text).toContain("хозяева: 2.45");
    expect(bot.write).not.toHaveBeenCalled();
    const done = await bot.press(data(preview, "Подтвердить"));
    expect(bot.write.mock.calls[0]).toMatchObject(["/fixtures/fx1/odds", { market: "ONE_X_TWO", sourceLabel: "Bet 365" }]);
    expect(bot.write.mock.calls[1]).toMatchObject(["/value-receipts", { fixtureId: "fx1", forecastSnapshotId: "new", selection: "HOME" }]);
    expect(bot.write).toHaveBeenCalledTimes(4);
    expect(done.text).toContain("не кандидат");
  });

  it("asks again for a line it cannot read", async () => {
    const bot = setup();
    await bot.press("om:fx1:BTTS");
    expect((await bot.type("1.9 1.9")).text).toContain("Не понял");
    expect((await bot.type("bet365 0.5 1.9")).text).toContain("Не понял");
    expect(bot.write).not.toHaveBeenCalled();
  });
});

describe("confirmation", () => {
  it("runs a prepared write once", async () => {
    const bot = setup();
    await bot.press("badd");
    const ok = data(await bot.type("2.45 50 Aston Villa победа"), "Подтвердить");
    await bot.press(ok);
    expect((await bot.press(ok)).text).toContain("устарело");
    expect(bot.write).toHaveBeenCalledTimes(1);
  });

  it("forgets the write on cancel and on the menu", async () => {
    const bot = setup();
    await bot.press("badd");
    const ok = data(await bot.type("2.45 50 X"), "Подтвердить");
    await bot.press("no");
    expect((await bot.press(ok)).text).toContain("устарело");
    await bot.press("badd");
    bot.actions.reset();
    expect(await bot.actions.handle({ text: "2.45 50 X" })).toBeNull();
    expect(bot.write).not.toHaveBeenCalled();
  });
});

describe("own bets", () => {
  it("adds a bet dated today and reports the server's refusal", async () => {
    const bot = setup();
    await bot.press("badd");
    const preview = await bot.type("2,45 50 Aston Villa победа");
    bot.write.mockResolvedValueOnce({ ok: false, code: "BETS_UNAVAILABLE", body: null });
    expect((await bot.press(data(preview, "Подтвердить"))).text).toContain("BETS_UNAVAILABLE");
    expect(query(bot.write.mock.calls[0]![0])).toMatchObject({ action: "create", placedOn: "2027-01-01", odds: "2,45", stake: "50", selection: "Aston Villa победа" });
  });

  it("records a cash out with the amount returned", async () => {
    const bot = setup();
    await bot.press(`bs:${BET}:CASHOUT`);
    await bot.press(data(await bot.type("75,5"), "Подтвердить"));
    expect(query(bot.write.mock.calls[0]![0])).toEqual({ action: "settle", id: BET, status: "CASHOUT", payout: "75.5" });
  });

  it("records the last odds before kickoff", async () => {
    const bot = setup();
    await bot.press(`bl:${BET}`);
    expect((await bot.type("1")).text).toContain("больше 1");
    await bot.press(data(await bot.type("1,8"), "Подтвердить"));
    expect(query(bot.write.mock.calls[0]![0])).toEqual({ action: "closing", id: BET, closingOdds: "1.800" });
  });

  it("deletes only after confirmation", async () => {
    const bot = setup();
    const preview = await bot.press(`bd:${BET}`);
    expect(bot.write).not.toHaveBeenCalled();
    await bot.press(data(preview, "Подтвердить"));
    expect(query(bot.write.mock.calls[0]![0])).toEqual({ action: "delete", id: BET });
  });
});

describe("journal", () => {
  it("records a Kelly stake", async () => {
    const bot = setup();
    const preview = await bot.press(`jm:${RECEIPT}:KQ`);
    expect(preview.text).toContain("3.2 юнит.");
    await bot.press(data(preview, "Подтвердить"));
    expect(query(bot.write.mock.calls[0]![0])).toEqual({ action: "RECORD", valueReceiptId: RECEIPT, stakeMode: "KELLY", kellyFraction: "QUARTER" });
  });

  it("cancels a pending record", async () => {
    const bot = setup();
    await bot.press(data(await bot.press("jc:t1"), "Подтвердить"));
    expect(query(bot.write.mock.calls[0]![0])).toEqual({ action: "CANCEL", valueReceiptId: RECEIPT, stakeMode: "FLAT", supersedesPaperTradeId: "t1", reasonCode: "CHANGED_MIND" });
  });

  it("sends the export as a file", async () => {
    const bot = setup();
    expect((await bot.press("csv:forecasts")).document?.name).toBe("forecasts.csv");
    expect(bot.download).toHaveBeenCalledWith("/internal/journal/export/forecasts");
  });
});

describe("refresh", () => {
  it("asks first, because it spends the provider quota", async () => {
    const bot = setup();
    const preview = await bot.press("refresh");
    expect(bot.write).not.toHaveBeenCalled();
    await bot.press(data(preview, "Подтвердить"));
    expect(bot.write.mock.calls.map(([path]) => path)).toEqual(["/internal/fixtures/sync", "/internal/fixtures/results-sync"]);
  });
});

describe("chat", () => {
  const match = { fixtureId: "fx1" } as UpcomingMatch;
  it("offers no writes in a group", async () => {
    const bot = setup();
    const context = { chatId: "-5", matches: async () => [match], timeZone: "UTC", actions: bot.actions };
    const reply = await handleTelegramUpdate({ update_id: 1, callback_query: { id: "q", data: "badd", message: { chat: { id: -5 } } } }, context);
    expect(reply?.text).not.toContain("Пришлите");
    expect(await bot.actions.handle({ text: "2.45 50 X" })).toBeNull();
  });
});

describe("createSiteWriter", () => {
  it("posts with the operator credential on operator routes only and returns the error code", async () => {
    const request = vi.fn(async () => new Response(JSON.stringify({ code: "SLOT_OCCUPIED" }), { status: 409 }));
    const { write } = createSiteWriter({ API_ORIGIN: "http://api.test", OPERATOR_CREDENTIAL: "secret" }, request as typeof fetch);
    expect(await write("/internal/bets?action=delete")).toMatchObject({ ok: false, code: "SLOT_OCCUPIED" });
    await write("/value-receipts", { a: 1 });
    const calls = request.mock.calls as unknown as [URL, RequestInit][];
    expect((calls[0]![1].headers as Record<string, string>)["x-operator-credential"]).toBe("secret");
    expect((calls[1]![1].headers as Record<string, string>)["x-operator-credential"]).toBeUndefined();
  });
});
