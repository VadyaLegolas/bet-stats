// Captures the real screenshots used by /faq against the already-running dev stack.
// Usage: node scripts/capture-faq-screenshots.mjs   (run from repo root; stack must be live on :3000)
//        node scripts/capture-faq-screenshots.mjs scorecards   (recapture one shot by file name)
//        The operator gateway must be live too (FAQ_CAPTURE_GATEWAY, default :8080).
// Console output is ASCII-only on purpose - the Windows PowerShell console mangles Cyrillic.
import { mkdir, stat, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "apps", "web", "public", "images", "faq");
const BASE = process.env.FAQ_CAPTURE_BASE ?? "http://127.0.0.1:3000";
// Running example: Juventus FC - AC Monza (Serie A). Evidence URLs are exact
// (teamId + asOf kickoff + fixtureId); overriding FIXTURE requires a matching
// TEAM and AS_OF or the evidence page will have nothing published.
const FIXTURE_ID = process.env.FAQ_CAPTURE_FIXTURE ?? "cdf543cb-13f6-4d8e-a087-1b5455acf7aa";
const TEAM_ID = process.env.FAQ_CAPTURE_TEAM ?? "cmv9oe2yk0021sogjbith744v";
const EVIDENCE_AS_OF = process.env.FAQ_CAPTURE_AS_OF ?? "2026-12-14T19:45:00.000Z";
// Operator pages (operations, journal, AI review, bets) are opened through the operator gateway with Basic auth.
const GATEWAY = process.env.FAQ_CAPTURE_GATEWAY ?? "http://127.0.0.1:8080";
// Read by the odds form shot only, for the ids of the coming matches.
const API = process.env.FAQ_CAPTURE_API ?? "http://127.0.0.1:3001";
const DEMO_ODDS = [
  { HOME: "2.10", DRAW: "3.40", AWAY: "3.20", OVER_2_5: "1.80", UNDER_2_5: "2.00", YES: "1.70", NO: "2.10" },
  { HOME: "2.50", DRAW: "3.30", AWAY: "2.70", OVER_2_5: "1.90", UNDER_2_5: "1.90" },
  { HOME: "1.60", DRAW: "4.00", AWAY: "5.00", OVER_2_5: "1.70", UNDER_2_5: "2.10", YES: "1.80", NO: "1.95" },
];
const OPERATIONS_QUERY = "?page=1&pageSize=25&windowHours=24";
// Pages that list the operator's own records. They are captured only when FAQ_CAPTURE_DEMO=1 says the stack runs on
// a disposable database with demo records, so no real bet, trade or saved review is ever published.
const PRIVATE = new Set(["journal.png", "ai-review.png", "bets.png", "scanner.png", "settings.png"]);
const SYNTHETIC_AI = process.env.FAQ_CAPTURE_SYNTHETIC_AI === "1";
const MIN_BYTES = 10 * 1024;

// The list opens on the next 48 hours, which is often empty between rounds: the picture shows the next week.
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const SHOTS = [
  { name: "home.png", url: "/", wait: "#home-heading" },
  { name: "fixtures.png", url: `/fixtures?from=${day(0)}&to=${day(6)}`, wait: "Обновить матчи", height: 1300 },
  { name: "workbench.png", url: `/fixtures/${FIXTURE_ID}`, wait: "#odds-heading", fullPage: true },
  { name: "odds.png", url: `/fixtures/${FIXTURE_ID}`, wait: "#odds-heading", oddsFill: true },
  { name: "scorecards.png", url: "/scorecards", wait: "h1" },
  { name: "evidence.png", url: `/teams/${encodeURIComponent(TEAM_ID)}/evidence?asOf=${encodeURIComponent(EVIDENCE_AS_OF)}&fixtureId=${encodeURIComponent(FIXTURE_ID)}`, wait: "Трассировка подходящих матчей", fullPage: true },
  { name: "operations.png", url: `/internal/operations${OPERATIONS_QUERY}`, wait: "Последняя проверка", fullPage: true, operator: true },
  { name: "why.png", url: `/fixtures/${FIXTURE_ID}`, wait: "Почему такой прогноз", section: "Почему такой прогноз" },
  // Needs STRENGTH_FORECASTS_ENABLED=true and an upcoming match of a top-5 league in FAQ_CAPTURE_FIXTURE.
  { name: "experimental.png", url: `/fixtures/${FIXTURE_ID}`, wait: "Экспериментальная модель сил", region: "experimental-forecast-heading", width: 1280 },
  // Needs a saved odds book for FAQ_CAPTURE_FIXTURE, otherwise the bookmaker row is empty.
  { name: "estimates.png", url: `/fixtures/${FIXTURE_ID}`, wait: "Три оценки рядом", region: "estimates-heading", width: 1280 },
  { name: "quick-odds.png", url: "/scanner", wait: "Быстрый ввод коэффициентов", quickFill: true },
  { name: "scanner.png", url: "/scanner", wait: "Данные на", fullPage: true, width: 1280 },
  { name: "journal.png", url: "/internal/journal", wait: "Скачать журнал", fullPage: true, operator: true },
  { name: "ai-review.png", url: "/internal/ai-review", wait: "Проверить результаты", fullPage: true, operator: true, width: 1280, check: "Проверить результаты" },
  { name: "bets.png", url: "/internal/bets", wait: "h1", fullPage: true, operator: true, width: 1280 },
  { name: "settings.png", url: "/internal/settings", wait: "Ключи и доступы", fullPage: true, operator: true, width: 1280 },
];

