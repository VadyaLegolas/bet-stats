import { spawn, type ChildProcess } from "node:child_process";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer as createNetServer } from "node:net";
import { resolve } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Response, type Route } from "@playwright/test";

import { createPrismaClient } from "../../packages/database/src/index.js";
import type { JournalChain, JournalMutationResult, JournalResponse, JournalSeries, JournalStakeMode } from "../../packages/domain/src/index.js";
import { insertPaperTradeRow, recordResultAndSettle, seedJournalCandidate, type JournalCandidate } from "../helpers/journal-seed.js";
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
const SCHEDULE_VOIDED_NOTE = "Матч не сыгран в течение 48 часов после записанного начала: сделка аннулирована по расписанию и не входит в кривые и знаменатели.";
const RELEASE_NOTE = "Запись ещё занимает слот своего режима. Отмена освободит его, но новую запись по этому матчу приложение примет, только если новая дата была известна системе до прежнего времени начала.";
const RELEASE_CANCEL_TEXT = "Отмена добавит новую запись. Прежняя запись останется в истории с пометкой и не войдёт в статистику. Отменить отмену нельзя: новую запись по этому матчу приложение примет, только если новая дата была известна системе до прежнего времени начала.";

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

test("gateway: another page cannot frame the journal", async ({ page }, testInfo) => {
  const CONTROL_TEXT = "Контрольный фрейм загружен";
  const journalUrl = `${gatewayOrigin}/internal/journal`;
  // Next may open the protected page through this path, which the gateway classifies as public (P-05).
  const encodedUrl = `${gatewayOrigin}/internal/%6Aournal`;
  // The browser holds working Basic credentials for the gateway before it visits the foreign page.
  await openJournal(page);

  // Another origin of the same site (another port of the same host, D-03): the SameSite=Lax cookie does not stop its frames.
  const foreign = createHttpServer((incoming, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(incoming.url === "/control"
      ? `<!doctype html><meta charset="utf-8"><title>control</title><p>${CONTROL_TEXT}</p>`
      : `<!doctype html><meta charset="utf-8"><title>foreign</title><iframe name="control" src="/control"></iframe><iframe name="journal" src="${journalUrl}"></iframe><iframe name="encoded" src="${encodedUrl}"></iframe>`);
  });
  await new Promise<void>((resolveListen) => foreign.listen(0, "127.0.0.1", resolveListen));
  try {
    const address = foreign.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    await page.goto(`http://127.0.0.1:${port}/`);
    // Positive control: this browser does load frames on this page.
    await expect(page.frameLocator('iframe[name="control"]').getByText(CONTROL_TEXT, { exact: true })).toBeVisible();

    for (const name of ["journal", "encoded"]) {
      const selector = `iframe[name="${name}"]`;
      // A refused frame ends on the error page of the browser, never on the document of the application.
      await expect.poll(async () => (await (await page.locator(selector).elementHandle())?.contentFrame())?.url() ?? "", { message: `${name} frame is refused` })
        .toMatch(/^chrome-error:/);
      await expect(page.frameLocator(selector).getByRole("heading", { name: "Журнал симуляции" }), `${name} frame`).toHaveCount(0);
    }
  } finally {
    foreign.closeAllConnections();
    await new Promise<void>((resolveClose) => foreign.close(() => resolveClose()));
  }

  const journal = await page.request.get(journalUrl, { headers: { authorization: BASIC } });
  expect(journal.status()).toBe(200);
  expect(journal.headers()["x-frame-options"]).toBe("DENY");
  expect(journal.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  const encoded = await page.request.get(encodedUrl, { headers: { authorization: BASIC } });
  // Recorded, not asserted: how this path is classified and routed is not part of the framing contract.
  testInfo.annotations.push({ type: "encoded-journal-status", description: String(encoded.status()) });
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

test("gateway: a trade voided by the schedule explains itself and its slot", async ({ page }, testInfo) => {
  const DAY = 24 * HOUR;
  const candidate = await seedJournalCandidate(database!, {
    prefix: `jgw-void-${testInfo.project.name}-${process.pid}-${Date.now()}`,
    kickoff: new Date(Date.now() + 2 * HOUR),
  });
  const { fixtureId, prefix } = candidate.seed;
  const tradeId = `${prefix}-trade`;
  // Inserted directly: the service stamps the current kickoff, and the match of this trade was due five days ago.
  await insertPaperTradeRow(database!, {
    id: tradeId,
    fixtureId,
    valueReceiptId: candidate.receiptId,
    receipt: {
      valueReceiptId: candidate.receiptId, action: "RECORD", stakeMode: "FLAT", stakeUnits: "1",
      kickoffAtRecord: new Date(Date.now() - 5 * DAY).toISOString(),
    },
  });
  // The match moves seven days ahead. kickoffUtc is a timestamp without time zone: store the UTC wall clock explicitly.
  await database!.$executeRawUnsafe(
    `UPDATE "Fixture" SET "kickoffUtc"=($2::timestamptz AT TIME ZONE 'UTC') WHERE id=$1`, fixtureId, new Date(Date.now() + 7 * DAY).toISOString(),
  );

  const card = chainCard(page, candidate);
  const panel = page.locator("#journal-correction-panel");

  await openJournal(page);
  const voided = await readJournal(page);
  expect(voided.policy).toMatchObject({ scheduleVoidVersion: "schedule-void-v1", scheduleVoidWindowHours: 48 });
  expect(ownChain(voided, candidate).rows.map((row) => [row.tradeId, row.status, row.voidReason, row.releasable, row.correctable]))
    .toEqual([[tradeId, "VOIDED", "SCHEDULE", true, false]]);
  await expect(card.locator("li.journal-row .state-chip").first()).toHaveText("Аннулирована");
  await expect(card.getByText(SCHEDULE_VOIDED_NOTE, { exact: true })).toBeVisible();
  await expect(card.getByText(RELEASE_NOTE, { exact: true })).toBeVisible();

  // A releasable record takes a cancel and nothing else (D-21).
  await expect(card.getByRole("button", { name: "Изменить режим ставки" })).toHaveCount(0);
  await expect(card.getByRole("button")).toHaveCount(1);
  await card.getByRole("button", { name: "Отменить сделку" }).click();
  await expect(panel.getByRole("heading", { name: "Отмена сделки" })).toBeFocused();
  await expect(panel.getByText(RELEASE_CANCEL_TEXT, { exact: true })).toBeVisible();
  await panel.getByRole("radio", { name: "передумал" }).check();
  const cancelled = tradeWrite(page);
  await panel.getByRole("button", { name: "Подтвердить отмену сделки" }).click();
  const cancelResponse = await cancelled;
  expect(cancelResponse.status()).toBe(201);
  expect(await cancelResponse.json()).toMatchObject({ created: true, action: "CANCEL", stakeUnits: null });
  await expect(card.getByText("Отмена записана. Сделка не входит в статистику.", { exact: true })).toBeFocused();
  await expect(panel).toHaveCount(0);
  await expect(card.locator("li.journal-row .state-chip").first()).toHaveText("Отменена оператором");
  await expect(card.getByText(RELEASE_NOTE, { exact: true })).toHaveCount(0);
  await expect(card.getByRole("button")).toHaveCount(0);

  const released = await readJournal(page);
  expect(ownChain(released, candidate).rows.map((row) => [row.status, row.releasable])).toEqual([["CANCELLED", false], ["CANCEL_RECORD", false]]);
  expect(await countTrades({ fixtureId })).toBe(2);
});

/** Every control that writes or shapes a write: the entry form, the open correction panel and the buttons of the chains. */
const MUTATION_CONTROLS = "main form :is(button, select, input), li.journal-chain button";

const mutationStates = (page: Page) => page.locator(MUTATION_CONTROLS).evaluateAll((elements) => elements.map((element) => {
  const control = element as HTMLInputElement;
  const owner = control.closest("li.journal-chain")?.querySelector("h3 a")?.getAttribute("href") ?? "form";
  return { key: `${owner} ${control.tagName} ${control.name}=${control.value} ${control.id}`, disabled: control.matches(":disabled") };
}));

const enabledMutations = async (page: Page) => (await mutationStates(page)).filter((state) => !state.disabled).map((state) => state.key);

/** Holds the next matching requests until `release`, then lets `answer` finish them. */
async function holdRequests(page: Page, pathname: string, method: "GET" | "POST", answer: (route: Route) => Promise<void> = (route) => route.continue()) {
  let release!: () => void;
  let arrive!: () => void;
  const released = new Promise<void>((resolveRelease) => { release = resolveRelease; });
  const arrived = new Promise<void>((resolveArrive) => { arrive = resolveArrive; });
  const matches = (url: URL) => url.pathname === pathname;
  const handler = async (route: Route) => {
    if (route.request().method() !== method) return route.fallback();
    arrive();
    await released;
    await answer(route);
  };
  await page.route(matches, handler);
  return { arrived, release, remove: () => page.unroute(matches, handler) };
}

test("gateway: every write control stays disabled until a delayed write is answered", async ({ page }, testInfo) => {
  const run = `${testInfo.project.name}-${process.pid}-${Date.now()}`;
  const seed = (group: string) => seedJournalCandidate(database!, { prefix: `jgw-${group}-${run}`, kickoff: new Date(Date.now() + 2 * HOUR) });
  const corrected = await seed("slow-corrected");
  const entered = await seed("slow-entered");
  const card = chainCard(page, corrected);
  const panel = page.locator("#journal-correction-panel");
  const refresh = page.getByRole("button", { name: /Обновить журнал|Обновление…/ });
  const submit = page.locator('section[aria-labelledby="journal-new-heading"] button[type="submit"]');
  const confirm = panel.locator('button[type="submit"]');
  const network = (route: Route) => route.abort("connectionfailed");
  const refusal = (route: Route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ code: "SLOT_OCCUPIED" }) });
  const UNANSWERED = /^Ответ не получен\./;
  const OCCUPIED = /уже есть действующая сделка/;

  // One real trade gives the page a chain with correction buttons next to the entry form of the second match.
  await openJournal(page, corrected);
  const first = tradeWrite(page);
  await submit.click();
  expect((await first).status()).toBe(201);
  await openJournal(page, entered);
  await card.getByRole("button", { name: "Отменить сделку" }).click();
  await panel.getByRole("radio", { name: "передумал" }).check();

  /** Sends one write with a held answer; with `reload`, the read that follows the answer is held too. */
  async function delayedWrite(button: Locator, answer: ((route: Route) => Promise<void>) | undefined, reload: boolean): Promise<void> {
    const write = await holdRequests(page, "/internal-api/journal/trades", "POST", answer);
    const read = reload ? await holdRequests(page, "/internal-api/journal", "GET") : null;
    await button.click();
    await write.arrived;
    await expect(button).toHaveText("Запись…");
    expect(await enabledMutations(page), "while the write is unanswered").toEqual([]);
    // The assertion above is not vacuous: the form, the panel and the chain buttons are all on the page.
    const keys = (await mutationStates(page)).map((state) => state.key);
    expect(keys.some((key) => key.startsWith("form SELECT"))).toBe(true);
    expect(keys.some((key) => key.includes(corrected.seed.fixtureId))).toBe(true);
    write.release();
    if (read !== null) {
      await read.arrived;
      await expect(refresh).toBeDisabled();
      expect(await enabledMutations(page), "while the read after the answer is unfinished").toEqual([]);
      read.release();
    }
    await expect(refresh).toBeEnabled();
    await expect(page.locator("main form button", { hasText: "Запись…" })).toHaveCount(0);
    await write.remove();
    await read?.remove();
  }

  for (const [path, button, message] of [
    ["new record", submit, page.locator('section[aria-labelledby="journal-new-heading"] [role="alert"]')],
    ["cancel", confirm, card.locator(':scope > [role="status"] [role="alert"]')],
  ] as const) {
    for (const [outcome, answer, reload, text] of [["network failure", network, false, UNANSWERED], ["refusal", refusal, true, OCCUPIED]] as const) {
      const before = await mutationStates(page);
      expect(before.filter((state) => !state.disabled).length, `${path}, ${outcome}: enabled before`).toBeGreaterThan(3);
      await delayedWrite(button, answer, reload);
      await expect(message, `${path}, ${outcome}`).toHaveText(text);
      await expect.poll(() => mutationStates(page), { message: `${path}, ${outcome}: restored` }).toEqual(before);
    }
  }
  expect(await countTrades({ fixtureId: corrected.seed.fixtureId })).toBe(1);
  expect(await countTrades({ fixtureId: entered.seed.fixtureId })).toBe(0);

  // Success of a new record: the fixed-stake slot of that match is now taken, everything else is usable again.
  await delayedWrite(submit, undefined, true);
  await expect(page.getByRole("status").getByText("Сделка записана в симуляцию.", { exact: true })).toBeFocused();
  await expect(page.locator("main select")).toBeEnabled();
  await expect(card.getByRole("button", { name: "Изменить режим ставки" })).toBeEnabled();
  await expect(card.getByRole("button", { name: "Отменить сделку" })).toBeEnabled();
  await expect(chainCard(page, entered).getByRole("button", { name: "Отменить сделку" })).toBeEnabled();

  // Success of a correction: the panel is still open with its reason; it closes and the rest is usable again.
  await expect(panel.getByRole("radio", { name: "передумал" })).toBeChecked();
  await delayedWrite(confirm, undefined, true);
  await expect(card.getByText("Отмена записана. Сделка не входит в статистику.", { exact: true })).toBeFocused();
  await expect(panel).toHaveCount(0);
  await expect(page.locator("main select")).toBeEnabled();
  await expect(chainCard(page, entered).getByRole("button", { name: "Отменить сделку" })).toBeEnabled();
  expect(await countTrades({ fixtureId: corrected.seed.fixtureId })).toBe(2);
  expect(await countTrades({ fixtureId: entered.seed.fixtureId })).toBe(1);
});

