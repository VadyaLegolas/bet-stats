import { spawn, type ChildProcess } from "node:child_process";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer as createNetServer } from "node:net";
import { resolve } from "node:path";

import { expect, test, type Page, type Response } from "@playwright/test";

import { createPrismaClient } from "../../packages/database/src/index.js";
import type { JournalChain, JournalMutationResult, JournalResponse, JournalSeries, JournalStakeMode } from "../../packages/domain/src/index.js";
import { seedJournalCandidate, type JournalCandidate } from "../helpers/journal-seed.js";
import { readLiveReleaseState } from "./live-release-stack.js";

/*
 * Phase 16, plan 16-07: the journal on the real stack. PostgreSQL, Nest and the production Next build come from the release
 * stack, and the operator gateway runs as its own process in front of the web app, so every browser action travels
 * Basic authentication, the signature and the same-origin check.
 *
 * The two Playwright projects run one after another against one database and the two journal series are shared. No
 * expectation names an absolute value of a shared figure (counts, bankroll, Kelly stake, number of points or rows): each is
 * compared with an answer of GET /internal-api/journal read by the test itself, and rows are looked up inside the chain of
 * the test's own match. Rows are only ever added: receipts and journal rows are never updated or deleted.
 */

const OPERATOR_USERNAME = "phase-16-operator";
const OPERATOR_PASSWORD = "phase-16-operator-e2e-password";
const OPERATOR_SUBJECT = "release-operator";
const SIGNING_SECRET = "phase-06-operations-signing-secret-32-bytes";
const BASIC = `Basic ${Buffer.from(`${OPERATOR_USERNAME}:${OPERATOR_PASSWORD}`).toString("base64")}`;

const SIMULATION_NOTICE = "Симуляция: реальные ставки не делаются и деньги не участвуют.";
const RISK_DISCLOSURE = "Вероятности — это оценки, а не гарантии. Вы можете потерять деньги при ставках.";
const SUBMIT = "Записать сделку в симуляцию";
const SAME_ORIGIN_TEXT = "Запрос отклонён проверкой источника. Откройте журнал по адресу операторского шлюза и повторите действие в этой вкладке.";

const HOUR = 3_600_000;
/* Names without a single break opportunity and a price with a long fraction: the page must carry both whole. */
const LONG_HOME = "Borussiamoenchengladbachunterhachingeintrachtfrankfurtleverkusen";
const LONG_AWAY = "Wolverhamptonwanderersbrightonhovealbionnottinghamforestunited";
/* 20 fraction digits is the longest scale the odds contract accepts. */
const LONG_ODDS = "2.41234567890123456789";

type Database = ReturnType<typeof createPrismaClient>;

let gatewayProcess: ChildProcess | undefined;
let gatewayOrigin = "";
let database: Database | undefined;
/** The match of the «gateway:» group. */
let tradedMatch: JournalCandidate;
/** The match of the «backstop:» group: it gets a result during that group. */
let settledMatch: JournalCandidate;

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createNetServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => (port ? resolvePort(port) : reject(new Error("EPHEMERAL_PORT_UNAVAILABLE"))));
    });
  });
}