// .env is loaded here (never printed) for the operator name and password of the gateway.
async function loadDotEnv() {
  try {
    const text = await readFile(path.join(ROOT, ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].trim();
    }
  } catch { /* no .env: operator shots are refused by the gateway */ }
}

async function removeDevOverlay(page) {
  // The Next dev overlay renders in a shadow-rooted <nextjs-portal>; drop it before every shot.
  await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
}

async function waitForContent(page, selectorOrText) {
  try {
    if (selectorOrText.startsWith("#") || selectorOrText.startsWith("h1")) {
      await page.locator(selectorOrText).first().waitFor({ state: "attached", timeout: 30000 });
    } else {
      await page.getByText(selectorOrText, { exact: false }).first().waitFor({ state: "attached", timeout: 30000 });
    }
  } catch {
    // ASCII-only log: the marker itself may be Cyrillic and PowerShell mangles it.
    console.log("  note: content marker not seen within timeout; continuing");
  }
}

// FILL ONLY - never click the save/submit button: submitting would create a real odds observation.
async function fillOddsForm(page) {
  try {
    await page.locator("#source-label").waitFor({ state: "attached", timeout: 30000 });
    await page.locator("#source-label").fill("Букмекер (пример)");
    await page.locator("#odds-HOME").fill("2.1");
    await page.locator("#odds-DRAW").fill("3.4");
    await page.locator("#odds-AWAY").fill("3.2");
    return "filled";
  } catch {
    return "empty-form";
  }
}

async function pngDimensions(file) {
  const buffer = await readFile(file);
  // PNG IHDR: width/height are big-endian uint32 at byte offsets 16 and 20.
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// Для снимка ИИ-разбора подставляем вымышленные ответы до первого открытия страницы.
async function mockAiReview(page) {
  const candidates = [
    { key: "demo-1", kind: "VALUE", fixtureId: "demo-1", kickoffAt: "2026-12-20T15:00:00Z", competition: "Премьер-лига", home: "Арсенал", away: "Челси", market: "ONE_X_TWO", selection: "HOME", probability: 0.58, decimalOdds: 2, edge: 0.08, expectedValue: 0.16, marketProbability: 0.5, expectedGoals: { home: 1.8, away: 1.1 }, factors: null, experimentalProbability: 0.56 },
    { key: "demo-2", kind: "LIKELY", fixtureId: "demo-2", kickoffAt: "2026-12-20T18:00:00Z", competition: "Премьер-лига", home: "Ливерпуль", away: "Эвертон", market: "ONE_X_TWO", selection: "HOME", probability: 0.62, decimalOdds: null, edge: null, expectedValue: null, marketProbability: null, expectedGoals: { home: 2, away: 0.9 }, factors: null, experimentalProbability: 0.6 },
  ];
  const review = { id: "demo-review", from: "2026-12-20", to: "2026-12-21", model: "demo/model:free", createdAt: "2026-12-19T12:00:00Z", status: "DONE", errorCode: null, candidates, answer: { summary: "Демонстрационный разбор двух матчей.", picks: [] } };
  await page.route("**/internal-api/ai-review**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const json = pathname.endsWith("/models") ? { models: [{ id: "demo/model:free", name: "Демонстрационная модель (free)" }] }
      : pathname.endsWith("/score") ? { decided: 2, hit: 1, expected: 1.2, pending: 0 }
      : pathname.endsWith("/check") ? { checks: { "demo-1": { verdict: "HIT", score: "2:1" }, "demo-2": { verdict: "MISS", score: "1:1" } } }
      : { configured: true, reviews: [review] };
    await route.fulfill({ json });
  });
}

