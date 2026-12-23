import { expect, test, type Page } from "@playwright/test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

const axePackage = readdirSync(resolve(process.cwd(), "node_modules/.pnpm")).find((entry) => entry.startsWith("axe-core@"));
if (!axePackage) throw new Error("axe-core is required for accessibility scans");
const axePath = resolve(process.cwd(), "node_modules/.pnpm", axePackage, "node_modules/axe-core/axe.min.js");

const kickoff = "2026-08-29T14:00:00.000Z";
const evidenceUrl = `/teams/team-arsenal/evidence?asOf=${encodeURIComponent(kickoff)}&fixtureId=fixture-premier-league-001`;

async function missing(name: string, assertion: () => Promise<unknown>) {
  try {
    await assertion();
  } catch {
    throw new Error(`Missing Phase 2 team-evidence behavior: ${name}`);
  }
}

async function stubEvidence(page: Page, overrides: Record<string, unknown> = {}) {
  await page.route("**/internal-api/teams/team-arsenal/evidence**", (route) =>
    route.fulfill({
      json: {
        team: { id: "team-arsenal", name: "Arsenal" },
        fixture: { id: "fixture-premier-league-001", name: "Arsenal vs Chelsea", kickoff },
        requestedAsOf: kickoff,
        resolvedAsOf: kickoff,
        displayTimeZone: "Europe/Warsaw",
        state: "LIMITED",
        limitationReason: "Only 3 eligible matches existed at this cutoff.",
        summaries: {
          five: { value: 1.8, sampleSize: 3, requestedSampleSize: 5, sourceUpdatedAt: null, limitationReason: "Limited sample: 3 eligible matches" },
          ten: { value: null, sampleSize: 0, requestedSampleSize: 10, sourceUpdatedAt: null, limitationReason: "No eligible matches with complete provenance" },
        },
        components: {
          form5: { kind: "form5", value: 1.8, unit: "points-per-match", sampleSize: 3, limitation: "LIMITED_HISTORY", sourceRefs: [] },
          form10: { kind: "form10", value: null, unit: "points-per-match", sampleSize: 0, limitation: "NO_ELIGIBLE_HISTORY", sourceRefs: [] },
          elo: { kind: "elo", value: 1512.5, unit: "rating-points", sampleSize: 3, limitation: null, sourceRefs: [] },
          homeStrength: { kind: "homeStrength", value: 2.25, unit: "points-per-match", sampleSize: 2, limitation: null, sourceRefs: [] },
          awayStrength: { kind: "awayStrength", value: 1, unit: "points-per-match", sampleSize: 1, limitation: "LIMITED_HISTORY", sourceRefs: [] },
          goalRates: { kind: "goalRates", value: { for: 1.75, against: 0.5 }, unit: "goals-per-match", sampleSize: 3, limitation: null, sourceRefs: [] },
          restDays: { kind: "restDays", value: 6.5, unit: "days", sampleSize: 1, limitation: null, sourceRefs: [] },
          h2h: { kind: "h2h", value: { pointsPerMatch: 2, weight: 0.025 }, unit: "points-per-match", sampleSize: 5, limitation: null, sourceRefs: [] },
        },
        trace: [{ fixtureId: "past-1", effectiveAt: "2026-08-20T18:00:00.000Z", observedAt: "2026-08-20T20:00:00.000Z" }],
        receipt: { configVersion: "form-v1", buildId: "build-1", inputIds: ["past-1"] },
        ...overrides,
      },
    }),
  );
}