const WIDTHS = [320, 375, 768, 1440] as const;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return result.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target.join(" ")) }));
}

async function openAllDetails(page: Page): Promise<void> {
  await page.locator("main details").evaluateAll((elements) => { for (const element of elements) (element as HTMLDetailsElement).open = true; });
}

/** Moves the focus forward with the keyboard only, until the target holds it. */
async function tabTo(page: Page, target: Locator, limit = 25): Promise<void> {
  for (let step = 0; step < limit; step += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("KEYBOARD_TARGET_NOT_REACHED");
}

/** The next Tab stop is exactly the expected control. */
async function tabNext(page: Page, expected: Locator): Promise<void> {
  await page.keyboard.press("Tab");
  await expect(expected).toBeFocused();
}

/**
 * Nothing leaves the viewport: neither the document nor any box or text line of main. The content of the scrolling table
 * is the one permitted exception; the scrolling region itself is checked. A mobile browser widens its layout viewport
 * around overflowing content, so both widths of the document are compared with the requested width.
 */
async function expectContained(page: Page, width: number, step: string): Promise<void> {
  const root = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(root.client, `${step}: layout viewport`).toBeLessThanOrEqual(width);
  expect(root.scroll, `${step}: document width`).toBeLessThanOrEqual(width + 1);
  const offenders = await page.locator("main").evaluate((main, viewport) => {
    const found: string[] = [];
    const describe = (element: Element) => `${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""} «${(element.textContent ?? "").slice(0, 40)}»`;
    for (const element of main.querySelectorAll("*")) {
      if (element.closest(".sr-only") || element.closest(".journal-scroll table")) continue;
      const boxes = [element.getBoundingClientRect()];
      for (const node of element.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        boxes.push(...Array.from(range.getClientRects()));
      }
      if (boxes.some((box) => box.width > 0 && (box.left < -0.5 || box.right > viewport + 0.5))) found.push(describe(element));
    }
    return found;
  }, width);
  expect(offenders, `${step}: boxes outside the viewport`).toEqual([]);
}

/** 200 percent text: the journal sizes are in px, so every computed size is doubled, and the root size for rem spacing. */
async function doubleText(page: Page): Promise<void> {
  await page.evaluate(() => {
    const elements = [document.documentElement, ...document.querySelectorAll<HTMLElement>("main, main *")];
    const sizes = elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    elements.forEach((element, index) => { element.style.fontSize = `${sizes[index]! * 2}px`; });
  });
}

async function expectTargets(page: Page, step: string): Promise<void> {
  const result = await page.locator(".journal").evaluate((journal) => {
    const small: string[] = [];
    let checked = 0;
    for (const target of journal.querySelectorAll("a, button, summary, select, label.journal-choice")) {
      if (!target.checkVisibility()) continue;
      checked += 1;
      const height = target.getBoundingClientRect().height;
      if (height < 43.5) small.push(`${height.toFixed(1)}px «${(target.textContent ?? "").slice(0, 40)}»`);
    }
    return { checked, small };
  });
  // At least the refresh button, the receipt select, its links, the submit button and the table summary.
  expect(result.checked, `${step}: targets found`).toBeGreaterThan(8);
  expect(result.small, `${step}: targets below 44 px`).toEqual([]);
}

/** Every table region scrolls its own content from the keyboard. */
async function expectTableScrolls(page: Page, step: string): Promise<void> {
  const regions = page.locator("main .journal-scroll");
  const count = await regions.count();
  expect(count, `${step}: table regions`).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const region = regions.nth(index);
    const size = await region.evaluate((element) => { element.scrollLeft = 0; return { scroll: element.scrollWidth, client: element.clientWidth }; });
    expect(size.scroll, `${step}: the table is wider than its region`).toBeGreaterThan(size.client);
    await region.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => region.evaluate((element) => element.scrollLeft), { message: `${step}: the region scrolls` }).toBeGreaterThan(0);
  }
}

