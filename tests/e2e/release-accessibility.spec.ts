import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { LIVE_FIXTURES } from "./live-provider-stack.js";
import { prepareReleaseFixture } from "./live-release-stack.js";

const destinationNames = ["Матчи", "Сканер", "Результаты", "Журнал", "ИИ-разбор", "Мои ставки", "Методология", "FAQ", "Операции"] as const;

test("navigation is equivalent on desktop and mobile", async ({ page }, testInfo) => {
  await page.goto("/fixtures");

  const primary = page.getByRole("navigation", { name: "Основная навигация" });
  if (testInfo.project.name === "mobile-chromium") await page.getByRole("button", { name: "Меню" }).click();
  await expect(primary.getByRole("link")).toHaveText(destinationNames);
  await expect(primary.getByRole("link", { name: "Матчи" })).toHaveAttribute("aria-current", "page");
  if (testInfo.project.name === "mobile-chromium") await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole("button", { name: "Меню" });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(primary.getByRole("link")).toHaveText(destinationNames);
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");

  await menu.click();
  await primary.getByRole("link", { name: "Результаты" }).click();
  await expect(page).toHaveURL(/\/scorecards/);
  await expect(page.getByRole("button", { name: "Меню" })).toHaveAttribute("aria-expanded", "false");

  await page.goto("/scanner");
  // The viewport is 390 px wide here in every project, so the menu is collapsed.
  await page.getByRole("button", { name: "Меню" }).click();
  await expect(primary.getByRole("link", { name: "Сканер" })).toHaveAttribute("aria-current", "page");
});

test("declared release support is desktop and mobile Chromium", async ({}, testInfo) => {
  expect(["desktop-chromium", "mobile-chromium"]).toContain(testInfo.project.name);
});

