import { describe, expect, it, vi } from "vitest";

import { createActions, createSiteWriter, type SiteWrite } from "../../workers/data-sync/src/jobs/telegram-actions.js";
import type { TelegramReply } from "../../workers/data-sync/src/jobs/telegram-bot.js";

const ID = "33333333-3333-4333-8333-333333333333";
const review = {
  id: ID, from: "2027-01-01", to: "2027-01-03", model: "x/y:free", createdAt: "2027-01-01T00:00:00.000Z", status: "DONE", errorCode: null,
  candidates: [{ key: "c1", kind: "VALUE", fixtureId: "f", kickoffAt: "2027-01-02T15:00:00.000Z", competition: "PL", home: "Arsenal", away: "Chelsea", market: "ONE_X_TWO", selection: "HOME", probability: 0.5, decimalOdds: 2.4, edge: 0.1, expectedValue: 0.2, experimentalProbability: 0.45 }],
  answer: { summary: "Кратко.", picks: [{ key: "c1", why: "форма", risks: "травмы" }] },
};
const answers: Record<string, unknown> = {
  "/internal/ai-review": { configured: true, reviews: [review] },
  "/internal/ai-review/score": { decided: 23, hit: 15, expected: 13.7, pending: 0 },
  "/internal/ai-review/models": { models: [{ id: "x/y:free", name: "Модель Y" }] },
  [`/internal/ai-review/${ID}/check`]: { checks: { c1: { verdict: "HIT", score: "2:0" } } },
  "/internal/operations/overview?page=1&pageSize=10&windowHours=24": {
    readiness: { state: "READY", services: [{ name: "PostgreSQL", state: "AVAILABLE" }] }, providerHealth: [], quotas: [], failures: { groups: [] },
    backups: { state: "HEALTHY", lastBackup: null, lastDrill: null }, alerts: [{ id: "al1", signal: "DEAD_LETTER", scope: "queue", severity: "CRITICAL", status: "OPEN", count: 3 }],
  },
};

function setup() {
  const write = vi.fn<SiteWrite>(async () => ({ ok: true, code: "", body: {} }));
  const actions = createActions({ api: async (path) => answers[path] ?? null, write, download: async () => null, upcoming: async () => [], matchTitle: async () => null, timeZone: "Europe/Warsaw", now: () => new Date("2027-01-01T12:00:00.000Z") });
  const press = async (data: string) => (await actions.handle({ data, text: "" }))!;
  return { write, press };
}
const data = (reply: TelegramReply, label: string) => reply.keyboard!.flat().find((button) => button.text.includes(label))!.callback_data;

describe("AI review", () => {
  it("shows a review with its explanations and the results", async () => {
    const bot = setup();
    const list = await bot.press("ai");
    expect(list.text).toContain("Сыграло 15 из 23, по расчёту ожидалось около 14.");
    const text = (await bot.press(data(list, "2027-01-01"))).text;
    expect(text).toContain("Почему: форма");
    expect(text).toContain("эксперимент 45%");
    expect((await bot.press(`aic:${ID}`)).text).toContain("счёт 2:0, ✓ сыграл");
    expect(bot.write).not.toHaveBeenCalled();
  });

  it("starts a review only after confirmation", async () => {
    const bot = setup();
    const models = await bot.press("aid:3");
    const preview = await bot.press(data(models, "Модель Y"));
    expect(preview.text).toContain("2027-01-01 … 2027-01-03");
    expect(bot.write).not.toHaveBeenCalled();
    await bot.press(data(preview, "Подтвердить"));
    expect(bot.write.mock.calls[0]![0]).toBe("/internal/ai-review?from=2027-01-01&to=2027-01-03&model=x%2Fy%3Afree");
  });

  it("deletes a review and one pick after confirmation", async () => {
    const bot = setup();
    await bot.press(data(await bot.press(`aidel:${ID}`), "Подтвердить"));
    await bot.press(data(await bot.press(`aip:${ID}:c1`), "Подтвердить"));
    expect(bot.write.mock.calls.map(([path, , method]) => [path, method])).toEqual([[`/internal/ai-review/${ID}`, "DELETE"], [`/internal/ai-review/${ID}/picks/c1`, "DELETE"]]);
  });
});

describe("operations", () => {
  it("shows the state and acts only after confirmation", async () => {
    const bot = setup();
    const page = await bot.press("ops");
    expect(page.text).toContain("Состояние: READY");
    expect(page.text).toContain("CRITICAL DEAD_LETTER");
    for (const label of ["Принять оповещение 1", "Сделать бэкап", "Проверить восстановление"]) {
      const preview = await bot.press(data(page, label));
      await bot.press(data(preview, "Подтвердить"));
    }
    expect(bot.write.mock.calls.map(([path]) => path)).toEqual(["/internal/operations/alerts/al1/acknowledge", "/internal/operations/backups/run", "/internal/operations/backups/drill"]);
  });
});

it("offers no backup buttons while backups are not set up", async () => {
  const overview = answers["/internal/operations/overview?page=1&pageSize=10&windowHours=24"] as { backups: { state: string } };
  overview.backups.state = "NOT_CONFIGURED";
  const page = await setup().press("ops");
  expect(page.keyboard!.flat().some((button) => button.text.includes("бэкап"))).toBe(false);
});

describe("createSiteWriter", () => {
  it("can delete", async () => {
    const request = vi.fn(async () => new Response("{}", { status: 200 }));
    await createSiteWriter({ OPERATOR_CREDENTIAL: "s" }, request as typeof fetch).write("/internal/ai-review/x", undefined, "DELETE");
    expect((request.mock.calls[0] as unknown as [URL, RequestInit])[1].method).toBe("DELETE");
  });
});
