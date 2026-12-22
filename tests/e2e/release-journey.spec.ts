import { expect, test } from "@playwright/test";
import { createPrismaClient, SETTLEMENT_PIPELINE_POLICY_HASH } from "../../packages/database/src/index.js";
import { createSettlementQueue } from "../../workers/data-sync/src/queues/index.js";
import { LIVE_FIXTURES } from "./live-provider-stack.js";
import { prepareReleaseFixture, readLiveReleaseState } from "./live-release-stack.js";

const fixtureId = LIVE_FIXTURES.comparison;
const headers = {
  "x-eligibility-region": "PL",
  "x-age-acknowledged": "true",
  "x-eligibility-checked-at": new Date().toISOString(),
};

test("D-15 crosses fixture, forecast, manual odds, value, result, settlement and scorecard boundaries", async ({ page, request }, testInfo) => {
  const state = readLiveReleaseState();
  const kickoffUtc = await prepareReleaseFixture(fixtureId);
  let intercepted = 0;
  page.on("request", (request) => { if (request.isNavigationRequest() && request.url().startsWith("data:")) intercepted += 1; });

  await page.goto(`/fixtures/${fixtureId}`);
  const forecastId = await page.getByLabel("Снимок прогноза").inputValue();
  expect(forecastId).toMatch(/^[a-f0-9]{64}$/);
  await page.getByLabel("Рынок").selectOption("ONE_X_TWO");
  await page.getByLabel("Метка букмекера или источника").fill(`Release acceptance ${testInfo.project.name}`);
  await page.getByLabel("Десятичный коэффициент на хозяев").fill("4");
  await page.getByLabel("Десятичный коэффициент на ничью").fill("2");
  await page.getByLabel("Десятичный коэффициент на гостей").fill("2");
  const oddsRequestPromise = page.waitForRequest((request) => request.url().includes(`/internal-api/fixtures/${fixtureId}/odds`) && request.method() === "POST");
  await page.getByRole("button", { name: "Сохранить полную неизменяемую книгу коэффициентов" }).click();
  const oddsRequest = await oddsRequestPromise;
  const capturedAt = new Date((oddsRequest.postDataJSON() as { capturedAt: string }).capturedAt);
  expect(capturedAt.getTime()).toBeLessThan(kickoffUtc.getTime());
  const oddsStatus = page.getByRole("status").filter({ hasText: "Неизменяемый снимок коэффициентов" });
  await expect(oddsStatus).toBeVisible();
  const oddsId = (await oddsStatus.textContent())?.match(/снимок коэффициентов ([a-f0-9-]+) сохранён/i)?.[1];
  expect(oddsId).toBeTruthy();

  const forecastDatabase = createPrismaClient(state.databaseUrl);
  try {
    const forecastEvidence = await forecastDatabase.forecastSnapshot.findFirstOrThrow({ where: { id: forecastId } });
    expect(forecastEvidence.cutoff.getTime()).toBeLessThan(kickoffUtc.getTime());
  } finally {
    await forecastDatabase.$disconnect();
  }

  const valueResponsePromise = page.waitForResponse((response) => response.url().includes(`/internal-api/fixtures/${fixtureId}/value`) && response.request().method() === "POST");
  await page.getByRole("button", { name: "Сравнить точные снимки" }).click();
  const valueResponse = await valueResponsePromise;
  expect(valueResponse.ok()).toBeTruthy();
  const value = await valueResponse.json() as { id: string; forecastSnapshotId: string; oddsSnapshotId: string; outcome: string };
  expect(value).toMatchObject({ forecastSnapshotId: forecastId, oddsSnapshotId: oddsId, outcome: "INSUFFICIENT_EVIDENCE" });
  await page.getByText("Точная неизменяемая квитанция решения").click();
  await expect(page.locator("pre").filter({ hasText: `\"id\": \"${value.id}\"` })).toBeVisible();

  const database = createPrismaClient(state.databaseUrl);
  const resultId = `release-result-${testInfo.project.name}`;
  try {
    await database.fixture.update({ where: { id: fixtureId }, data: { status: "FINISHED" } });
    const observationId = `release-result-observation-${testInfo.project.name}`;
    const previousResult = await database.resultVersion.findFirst({ where: { fixtureId }, orderBy: { revision: "desc" } });
    const effectiveAt = new Date(kickoffUtc.getTime() + 2 * 60 * 60 * 1000);
    const observedAt = new Date(kickoffUtc.getTime() + 4 * 60 * 60 * 1000);
    expect(effectiveAt.getTime()).toBeGreaterThan(kickoffUtc.getTime());
    expect(observedAt.getTime()).toBeGreaterThan(effectiveAt.getTime());
    await database.sourceObservation.create({ data: { id: observationId, provider: "release-acceptance", endpointFamily: "RESULTS", externalIdentity: fixtureId, observedAt, payloadHash: `sha256:${observationId}`, rawPayload: { home: 2, away: 1 }, payloadBytes: 19 } });
    await database.resultVersion.create({ data: { id: resultId, fixtureId, observationId, effectiveAt, observedAt, homeGoals: 2, awayGoals: 1, status: "FINISHED", revision: (previousResult?.revision ?? 0) + 1, supersedesResultVersionId: previousResult?.id } });
    const queue = createSettlementQueue({ redisUrl: state.redisUrl, prefix: state.workerPrefix });
    await queue.enqueue({ fixtureId, resultVersionId: resultId, forecastSnapshotId: forecastId, policyVersion: "settlement-policy-v1", policyHash: SETTLEMENT_PIPELINE_POLICY_HASH, correlationId: "release-journey" });
    await queue.close();
    await expect.poll(async () => database.settlementReceipt.count({ where: { resultVersionId: resultId, forecastSnapshotId: forecastId } }), { timeout: 30_000 }).toBe(1);
    const settlement = await database.settlementReceipt.findFirstOrThrow({ where: { resultVersionId: resultId, forecastSnapshotId: forecastId } });
    expect(settlement.settledAt.getTime()).toBeGreaterThan(kickoffUtc.getTime());
    await expect.poll(async () => database.forecastScore.count({ where: { settlementReceiptId: settlement.id } }), { timeout: 30_000 }).toBe(3);
    const score = await database.forecastScore.findFirstOrThrow({ where: { settlementReceiptId: settlement.id } });
    expect(score.fixtureId).toBe(fixtureId);
  } finally {
    await database.$disconnect();
  }

  // The release fixture kicks off relative to now, so the cohort window has to follow it.
  const day = 24 * 60 * 60 * 1000;
  const from = new Date(kickoffUtc.getTime() - 30 * day).toISOString();
  const to = new Date(kickoffUtc.getTime() + day).toISOString();
  const query = new URLSearchParams({ modelVersion: "poisson-ensemble-v1", competitionId: "live-pl", market: "ONE_X_TWO", from, to }).toString();
  const scorecardResponse = await request.get(`${state.apiOrigin}/evaluation/scorecard?${query}`, { headers });
  expect(scorecardResponse.ok()).toBeTruthy();
  const scorecard = await scorecardResponse.json() as { denominators: { fixtureCount: number; forecastCount: number; eventCount: number; valueCount: number } };
  expect(scorecard.denominators).toEqual({ fixtureCount: 1, forecastCount: 1, eventCount: 3, valueCount: 0 });
  await page.goto(`/scorecards?${query}`);
  await expect(page.getByRole("heading", { name: "Ограниченные доказательства" })).toBeVisible();
  await expect(page.getByText("1 матчей · 1 прогнозов · 3 вероятностных событий · 0 кандидатов value")).toBeVisible();
  expect(intercepted).toBe(0);
});
