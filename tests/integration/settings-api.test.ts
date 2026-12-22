import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, isExperimentalModelSwitchedOff, readSettingsEnv, type PrismaClient } from "@bet-stats/database";
import { NestFactory } from "../../apps/api/node_modules/@nestjs/core/index.js";
import { SettingsModule } from "../../apps/api/src/modules/settings/settings.module.js";

/** The settings page over HTTP on a disposable PostgreSQL container with the real migrations. */
const databaseRoot = resolve(import.meta.dirname, "../../packages/database");
const container = `bet-stats-settings-pg-${process.pid}`;
const CREDENTIAL = "test-only-operator-credential";
const headers = { "x-operator-credential": CREDENTIAL };
type View = { settings: { key: string; value: string; source: string }[]; keys: Record<string, unknown> };

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const previous = { url: process.env.DATABASE_URL, credential: process.env.OPERATOR_CREDENTIAL };

describe("settings API on PostgreSQL", () => {
  let db: PrismaClient;
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  let origin: string;

  const write = async (params: Record<string, string>) => fetch(`${origin}/internal/settings?${new URLSearchParams(params)}`, { method: "POST", headers });
  const setting = async (response: Response, key: string) => ((await response.json()) as View).settings.find((entry) => entry.key === key);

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
    app = await NestFactory.create(SettingsModule, { logger: false });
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

  it("hides the settings without the operator credential", async () => {
    expect((await fetch(`${origin}/internal/settings`)).status).toBe(404);
    expect((await fetch(`${origin}/internal/settings?action=reset&key=DISPLAY_TIME_ZONE`, { method: "POST" })).status).toBe(404);
  });

  it("overrides the environment, changes again and goes back", async () => {
    const key = "FORECAST_MODEL_VERSION";
    const env = { FORECAST_MODEL_VERSION: "poisson-ensemble-v1" };
    expect(await readSettingsEnv(db, env)).toEqual(env);
    expect(await setting(await write({ action: "set", key, value: "dixon-coles-ensemble-v1" }), key)).toMatchObject({ value: "dixon-coles-ensemble-v1", source: "SITE" });
    expect(await setting(await write({ action: "set", key, value: "dixon-coles-ensemble-v2" }), key)).toMatchObject({ value: "dixon-coles-ensemble-v2" });
    expect(await readSettingsEnv(db, env)).toEqual({ FORECAST_MODEL_VERSION: "dixon-coles-ensemble-v2" });
    expect((await setting(await write({ action: "reset", key }), key))?.source).not.toBe("SITE");
    expect(await readSettingsEnv(db, env)).toEqual(env);
    expect((await write({ action: "reset", key })).status).toBe(200);
  });

  it("publishes only the time zone without the credential", async () => {
    await write({ action: "set", key: "DISPLAY_TIME_ZONE", value: "Asia/Tbilisi" });
    expect(await (await fetch(`${origin}/display-settings`)).json()).toEqual({ timeZone: "Asia/Tbilisi" });
  });

  it("hides the experimental model only after an explicit off", async () => {
    const key = "STRENGTH_FORECASTS_ENABLED";
    expect(await isExperimentalModelSwitchedOff(db)).toBe(false);
    await write({ action: "set", key, value: "false" });
    expect(await isExperimentalModelSwitchedOff(db)).toBe(true);
    await write({ action: "reset", key });
    expect(await isExperimentalModelSwitchedOff(db)).toBe(false);
  });

  it("answers a typed error, stores nothing unknown and shows no key", async () => {
    const refused = await write({ action: "set", key: "OPENROUTER_API_KEY", value: "x" });
    expect([refused.status, await refused.json()]).toEqual([400, expect.objectContaining({ code: "INVALID_SETTING" })]);
    expect(await db.operatorSetting.count({ where: { key: "OPENROUTER_API_KEY" } })).toBe(0);
    const view = (await (await fetch(`${origin}/internal/settings`, { headers })).json()) as View;
    for (const value of Object.values(view.keys)) expect(typeof value).toBe("boolean");
  });
});
