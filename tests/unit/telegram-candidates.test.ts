import { describe, expect, it, vi } from "vitest";

import { readTelegramConfig } from "../../packages/config/src/index.js";
import { formatCandidates, notifyCandidates, sendTelegramMessage, type TelegramCandidate } from "../../workers/data-sync/src/jobs/telegram-candidates.js";

const candidate: TelegramCandidate = {
  fixtureId: "f1", market: "ONE_X_TWO", selection: "HOME", decimalOdds: "4.40", modelProbability: "0.2738", expectedValue: "0.2321",
  competition: "Premier League", homeTeam: "Nottingham Forest FC", awayTeam: "Manchester City FC", kickoffAt: new Date("2026-11-07T17:30:00.000Z"), source: "bet365",
};

const memory = () => {
  const keys = new Set<string>();
  return { keys, claim: async (key: string) => !keys.has(key) && Boolean(keys.add(key)), release: async (key: string) => { keys.delete(key); } };
};

describe("readTelegramConfig", () => {
  it("is off until both the token and the chat are set", () => {
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: "1:abc" })).toBeUndefined();
    expect(readTelegramConfig({ TELEGRAM_CHAT_ID: "42" })).toBeUndefined();
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: "1:abc", TELEGRAM_CHAT_ID: "-42" })).toEqual({ botToken: "1:abc", chatId: "-42" });
  });

  it("rejects a token that would change the request path", () => {
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: "../x", TELEGRAM_CHAT_ID: "42" })).toBeUndefined();
  });
});

describe("formatCandidates", () => {
  it("names the match, the price and the numbers in local time, with a warning", () => {
    const text = formatCandidates([candidate], "Europe/Warsaw");
    expect(text).toContain("Nottingham Forest FC — Manchester City FC");
    expect(text).toContain("07.11, 18:30");
    expect(text).toContain("1X2: хозяева, коэффициент 4.40 (bet365)");
    expect(text).toContain("вероятность модели 27.4%, ожидаемая выгода +23.2%");
    expect(text).toContain("не совет");
  });
});

describe("notifyCandidates", () => {
  it("sends a candidate once", async () => {
    const store = memory();
    const send = vi.fn(async () => {});
    await notifyCandidates({ candidates: [candidate], store, send, timeZone: "UTC" });
    await notifyCandidates({ candidates: [candidate], store, send, timeZone: "UTC" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("forgets the claim when sending fails, so the next tick retries", async () => {
    const store = memory();
    await expect(notifyCandidates({ candidates: [candidate], store, send: async () => { throw new Error("TELEGRAM_SEND_FAILED"); }, timeZone: "UTC" })).rejects.toThrow("TELEGRAM_SEND_FAILED");
    expect(store.keys.size).toBe(0);
  });
});

describe("sendTelegramMessage", () => {
  const config = { botToken: "1:secret", chatId: "42" };

  it("posts the text to the chat", async () => {
    const request = vi.fn(async () => new Response("{}", { status: 200 }));
    await sendTelegramMessage(config, "привет", request as typeof fetch);
    const [url, init] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.telegram.org/bot1:secret/sendMessage");
    expect(JSON.parse(String(init.body))).toEqual({ chat_id: "42", text: "привет" });
  });

  it("never puts the token into an error", async () => {
    const failing = async () => { throw new Error("connect failed https://api.telegram.org/bot1:secret/sendMessage"); };
    await expect(sendTelegramMessage(config, "x", failing as typeof fetch)).rejects.toThrow(/^TELEGRAM_SEND_FAILED$/);
    await expect(sendTelegramMessage(config, "x", (async () => new Response("", { status: 401 })) as typeof fetch)).rejects.toThrow(/^TELEGRAM_SEND_FAILED: 401$/);
  });
});
