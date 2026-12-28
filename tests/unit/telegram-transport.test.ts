import { describe, expect, it, vi } from "vitest";

import { readTelegramConfig } from "../../packages/config/src/index.js";
import { callTelegram, sendTelegramDocument } from "../../workers/data-sync/src/jobs/telegram-transport.js";

describe("Telegram transport", () => {
  const config = { botToken: "1:secret", chatId: "42" };

  it("requires both a valid token and a chat", () => {
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: "1:abc" })).toBeUndefined();
    expect(readTelegramConfig({ TELEGRAM_CHAT_ID: "42" })).toBeUndefined();
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: "../x", TELEGRAM_CHAT_ID: "42" })).toBeUndefined();
    expect(readTelegramConfig({ TELEGRAM_BOT_TOKEN: "1:abc", TELEGRAM_CHAT_ID: "-42" })).toEqual({ botToken: "1:abc", chatId: "-42" });
  });

  it("calls the requested Bot API method", async () => {
    const request = vi.fn(async () => new Response('{"result":[]}'));
    expect(await callTelegram(config, "getUpdates", { offset: 1 }, request as typeof fetch)).toEqual([]);
    expect(request).toHaveBeenCalledWith("https://api.telegram.org/bot1:secret/getUpdates", expect.objectContaining({ method: "POST", body: '{"offset":1}' }));
  });

  it("does not expose the token on network errors", async () => {
    const request = async () => { throw new Error("https://api.telegram.org/bot1:secret"); };
    await expect(callTelegram(config, "getUpdates", {}, request as typeof fetch)).rejects.toThrow(/^TELEGRAM_SEND_FAILED$/);
    await expect(callTelegram(config, "getUpdates", {}, (async () => new Response("", { status: 401 })) as typeof fetch)).rejects.toThrow(/^TELEGRAM_SEND_FAILED: 401$/);
  });

  it("sends requested documents as multipart", async () => {
    const request = vi.fn(async () => new Response("{}"));
    await sendTelegramDocument(config, "report.csv", new Uint8Array([65]), request as typeof fetch);
    const init = (request.mock.calls as unknown as [string, RequestInit][])[0]?.[1];
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get("chat_id")).toBe("42");
  });
});
