import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, persistResults, type PrismaClient } from "@bet-stats/database";
import { AiReviewService } from "../../apps/api/src/modules/ai-review/ai-review.service.js";
import { seedJournalCandidate } from "../helpers/journal-seed.js";

/** «ИИ-разбор» on a disposable PostgreSQL container with the real migrations; OpenRouter is replaced by a fake. */
const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const container = `bet-stats-ai-pg-${process.pid}`;
const MODEL = "test/model:free";
/** Only for the throwaway container of this run. */
const password = randomUUID();

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

describe("AI review on PostgreSQL", () => {
  let db: PrismaClient;
  let chat: () => Response = () => json({});
  const sent: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/models")) {
      return json({ data: [
        { id: MODEL, name: "Test", pricing: { prompt: "0", completion: "0" } },
        { id: "test/paid:free", name: "Priced", pricing: { prompt: "0.1", completion: "0" } },
      ] });
    }
    sent.push(String(init?.body));
    return chat();
  };
  const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date(Date.now() + offset * 86_400_000));
  const request = { from: day(0), to: day(3), model: MODEL };
  const service = (apiKey: string | undefined = "test-key") => new AiReviewService({ client: db, fetchImpl, apiKey, experimentFile: "missing.json" });
  const finished = async (reviews: AiReviewService) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const latest = (await reviews.list()).reviews[0]!;
      if (latest.status !== "PENDING") return latest;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error("the review never finished");
  };
  const code = (error: unknown) => (error as { getResponse(): { code: string } }).getResponse().code;

  beforeAll(async () => {
    docker("run", "-d", "--name", container, "-e", `POSTGRES_PASSWORD=${password}`, "-p", "127.0.0.1::5432", "postgres:18.6-alpine");
    const port = docker("port", container, "5432/tcp").split(":").at(-1)!;
    const url = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    for (let attempt = 0; ; attempt += 1) {
      try {
        docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
        break;
      } catch (error) {
        if (attempt > 120) throw error;
        await new Promise((done) => setTimeout(done, 250));
      }
    }
    execFileSync(process.execPath, [resolve(databaseRoot, "node_modules/prisma/build/index.js"), "migrate", "deploy"], {
      cwd: databaseRoot, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe",
    });
    db = createPrismaClient(url);
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    docker("rm", "-f", "-v", container);
  });

  it("refuses a period without calculations before calling the model", async () => {
    await expect(service().start(request).catch((error: unknown) => code(error))).resolves.toBe("NO_CANDIDATES");
    expect(sent).toEqual([]);
  });

  it("refuses without a key and refuses a priced model", async () => {
    await expect(service("").start(request).catch(code)).resolves.toBe("NOT_CONFIGURED");
    await expect(service().start({ ...request, model: "test/paid:free" }).catch(code)).resolves.toBe("MODEL_NOT_FREE");
  });

  it("stores the candidates and the model text", async () => {
    await seedJournalCandidate(db, { prefix: "ai", kickoff: new Date(Date.now() + 26 * 3_600_000) });
    chat = () => json({ choices: [{ message: { content: '{"summary":"Один вариант.","picks":[{"key":"c1","why":"Хозяева сильнее.","risks":"Мало данных."}]}' } }] });
    const reviews = service();
    await reviews.start(request);
    const done = await finished(reviews);
    expect(done).toMatchObject({ status: "DONE", model: MODEL, answer: { picks: [{ key: "c1", why: "Хозяева сильнее." }] } });
    expect(done.candidates).toHaveLength(1);
    expect(done.candidates[0]).toMatchObject({ kind: "VALUE", market: "ONE_X_TWO", selection: "HOME", decimalOdds: 2.4, experimentalProbability: null });
    expect(done.candidates[0]!.marketProbability).toBeGreaterThan(0);
    expect(sent.at(-1)).toContain('"max_price"');
    expect(sent.at(-1)).not.toContain("test-key");
  });

  it.each([
    ["a rate limit", () => json({ error: { code: 429 } }, 429), "RATE_LIMITED"],
    ["an error inside a 200", () => json({ error: { code: 502 } }), "PROVIDER_UNAVAILABLE"],
    ["prose instead of JSON", () => json({ choices: [{ message: { content: "не знаю" } }] }), "BAD_ANSWER"],
  ])("records %s", async (_name, response, errorCode) => {
    chat = response;
    const reviews = service();
    await reviews.start(request);
    expect(await finished(reviews)).toMatchObject({ status: "FAILED", errorCode });
  });

  it("compares a stored prediction with the latest result of the match", async () => {
    const reviews = service();
    const review = (await reviews.list()).reviews.find((entry) => entry.status === "DONE")!;
    const { fixtureId, key } = review.candidates[0]!;
    await expect(reviews.check(review.id)).resolves.toEqual({ checks: { [key]: { verdict: "PENDING", score: null } } });
    await db.fixtureExternalRef.create({ data: { fixtureId, provider: "football-data.org", externalId: "900001" } });
    await persistResults(db, [{
      provider: "football-data.org", externalId: "900001", homeScore: 2, awayScore: 1,
      kickoffUtc: new Date().toISOString(), capturedAt: new Date().toISOString(), sourceUpdatedAt: null,
      requestedWindow: { dateFrom: day(0), dateTo: day(3) },
      returnedCoverage: { earliestKickoffUtc: new Date().toISOString(), latestKickoffUtc: new Date().toISOString() },
      raw: { id: 900001 },
    } as never]);
    await expect(reviews.check(review.id)).resolves.toEqual({ checks: { [key]: { verdict: "HIT", score: "2:1" } } });
    await expect(reviews.score()).resolves.toMatchObject({ decided: 1, hit: 1, pending: 0 });
  });

  it("removes one prediction and then the review", async () => {
    const reviews = service();
    const before = (await reviews.list()).reviews;
    const review = before.find((entry) => entry.status === "DONE")!;
    await expect(reviews.removePick(review.id, "c99").catch(code)).resolves.toBe("NOT_FOUND");
    // The only prediction of the review: the empty review goes with it.
    expect((await reviews.removePick(review.id, review.candidates[0]!.key)).reviews.map((entry) => entry.id)).not.toContain(review.id);
    const next = (await reviews.list()).reviews[0]!;
    expect((await reviews.remove(next.id)).reviews).toHaveLength(before.length - 2);
    await expect(reviews.remove(next.id).catch(code)).resolves.toBe("NOT_FOUND");
    await expect(reviews.check("not-a-uuid").catch(code)).resolves.toBe("NOT_FOUND");
  });
});
