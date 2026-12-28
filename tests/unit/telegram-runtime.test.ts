import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  disconnect: vi.fn(async () => {}),
  call: vi.fn(async (_config: unknown, _method: string, _body: Record<string, unknown>, _request: typeof fetch, _signal: AbortSignal) => []),
  poll: vi.fn(async (input: { call: (method: string, body: Record<string, unknown>) => Promise<unknown> }) => { await input.call("getUpdates", { offset: 0 }); }),
}));

vi.mock("@bet-stats/database", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@bet-stats/database")>();
  return { ...actual, createPrismaClient: () => ({ $disconnect: mocks.disconnect }), readSettingsEnv: async () => ({}) };
});
vi.mock("../../workers/data-sync/src/jobs/telegram-transport.js", () => ({ callTelegram: mocks.call, sendTelegramDocument: vi.fn() }));
vi.mock("../../workers/data-sync/src/jobs/telegram-bot.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../workers/data-sync/src/jobs/telegram-bot.js")>();
  return { ...actual, pollTelegram: mocks.poll };
});

import { startTelegramRuntime } from "../../workers/data-sync/src/main.js";

describe("Telegram runtime", () => {
  it("only polls for commands on startup, without sending candidates", async () => {
    const runtime = startTelegramRuntime({ databaseUrl: "postgresql://localhost/db", redisUrl: "redis://localhost", telegramConfig: { botToken: "1:abc", chatId: "42" }, timeZone: "UTC" });
    await mocks.poll.mock.results[0]?.value;
    expect(mocks.call).toHaveBeenCalledTimes(1);
    expect(mocks.call.mock.calls[0]?.[1]).toBe("getUpdates");
    await runtime.close();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });
});
