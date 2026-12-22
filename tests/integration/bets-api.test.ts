import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { BetsModule } from "../../apps/api/src/modules/bets/bets.module.js";

/** «Мои ставки» over HTTP on a disposable PostgreSQL container with the real migrations. */
const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const container = `bet-stats-bets-pg-${process.pid}`;
const CREDENTIAL = "test-only-operator-credential";
const headers = { "x-operator-credential": CREDENTIAL };
const id = "3f0c9a52-8a1e-4a8e-9a3b-1f2d3c4b5a69";
const create = { action: "create", id, placedOn: "2026-12-13", selection: "П1", odds: "2.5", stake: "100" };

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const previous = { url: process.env.DATABASE_URL, credential: process.env.OPERATOR_CREDENTIAL };

describe("bets API on PostgreSQL", () => {
  let db: PrismaClient;
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  let origin: string;

  const write = async (params: Record<string, string>) => fetch(`${origin}/internal/bets?${new URLSearchParams(params)}`, { method: "POST", headers });
  const bets = async (response: Response) => ((await response.json()) as { bets: Record<string, unknown>[] }).bets;

  beforeAll(async () => {
    docker("run", "-d", "--name", container, "-e", "POSTGRES_PASSWORD=bets_test", "-p", "127.0.0.1::5432", "postgres:18.6-alpine");
    const port = docker("port", container, "5432/tcp").split(":").at(-1)!;
    const url = `postgresql://postgres:bets_test@127.0.0.1:${port}/postgres`;
    for (let attempt = 0; ; attempt += 1) {
      try {
        // -h forces TCP: the temporary server of the init phase listens only on the socket.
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
    process.env.DATABASE_URL = url;
    process.env.OPERATOR_CREDENTIAL = CREDENTIAL;
    db = createPrismaClient(url);
    app = await NestFactory.create(BetsModule, { logger: false });
    await app.listen(0, "127.0.0.1");
    origin = await app.getUrl();
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    process.env.DATABASE_URL = previous.url;
    process.env.OPERATOR_CREDENTIAL = previous.credential;
    docker("rm", "-f", "-v", container);
  });

  it("hides the history without the operator credential", async () => {
    expect((await fetch(`${origin}/internal/bets`)).status).toBe(404);
  });

  it("creates once, settles, updates and deletes", async () => {
    expect((await write(create)).status).toBe(200);
    expect(await bets(await write({ ...create, stake: "999" }))).toEqual([
      { id, placedOn: "2026-12-13", selection: "П1", odds: "2.500", stake: "100.00", currency: "PLN", status: "PENDING", payout: null, closingOdds: null },
    ]);
    expect(await bets(await write({ action: "settle", id, status: "WON", payout: "220" }))).toMatchObject([{ status: "WON", payout: "220.00" }]);
    expect(await bets(await write({ ...create, action: "update", stake: "80" }))).toMatchObject([{ stake: "80.00", status: "WON", payout: "220.00" }]);
    expect(await bets(await write({ action: "settle", id, status: "LOST" }))).toMatchObject([{ status: "LOST", payout: null }]);
    expect(await bets(await write({ action: "delete", id }))).toEqual([]);
    expect((await write({ action: "delete", id })).status).toBe(200);
  });

  it("records a cash out, changes it and takes it back", async () => {
    await write(create);
    expect(await bets(await write({ action: "settle", id, status: "CASHOUT", payout: "60" }))).toMatchObject([{ status: "CASHOUT", payout: "60.00" }]);
    expect(await bets(await write({ action: "settle", id, status: "CASHOUT", payout: "135,5" }))).toMatchObject([{ status: "CASHOUT", payout: "135.50" }]);
    expect(await bets(await write({ action: "settle", id, status: "PENDING" }))).toMatchObject([{ status: "PENDING", payout: null }]);
    await write({ action: "delete", id });
  });

  it("keeps the last odds through a settlement and an edit, and clears them", async () => {
    await write(create);
    expect(await bets(await write({ action: "closing", id, closingOdds: "2,3" }))).toMatchObject([{ closingOdds: "2.300", status: "PENDING" }]);
    await write({ action: "settle", id, status: "LOST" });
    expect(await bets(await write({ ...create, action: "update", stake: "80" }))).toMatchObject([{ closingOdds: "2.300", stake: "80.00", status: "LOST" }]);
    expect(await bets(await write({ action: "closing", id, closingOdds: "" }))).toMatchObject([{ closingOdds: null, status: "LOST" }]);
    await write({ action: "delete", id });
    expect((await write({ action: "closing", id, closingOdds: "2" })).status).toBe(404);
  });

  it("answers typed errors", async () => {
    expect((await write({ action: "settle", id, status: "LOST" })).status).toBe(404);
    expect((await write({ ...create, stake: "0" })).status).toBe(400);
  });

  it("is protected by database checks too", async () => {
    await expect(db.bet.create({ data: { id, placedOn: new Date("2026-12-13"), odds: "2", stake: "10", status: "WON" } })).rejects.toThrow();
    await expect(db.bet.create({ data: { id, placedOn: new Date("2026-12-13"), odds: "2", stake: "10", status: "CASHOUT" } })).rejects.toThrow();
    await expect(db.bet.create({ data: { id, placedOn: new Date("2026-12-13"), odds: "2", stake: "10", status: "LOST", payout: "5" } })).rejects.toThrow();
  });
});