async function waitForGateway(origin: string): Promise<void> {
  // An unauthenticated probe of the journal must yield the Basic challenge; connection failures retry until the process binds.
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${origin}/internal/journal`);
      if (response.status === 401) return;
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error("OPERATOR_GATEWAY_NOT_READY");
}

test.use({ httpCredentials: { username: OPERATOR_USERNAME, password: OPERATOR_PASSWORD } });

test.beforeAll(async ({}, testInfo) => {
  const { webOrigin, databaseUrl } = readLiveReleaseState();
  const port = await freePort();
  gatewayOrigin = `http://127.0.0.1:${port}`;
  const diagnostics: string[] = [];
  gatewayProcess = spawn(process.execPath, [resolve("infra/operator-gateway/server.mjs")], {
    env: {
      ...process.env,
      GATEWAY_PORT: String(port),
      WEB_ORIGIN: webOrigin,
      OPERATOR_BASIC_USERNAME: OPERATOR_USERNAME,
      OPERATOR_BASIC_PASSWORD: OPERATOR_PASSWORD,
      OPERATOR_SUBJECT: OPERATOR_SUBJECT,
      OPERATOR_PROXY_SIGNING_SECRET: SIGNING_SECRET,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  gatewayProcess.stderr?.on("data", (chunk) => diagnostics.push(String(chunk).slice(-2000)));
  gatewayProcess.once("exit", (code) => diagnostics.push(`gateway exited with code ${code ?? "null"}`));
  try {
    await waitForGateway(gatewayOrigin);
  } catch (error) {
    throw new Error(`OPERATOR_GATEWAY_STARTUP_FAILED: ${diagnostics.join("")}`, { cause: error });
  }

  database = createPrismaClient(databaseUrl);
  const run = `${testInfo.project.name}-${process.pid}-${Date.now()}`;
  const seedMatch = (group: string) => seedJournalCandidate(database!, {
    prefix: `jgw-${group}-${run}`,
    // Two hours ahead: recordable now, and early enough to be settled inside the same test run.
    kickoff: new Date(Date.now() + 2 * HOUR),
    homeName: `${LONG_HOME}${group}`,
    awayName: `${LONG_AWAY}${group}`,
    decimalOdds: LONG_ODDS,
  });
  tradedMatch = await seedMatch("traded");
  settledMatch = await seedMatch("settled");
});

test.afterAll(async () => {
  await database?.$disconnect();
  database = undefined;
  const pid = gatewayProcess?.pid;
  gatewayProcess = undefined;
  if (!pid) return;
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(pid, "SIGTERM");
  } catch {}
});

async function openJournal(page: Page, candidate?: JournalCandidate): Promise<void> {
  const search = candidate ? `?receipt=${candidate.receiptId}` : "";
  await page.goto(`${gatewayOrigin}/internal/journal${search}`);
  await expect(page.getByRole("heading", { level: 1, name: "Журнал симуляции" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Новая запись" })).toBeVisible();
}

/** The same read the page makes, through the gateway, from the page's own origin. */
async function readJournal(page: Page): Promise<JournalResponse> {
  const answer = await page.evaluate(async () => {
    const response = await fetch("/internal-api/journal", { cache: "no-store" });
    return { status: response.status, body: (await response.json()) as unknown };
  });
  expect(answer.status).toBe(200);
  return answer.body as JournalResponse;
}

function seriesOf(journal: JournalResponse, mode: JournalStakeMode): JournalSeries {
  const series = journal.series.find((entry) => entry.stakeMode === mode);
  expect(series, `the answer carries the ${mode} series`).toBeDefined();
  return series!;
}

/** The only correction chain of the test's own match. */
function ownChain(journal: JournalResponse, candidate: JournalCandidate): JournalChain {
  const chains = journal.chains.filter((chain) => chain.fixtureId === candidate.seed.fixtureId);
  expect(chains).toHaveLength(1);
  return chains[0]!;
}

const chainCard = (page: Page, candidate: JournalCandidate) =>
  page.locator("li.journal-chain").filter({ has: page.locator(`h3 a[href="/fixtures/${candidate.seed.fixtureId}"]`) });

const tradeWrite = (page: Page): Promise<Response> => page.waitForResponse((response) =>
  new URL(response.url()).pathname === "/internal-api/journal/trades" && response.request().method() === "POST" && response.status() !== 401);

async function countTrades(filter: { readonly receiptId?: string; readonly fixtureId?: string } = {}): Promise<number> {
  const rows = await database!.$queryRawUnsafe<Array<{ count: number }>>(
    `SELECT count(*)::int AS count FROM "PaperTrade" WHERE ($1::text IS NULL OR "valueReceiptId" = $1) AND ($2::text IS NULL OR "fixtureId" = $2)`,
    filter.receiptId ?? null, filter.fixtureId ?? null,
  );
  return rows[0]!.count;
}

/** A POST with exactly the given headers: a browser or `fetch` would not let a test choose Origin and Sec-Fetch-Site freely. */
function rawPost(url: string, headers: Record<string, string>): Promise<{ status: number; body: unknown }> {
  return new Promise((resolveAnswer, reject) => {
    const request = httpRequest(url, { method: "POST", headers }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => { text += chunk; });
      response.on("end", () => {
        try {
          resolveAnswer({ status: response.statusCode ?? 0, body: JSON.parse(text) as unknown });
        } catch (error) {
          reject(error);
        }
      });
    });
    request.once("error", reject);
    request.end();
  });
}

const recordPath = (candidate: JournalCandidate) =>
  `/internal-api/journal/trades?${new URLSearchParams({ action: "RECORD", valueReceiptId: candidate.receiptId, stakeMode: "FLAT" })}`;

test("gateway: the operator records a trade, repeats it, changes the stake mode and cancels", async ({ page }) => {
  const card = chainCard(page, tradedMatch);
  const panel = page.locator("#journal-correction-panel");

  await openJournal(page, tradedMatch);
  await expect(page.getByText(SIMULATION_NOTICE, { exact: true })).toBeVisible();
  await expect(page.getByText(RISK_DISCLOSURE)).toBeVisible();
  const select = page.locator("main select");
  await expect(select).toHaveValue(tradedMatch.receiptId);
  await expect(select).toBeFocused();
  const before = await readJournal(page);
  expect(before.chains.filter((chain) => chain.fixtureId === tradedMatch.seed.fixtureId)).toEqual([]);

  const recorded = tradeWrite(page);
  await page.getByRole("button", { name: SUBMIT }).click();
  const recordResponse = await recorded;
  expect(recordResponse.status()).toBe(201);
  // The command travels in the query only (D-01).
  expect(recordResponse.request().postData()).toBeNull();
  const record = (await recordResponse.json()) as JournalMutationResult;
  expect(record).toMatchObject({ created: true, action: "RECORD", stakeMode: "FLAT" });
  await expect(page.getByRole("status").getByText("Сделка записана в симуляцию.", { exact: true })).toBeFocused();
  await expect(card.locator("li.journal-row")).toHaveCount(1);

  const afterRecord = await readJournal(page);
  expect(ownChain(afterRecord, tradedMatch).rows.map((row) => [row.tradeId, row.status, row.stakeMode])).toEqual([[record.tradeId, "PENDING", "FLAT"]]);
  expect(seriesOf(afterRecord, "FLAT").counts.pending).toBe(seriesOf(before, "FLAT").counts.pending + 1);

  // The same command again, from the page itself: the stored row answers and no second row appears (D-07).
  const repeat = await page.evaluate(async (url) => {
    const response = await fetch(url, { method: "POST", cache: "no-store" });
    return { status: response.status, body: (await response.json()) as unknown };
  }, recordResponse.request().url());
  expect(repeat.status).toBe(200);
  expect(repeat.body).toMatchObject({ created: false, tradeId: record.tradeId });
  const afterRepeat = await readJournal(page);
  expect(afterRepeat.chains.flatMap((chain) => chain.rows).filter((row) => row.receiptId === tradedMatch.receiptId)).toHaveLength(1);
  expect(await countTrades({ receiptId: tradedMatch.receiptId })).toBe(1);

  // Fixed stake to quarter Kelly, with a reason (D-21).
  await card.getByRole("button", { name: "Изменить режим ставки" }).click();
  await expect(panel.getByRole("heading", { name: "Изменение режима ставки" })).toBeFocused();
  await panel.getByRole("radio", { name: "Дробный Келли ¼" }).check();
  await panel.getByRole("radio", { name: "ошибка ввода" }).check();
  const changed = tradeWrite(page);
  await panel.getByRole("button", { name: "Подтвердить новый режим" }).click();
  const changeResponse = await changed;
  expect(changeResponse.status()).toBe(201);
  expect(await changeResponse.json()).toMatchObject({ created: true, action: "RECORD", stakeMode: "KELLY" });
  await expect(card.getByText("Новый режим записан: действует новая запись.", { exact: true })).toBeFocused();
  await expect(panel).toHaveCount(0);
  await expect(card.locator("li.journal-row")).toHaveCount(2);

  // Cancel the replacement, with a reason.
  await card.getByRole("button", { name: "Отменить сделку" }).click();
  await expect(panel.getByRole("heading", { name: "Отмена сделки" })).toBeFocused();
  await panel.getByRole("radio", { name: "передумал" }).check();
  const cancelled = tradeWrite(page);
  await panel.getByRole("button", { name: "Подтвердить отмену сделки" }).click();
  const cancelResponse = await cancelled;
  expect(cancelResponse.status()).toBe(201);
  expect(await cancelResponse.json()).toMatchObject({ created: true, action: "CANCEL", stakeUnits: null });
  await expect(card.getByText("Отмена записана. Сделка не входит в статистику.", { exact: true })).toBeFocused();

  // The whole chain stays visible, oldest first (D-22).
  const rows = card.locator("li.journal-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator(".state-chip").first()).toHaveText("Заменена");
  await expect(rows.nth(1).locator(".state-chip").first()).toHaveText("Отменена оператором");
  await expect(rows.nth(1).getByText("Причина: ошибка ввода", { exact: true })).toBeVisible();
  await expect(rows.nth(1).getByText("Причина отмены: передумал", { exact: true })).toBeVisible();
  await expect(rows.nth(2).locator(".state-chip").first()).toHaveText("Запись об отмене");
  await expect(rows.nth(2).getByText("Причина: передумал", { exact: true })).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(0);

  const final = await readJournal(page);
  expect(ownChain(final, tradedMatch).rows.map((row) => row.status)).toEqual(["REPLACED", "CANCELLED", "CANCEL_RECORD"]);
  expect(seriesOf(final, "FLAT").counts.pending).toBe(seriesOf(before, "FLAT").counts.pending);
  expect(seriesOf(final, "KELLY").counts.pending).toBe(seriesOf(before, "KELLY").counts.pending);
  expect(seriesOf(final, "KELLY").counts.cancelled).toBe(seriesOf(before, "KELLY").counts.cancelled + 1);
  expect(await countTrades({ fixtureId: tradedMatch.seed.fixtureId })).toBe(3);
});

test("gateway: another origin is refused with 403 and an unsigned or anonymous request never reaches the journal", async ({ page }) => {
  const { webOrigin } = readLiveReleaseState();
  // The browser holds working Basic credentials for the gateway before it visits the foreign page.
  await openJournal(page);
  const rowsBefore = await countTrades();
  const action = `${gatewayOrigin}${recordPath(tradedMatch)}`;

  // A real page of another origin submitting a real form (D-03, T-16-27).
  const foreign = createHttpServer((_incoming, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><meta charset="utf-8"><title>foreign</title><form method="post" action="${action.replaceAll("&", "&amp;")}"><button type="submit">Submit</button></form>`);
  });
  await new Promise<void>((resolveListen) => foreign.listen(0, "127.0.0.1", resolveListen));
  try {
    const address = foreign.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const foreignOrigin = `http://localhost:${port}`;
    await page.goto(foreignOrigin);
    const answered = tradeWrite(page);
    await page.getByRole("button", { name: "Submit" }).click();
    const response = await answered;
    // 403 and not 401: the gateway accepted the operator credentials, the same-origin check refused the write.
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ code: "SAME_ORIGIN_REQUIRED" });
    expect(await response.request().allHeaders()).toMatchObject({ origin: foreignOrigin, "sec-fetch-site": "cross-site" });
  } finally {
    foreign.closeAllConnections();
    await new Promise<void>((resolveClose) => foreign.close(() => resolveClose()));
  }

  for (const [name, headers] of [
    ["a foreign Origin", { authorization: BASIC, origin: "http://evil.example" }],
    ["no Origin", { authorization: BASIC }],
    ["Sec-Fetch-Site cross-site", { authorization: BASIC, origin: gatewayOrigin, "sec-fetch-site": "cross-site" }],
  ] as const) {
    expect(await rawPost(action, headers), name).toEqual({ status: 403, body: { code: "SAME_ORIGIN_REQUIRED" } });
  }
  // The web app itself, without the gateway signature: the uniform 404.
  expect(await rawPost(`${webOrigin}${recordPath(tradedMatch)}`, { authorization: BASIC, origin: webOrigin })).toEqual({ status: 404, body: { message: "Not found" } });
  // The gateway without credentials.
  expect(await rawPost(action, { origin: gatewayOrigin })).toEqual({ status: 401, body: { message: "Authentication required" } });
  expect(await countTrades()).toBe(rowsBefore);
});

test("gateway: a 403 answer to the page is shown in Russian without the raw code", async ({ page }) => {
  await page.route("**/internal-api/journal/trades?*", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ code: "SAME_ORIGIN_REQUIRED" }) })
      : route.continue());
  await openJournal(page, tradedMatch);
  const rowsBefore = await countTrades();
  const refused = tradeWrite(page);
  await page.getByRole("button", { name: SUBMIT }).click();
  expect((await refused).status()).toBe(403);
  await expect(page.getByRole("alert").filter({ hasText: SAME_ORIGIN_TEXT })).toHaveText(SAME_ORIGIN_TEXT);
  await expect(page.getByRole("main")).not.toContainText("SAME_ORIGIN_REQUIRED");
  await expect(page.getByRole("button", { name: SUBMIT })).toBeEnabled();
  expect(await countTrades()).toBe(rowsBefore);
});