test("reflow keeps the page inside 320 CSS pixels and respects user media", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  await page.goto(`/fixtures/${LIVE_FIXTURES.comparison}`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByRole("contentinfo")).toContainText("Исходы остаются неопределёнными");

  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("200 percent text zoom keeps essential actions and content available", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`/fixtures/${LIVE_FIXTURES.comparison}`);
  const mainLineCard = page.locator('#asian-handicap article.evidence-card[data-current="true"]');
  await expect(mainLineCard).toBeVisible();
  const mainLineRows = mainLineCard.locator("dl > div");
  const tops = await mainLineRows.first().evaluate((row) => ({
    label: row.querySelector("dt")!.getBoundingClientRect().top,
    value: row.querySelector("dd")!.getBoundingClientRect().top,
  }));
  expect(Math.abs(tops.value - tops.label), "100 percent text: label and value of the main line card stay in two columns").toBeLessThan(2);
  await page.locator("html").evaluate((element) => { element.style.fontSize = "200%"; });
  await expect(page.getByRole("heading", { name: "Замороженный прогноз" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить полную неизменяемую книгу коэффициентов" })).toBeVisible();
  const narrowValues = await mainLineRows.evaluateAll((rows) => rows.flatMap((row) => {
    const rowWidth = row.getBoundingClientRect().width;
    const valueWidth = row.querySelector("dd")!.getBoundingClientRect().width;
    return valueWidth >= rowWidth / 2 ? [] : [`${row.querySelector("dt")?.textContent}: value ${valueWidth.toFixed(1)} px of a ${rowWidth.toFixed(1)} px row`];
  }));
  expect(narrowValues, "200 percent text: every value of the main line card keeps at least half of its row").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("methodology and fail-closed privacy expose accessible release facts", async ({ page }) => {
  await page.goto("/methodology");
  await expect(page.getByRole("heading", { name: "Как работают прогнозы" })).toBeVisible();
  await expect(page.getByText(/Версия карточки модели/).first()).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Хранение истории недоступно" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Разрешить хранение/ })).toBeDisabled();
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("keyboard users can skip navigation and retain visible focus", async ({ page }) => {
  await page.goto("/fixtures");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Перейти к основному содержимому" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  const outline = await skip.evaluate((element) => getComputedStyle(element, ":focus-visible").outlineStyle);
  expect(outline).not.toBe("none");
});

test("evidence parity keeps one complete field inventory across layouts", async ({ page }) => {
  await page.goto(`/fixtures/${LIVE_FIXTURES.comparison}`);
  const projection = page.locator('[data-evidence-projection="forecast-one-x-two"]');
  await expect(projection).toBeVisible();
  const desktopFields = await projection.locator("[data-evidence-desktop] [data-evidence-field]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-evidence-field")));
  const mobileFields = await projection.locator("[data-evidence-mobile] [data-evidence-field]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-evidence-field")));
  expect(new Set(mobileFields)).toEqual(new Set(desktopFields));
  expect(desktopFields).toEqual(expect.arrayContaining(["selection", "probability", "fairOdds"]));
});

test("chart alternative exposes the complete reliability evidence", async ({ page }) => {
  const query = new URLSearchParams({ modelVersion: "poisson-ensemble-v1", competitionId: "live-pl", market: "ONE_X_TWO", from: "2026-01-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" });
  await page.goto(`/scorecards?${query}`);
  const reliability = page.getByRole("region", { name: "Доказательства надёжности" });
  await expect(reliability.getByText(/Заключение:/)).toBeVisible();
  const alternative = reliability.locator('table[aria-label="Полные данные надёжности"]');
  await expect(alternative).toBeAttached();
  await expect(alternative.locator("th")).toContainText(["Диапазон", "Средний прогноз", "Наблюдаемое", "Количество", "Направление"]);
});

test("manual odds workflow is keyboard operable without losing evidence", async ({ page }, testInfo) => {
  const kickoffUtc = await prepareReleaseFixture(LIVE_FIXTURES.comparison);
  await page.goto(`/fixtures/${LIVE_FIXTURES.comparison}`);
  await page.getByLabel("Метка букмекера или источника").focus();
  await page.keyboard.type(`Keyboard source ${testInfo.project.name}`);
  await page.keyboard.press("Tab");
  await page.keyboard.type("4");
  await page.keyboard.press("Tab");
  await page.keyboard.type("2");
  await page.keyboard.press("Tab");
  await page.keyboard.type("2");
  await page.keyboard.press("Tab");
  const oddsRequestPromise = page.waitForRequest((request) => request.url().includes(`/internal-api/fixtures/${LIVE_FIXTURES.comparison}/odds`) && request.method() === "POST");
  await page.keyboard.press("Enter");
  const oddsRequest = await oddsRequestPromise;
  const capturedAt = new Date((oddsRequest.postDataJSON() as { capturedAt: string }).capturedAt);
  expect(capturedAt.getTime()).toBeLessThan(kickoffUtc.getTime());
  await expect(page.getByRole("status").filter({ hasText: "Неизменяемый снимок коэффициентов" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Замороженный прогноз" })).toBeVisible();
});

test("local failure and retrying preserve valid siblings", async ({ context, page }) => {
  await page.goto(`/fixtures/${LIVE_FIXTURES.comparison}`);
  const snapshot = page.getByRole("heading", { name: "Сравнение точных снимков" }).locator("xpath=following-sibling::p").locator("code");
  const snapshotId = await snapshot.textContent();
  await expect(page.getByRole("heading", { name: "Замороженный прогноз" })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Обновить доступность прогнозов" }).click();
  await expect(page.locator('[data-local-state="stale"]')).toContainText("Доступность прогнозов: данные неактуальны");
  await expect(snapshot).toHaveText(snapshotId ?? "");
  await expect(page.getByRole("heading", { name: "Замороженный прогноз" })).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("button", { name: "Повторить попытку" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Обновлено" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Обновить доступность прогнозов" })).toBeFocused();
  await expect(snapshot).toHaveText(snapshotId ?? "");
});