async function main() {
  await loadDotEnv();
  await mkdir(OUT_DIR, { recursive: true });
  const only = process.argv[2];
  const demo = process.env.FAQ_CAPTURE_DEMO === "1";
  const shots = (only ? SHOTS.filter((shot) => shot.name === only || shot.name === `${only}.png`) : SHOTS)
    .filter((shot) => demo || !PRIVATE.has(shot.name) || (SYNTHETIC_AI && shot.name === "ai-review.png"));
  if (only && shots.length === 0) {
    console.log(`unknown shot "${only}"; known: ${SHOTS.map((shot) => shot.name).join(", ")}`);
    process.exit(1);
  }
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    httpCredentials: { username: process.env.OPERATOR_BASIC_USERNAME ?? "", password: process.env.OPERATOR_BASIC_PASSWORD ?? "" },
  });
  const page = await context.newPage();
  if (SYNTHETIC_AI) await mockAiReview(page);
  let oddsOutcome = "not-attempted";

  try {
    for (const shot of shots) {
      const file = path.join(OUT_DIR, shot.name);
      console.log(`shot ${shot.name} <- ${shot.url}`);
      if (shot.oddsFill && page.url() !== "about:blank") {
        // The earlier workbench shot wrote an empty local draft; clear storage so the
        // odds form screenshots as a first-time visitor sees it (no restore banner).
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      }
      await page.setViewportSize({ width: shot.width ?? 1600, height: shot.height ?? 1000 });
      await page.goto(`${shot.operator ? GATEWAY : BASE}${shot.url}`, { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(4000);
      await waitForContent(page, shot.wait);
      if (shot.oddsFill) oddsOutcome = await fillOddsForm(page);
      if (shot.check) {
        await page.getByRole("button", { name: shot.check }).first().click();
        await page.waitForTimeout(3000);
      }
      await removeDevOverlay(page);
      const options = shot.fullPage ? { fullPage: true } : {};
      if (shot.oddsFill && page.url() !== "about:blank") {
        const section = page.locator("section:has(> h3#odds-heading)").first();
        try {
          // Neutralize sticky/fixed chrome so it cannot be stitched over the captured section.
          await page.addStyleTag({
            content: "header, nav { position: static !important; } .back-to-top { display: none !important; }",
          });
          await section.scrollIntoViewIfNeeded({ timeout: 5000 });
          await page.waitForTimeout(500);
          await section.screenshot({ path: file, timeout: 10000 });
        } catch {
          await page.screenshot({ path: file, ...options });
        }
      } else if (shot.section) {
        await page.addStyleTag({ content: "header, nav { position: static !important; } .back-to-top { display: none !important; }" });
        await page.locator("details", { has: page.locator("summary", { hasText: shot.section }) }).last().screenshot({ path: file });
      } else if (shot.region) {
        await page.addStyleTag({ content: "header, nav { position: static !important; } .back-to-top { display: none !important; }" });
        await page.locator(`section[aria-labelledby="${shot.region}"]`).screenshot({ path: file });
      } else if (shot.quickFill) {
        // FILL ONLY, as with the match page form. The list is long, so only its first matches are in the picture.
        const panel = page.locator("details", { has: page.getByText("Быстрый ввод коэффициентов") });
        await panel.locator("summary").first().click();
        // The load button is pressed against made-up prices: no key, no PropLine request, no real STS price in the picture.
        await page.route("**/internal-api/fixtures/sts-odds", async (route) => {
          const list = await fetch(`${API}/fixtures?from=${new Date().toISOString()}&to=${new Date(Date.now() + 8 * 86_400_000).toISOString()}`);
          const { items } = await list.json();
          await route.fulfill({ json: { items: items.map(({ id }, index) => ({ fixtureId: id, status: "FOUND", odds: DEMO_ODDS[index % DEMO_ODDS.length] })) } });
        });
        await panel.getByRole("button", { name: "Загрузить коэффициенты STS" }).click();
        await panel.getByText(/Заполнено матчей: [1-9]/).waitFor();
        await page.addStyleTag({ content: "header, nav { position: static !important; } .back-to-top { display: none !important; }" });
        const box = await panel.boundingBox();
        const top = box.y + (await page.evaluate(() => window.scrollY));
        await page.screenshot({ path: file, fullPage: true, clip: { x: box.x, y: top, width: box.width, height: Math.min(box.height, 900) } });
      } else {
        await page.screenshot({ path: file, ...options });
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`odds form outcome: ${oddsOutcome}`);
  let failed = false;
  for (const shot of shots) {
    const file = path.join(OUT_DIR, shot.name);
    try {
      const info = await stat(file);
      const { width, height } = await pngDimensions(file);
      const ok = info.size >= MIN_BYTES;
      if (!ok) failed = true;
      console.log(`${ok ? "OK  " : "FAIL"} ${path.relative(ROOT, file).replaceAll("\\", "/")} bytes=${info.size} px=${width}x${height}`);
    } catch {
      failed = true;
      console.log(`FAIL ${shot.name} missing`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(`capture failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