test.describe("fixture-to-cutoff team evidence contract", () => {
  test.use({ timezoneId: "Europe/Warsaw" });

  test("links a fixture team to kickoff evidence, echoes UTC, and preserves Back navigation", async ({ page }) => {
    await stubEvidence(page);
    await page.goto("/fixtures/fixture-premier-league-001");
    await missing("D-17 fixture team link passes kickoff as asOf", async () => {
      // The canonical row keeps a rolling kickoff, so the expected asOf comes from the API detail.
      const detail = await (await page.request.get("http://127.0.0.1:3001/fixtures/fixture-premier-league-001")).json() as { kickoff: string };
      const link = page.getByRole("link", { name: "Доказательства Arsenal на момент начала" });
      await expect(link).toHaveAttribute("href", new RegExp(`asOf=${encodeURIComponent(detail.kickoff)}`));
      await link.click();
    });
    await missing("D-17 exact server-resolved UTC cutoff echo", async () => {
      await expect(page.getByRole("heading", { name: "Arsenal: исторические доказательства" })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(kickoff, { exact: true }).first()).toBeVisible();
    });
    await missing("D-17 fixture-origin context and Back to fixture", async () => {
      await expect(page.getByText("Доказательства запрошены к началу матча Arsenal vs Chelsea")).toBeVisible({ timeout: 30_000 });
      await page.getByRole("link", { name: "Назад к матчу" }).click();
      await expect(page).toHaveURL(/\/fixtures\/fixture-premier-league-001/);
    });
  });

  test("renders stable trace, limited samples, null reasons, and reproduction receipt", async ({ page }) => {
    await stubEvidence(page);
    await page.goto(evidenceUrl);
    await missing("D-18 truncated-history LIMITED state with actual sample", async () => {
      await expect(page.getByText("Limited sample: 3 eligible matches", { exact: true })).toBeVisible();
      await expect(page.getByText("3/5", { exact: true })).toBeVisible();
    });
    await missing("D-19 null value renders Not available with adjacent reason", async () => {
      await expect(page.getByText("Недоступно", { exact: true })).toBeVisible();
      await expect(page.getByText("No eligible matches with complete provenance", { exact: true })).toBeVisible();
      await expect(page.getByText("0", { exact: true })).toHaveCount(0);
    });
    await missing("D-18 chronological trace and D-20 reproduction receipt", async () => {
      await expect(page.getByRole("heading", { name: "Трассировка подходящих матчей" })).toBeVisible();
      await expect(page.getByText("past-1", { exact: true })).toBeVisible();
      const receiptSummary = page.getByText(/Квитанция воспроизведения.*form-v1.*1 входное значение/);
      await expect(receiptSummary).toBeVisible();
      await receiptSummary.click();
      const receipt = page.getByRole("region", { name: "Данные квитанции воспроизведения" });
      await receipt.focus();
      await expect(receipt).toBeFocused();
    });
  });

  test("fails closed for invalid cutoff, missing freshness, and missing provenance", async ({ page }) => {
    await stubEvidence(page, {
      resolvedAsOf: null,
      state: "UNAVAILABLE",
      limitationReason: "The cutoff is invalid.",
      summaries: { five: { value: null, sourceUpdatedAt: null, limitationReason: "Source capture time is unavailable" } },
      trace: [],
      receipt: null,
    });
    await page.goto("/teams/team-arsenal/evidence?asOf=not-a-date");
    await missing("D-17 invalid cutoff never falls back to latest evidence", async () => {
      await expect(page.getByText("Эта точка отсчёта не может быть использована. Введите поддерживаемые дату и время.")).toBeVisible();
      await expect(page.getByText(/последние доказательства/i)).toHaveCount(0);
    });
    await missing("D-19 missing sourceUpdatedAt is explicit rather than zero", async () => {
      await expect(page.getByText("Source capture time is unavailable", { exact: true })).toBeVisible();
      await expect(page.getByText(/1 Jan 1970|1970-01-01/)).toHaveCount(0);
    });
    await missing("D-20 missing provenance blocks affected evidence", () =>
      expect(page.getByText(/происхождение.*недоступно|нельзя воспроизвести/i)).toBeVisible(),
    );
  });

  test("contains only historical evidence language", async ({ page }) => {
    await stubEvidence(page);
    await page.goto(evidenceUrl);
    await missing("D-20 responsible historical-evidence copy", async () => {
      await expect(page.getByText("То, что система могла знать на выбранный момент.")).toBeVisible();
      await expect(page.getByText(/прогнозируемая вероятность|коэффициенты|value-ставка|рекомендация|уверенность|гарантированно|без риска|ставьте сейчас/i)).toHaveCount(0);
    });
  });

  test("renders every shared component kind as named values with units", async ({ page }) => {
    await stubEvidence(page);
    await page.goto(evidenceUrl);
    await page.locator("summary").filter({ hasText: /^Голевые показатели$/ }).click();
    await expect(page.getByText("Забитые голы: 1.75 голов/матч", { exact: true })).toBeVisible();
    await expect(page.getByText("Пропущенные голы: 0.50 голов/матч", { exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: /^Рейтинг Elo$/ }).click();
    await expect(page.getByText("Рейтинг Elo: 1512.5 очков рейтинга", { exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: /^Дни отдыха$/ }).click();
    await expect(page.getByText("Отдых: 6.50 дней", { exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: /^Доказательства личных встреч$/ }).click();
    await expect(page.getByText("Очки H2H: 2.00 очков/матч", { exact: true })).toBeVisible();
    await expect(page.getByText("Вес H2H: 0.025", { exact: true })).toBeVisible();
    await expect(page.getByText("[object Object]", { exact: true })).toHaveCount(0);
  });

  test("has no serious or critical accessibility violations", async ({ page }) => {
    await stubEvidence(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(evidenceUrl);
    await page.addScriptTag({ path: axePath });
    const violations = await page.evaluate(async () => {
      const axe = (globalThis as unknown as { axe: { run: (root: Document) => Promise<{ violations: { impact: string | null; id: string }[] }> } }).axe;
      const result = await axe.run(document);
      return result.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical").map((violation) => violation.id);
    });
    expect(violations).toEqual([]);
  });
});