const flatSeries = (page: Page) => page.locator('section[aria-labelledby="journal-series-flat-heading"]');

test.describe("backstop: settled journal", () => {
  // The second test reads the settled series that the first one produces.
  test.describe.configure({ mode: "serial" });

  test("backstop: the correction panels work from the keyboard before the result, and the settled series shows it", async ({ page }) => {
    const card = chainCard(page, settledMatch);
    const panel = page.locator("#journal-correction-panel");
    const cancelTrigger = card.getByRole("button", { name: "Отменить сделку" });
    const modeTrigger = card.getByRole("button", { name: "Изменить режим ставки" });

    // Record a fixed-stake trade from the keyboard: the address preselects the receipt and focuses the select.
    await openJournal(page, settledMatch);
    await expect(page.locator("main select")).toBeFocused();
    await tabTo(page, page.getByRole("button", { name: SUBMIT }));
    const recorded = tradeWrite(page);
    await page.keyboard.press("Enter");
    expect((await recorded).status()).toBe(201);
    await expect(page.getByRole("status").getByText("Сделка записана в симуляцию.", { exact: true })).toBeFocused();
    await expect(card.locator("li.journal-row")).toHaveCount(1);

    // Both panels, while the match has no result and the trade can still be corrected (D-21). Nothing is confirmed.
    await modeTrigger.focus();
    await tabNext(page, cancelTrigger);
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("heading", { name: "Отмена сделки" })).toBeFocused();
    await expect(cancelTrigger).toHaveAttribute("aria-expanded", "true");
    expect(await violations(page), "cancel panel open").toEqual([]);
    const cancelReason = panel.getByRole("radio", { name: "ошибка ввода" });
    await tabNext(page, cancelReason);
    await page.keyboard.press("Space");
    await expect(cancelReason).toBeChecked();
    await tabNext(page, panel.getByRole("button", { name: "Подтвердить отмену сделки" }));
    await tabNext(page, panel.getByRole("button", { name: "Оставить сделку" }));
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect(cancelTrigger).toBeFocused();
    await expect(cancelTrigger).toHaveAttribute("aria-expanded", "false");

    await page.keyboard.press("Shift+Tab");
    await expect(modeTrigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("heading", { name: "Изменение режима ставки" })).toBeFocused();
    await expect(modeTrigger).toHaveAttribute("aria-expanded", "true");
    expect(await violations(page), "mode panel open").toEqual([]);
    await expect(panel.getByRole("radio", { name: "Фиксированная ставка: 1 юнит" })).toBeDisabled();
    const quarter = panel.getByRole("radio", { name: "Дробный Келли ¼" });
    await tabNext(page, quarter);
    await page.keyboard.press("Space");
    await expect(quarter).toBeChecked();
    const modeReason = panel.getByRole("radio", { name: "ошибка ввода" });
    await tabNext(page, modeReason);
    await page.keyboard.press("Space");
    await expect(modeReason).toBeChecked();
    await tabNext(page, panel.getByRole("button", { name: "Подтвердить новый режим" }));
    await tabNext(page, panel.getByRole("button", { name: "Не изменять" }));

    // The open panel with its long preview texts stays inside a narrow screen, also with doubled text.
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 900 });
    await expectContained(page, 320, "mode panel at 320 px");
    await expectTargets(page, "mode panel at 320 px");
    await doubleText(page);
    await expectContained(page, 320, "mode panel at 320 px, 200 percent text");
    await page.setViewportSize(viewport);
    await panel.getByRole("button", { name: "Не изменять" }).focus();
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect(modeTrigger).toBeFocused();
    await expect(modeTrigger).toHaveAttribute("aria-expanded", "false");
    expect(await countTrades({ fixtureId: settledMatch.seed.fixtureId })).toBe(1);

    // Read immediately before the result: the other browser project may already have settled its own trade.
    const before = await readJournal(page);
    expect(ownChain(before, settledMatch).rows.map((row) => [row.status, row.stakeMode, row.correctable])).toEqual([["PENDING", "FLAT", true]]);
    const settledBefore = seriesOf(before, "FLAT").policySplits.find((split) => split.policyVersion === "flat-one-unit-v1")!.settledCount;

    await recordResultAndSettle(database!, settledMatch.seed);
    await page.reload();
    await expect(card.locator("li.journal-row .state-chip").first()).toHaveText("Рассчитана");
    await expect(card.getByRole("button")).toHaveCount(0);

    const after = await readJournal(page);
    const flat = seriesOf(after, "FLAT");
    const settledRow = ownChain(after, settledMatch).rows[0]!;
    expect(settledRow.status).toBe("SETTLED");
    await expect(card.getByText(`+${settledRow.resultUnits}`, { exact: true })).toBeVisible();

    const section = flatSeries(page);
    await expect(section.locator("dd.journal-key")).toHaveText(flat.realizedBankrollUnits);
    const split = section.locator("div.panel--grid").filter({ has: page.getByRole("heading", { level: 4, name: "Правила v1: 1X2, тотал 2.5, обе забьют" }) });
    const figure = (label: string) => split.locator("dl > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd").first();
    await expect(figure("Yield")).toHaveText(`Недостаточно данных: ${settledBefore + 1} из 30`);
    await expect(figure("ROI на стартовый банкролл")).toHaveText(`Недостаточно данных: ${settledBefore + 1} из 30`);
    await expect(section.locator("figure.journal-chart svg[role='img']")).toHaveCount(2);
    await expect(section.getByRole("heading", { level: 3, name: "Кривая банкролла" })).toBeVisible();
    await expect(section.getByRole("heading", { level: 3, name: "Кривая в юнитах (ставка 1 на сделку)" })).toBeVisible();
    const summary = section.locator("summary", { hasText: "Значения кривых таблицей" });
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(section.locator("table.journal-table")).toBeVisible();
    expect(flat.points.length).toBeGreaterThanOrEqual(2);
    await expect(section.locator("table.journal-table tbody tr")).toHaveCount(flat.points.length);
  });

  test("backstop: four widths and 200 percent text, light, dark and forced colors, axe and 44 px targets", async ({ page }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // The traded match offers its receipt again after the cancel: its long names and long price are in the form.
      await openJournal(page, tradedMatch);
      await expect(page.locator("main select")).toHaveValue(tradedMatch.receiptId);
      await expect(flatSeries(page).locator("figure.journal-chart")).toHaveCount(2);
      await page.locator("label.journal-choice", { hasText: "Дробный Келли" }).click();
      await openAllDetails(page);
      await expect(page.getByRole("main").getByText(LONG_ODDS, { exact: true }).first()).toBeVisible();

      await expectContained(page, width, `${width} px`);
      await expectTargets(page, `${width} px`);
      // From 768 px the table of minimum 40rem may fit its panel; on phones it has to scroll.
      if (width < 768) await expectTableScrolls(page, `${width} px`);

      await doubleText(page);
      await expectContained(page, width, `${width} px, 200 percent text`);
      if (width <= 768) await expectTableScrolls(page, `${width} px, 200 percent text`);
    }

    for (const scheme of ["light", "dark", "forced colors"] as const) {
      // The theme is read while the page loads, so the media is emulated before it opens.
      await page.emulateMedia(scheme === "forced colors" ? { colorScheme: "light", forcedColors: "active" } : { colorScheme: scheme, forcedColors: "none" });
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await openJournal(page, tradedMatch);
        await expect(page.locator("html")).toHaveAttribute("data-theme", scheme === "dark" ? "dark" : "light");
        expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(scheme === "forced colors");
        await expect(flatSeries(page).locator("figure.journal-chart")).toHaveCount(2);
        await openAllDetails(page);

        const strokes = await page.locator("main .journal-chart path").evaluateAll((paths) => paths.map((path) => {
          const style = getComputedStyle(path);
          return {
            kind: path.getAttribute("class"), stroke: style.stroke, dash: style.strokeDasharray, width: path.getBoundingClientRect().width,
            background: getComputedStyle(path.closest(".panel")!).backgroundColor,
          };
        }));
        const lines = strokes.filter((entry) => entry.kind === "journal-line");
        const baselines = strokes.filter((entry) => entry.kind === "journal-baseline");
        // Two charts, each with its curve, its last point and at least one dashed baseline.
        expect(lines.length).toBeGreaterThanOrEqual(4);
        expect(baselines.length).toBeGreaterThanOrEqual(2);
        for (const entry of [...lines, ...baselines]) {
          expect(entry.stroke, `${scheme}, ${width} px`).not.toBe("none");
          expect(entry.stroke, `${scheme}, ${width} px: stroke differs from the panel`).not.toBe(entry.background);
        }
        for (const entry of baselines) {
          expect(entry.dash, `${scheme}, ${width} px`).not.toBe("none");
          expect(entry.width, `${scheme}, ${width} px`).toBeGreaterThan(0);
        }
        // axe measures contrast from the authored colors, which forced colors replace.
        if (scheme !== "forced colors") expect(await violations(page), `${scheme}, ${width} px`).toEqual([]);
      }
    }
  });
});
