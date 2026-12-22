// Reads the stored value candidates (read only), downloads the current season and writes the CLV report to .cache/.
// Usage: pnpm report:clv   (needs DATABASE_URL, taken from .env)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createPrismaClient } from "@bet-stats/database";

import { renderClv, type StoredCandidate } from "./clv-model.ts";
import { CACHE_DIR, DIVISIONS, parseSeason, seasonLabel, SOURCE } from "./data.ts";

/** The season starting in July of the current year, or of the previous one before July. */
const now = new Date();
const start = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const season = `${String(start).slice(2)}${String(start + 1).slice(2)}`;

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const matches = [];
mkdirSync(join(CACHE_DIR, season), { recursive: true });
for (const [division, league] of Object.entries(DIVISIONS)) {
  const response = await fetch(`${SOURCE}/${season}/${division}.csv`, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`MARKET_DOWNLOAD_FAILED: ${season}/${division} ${response.status}`);
  const text = await response.text();
  if (text.length > 2 * 1024 * 1024) throw new Error(`MARKET_DOWNLOAD_SIZE: ${season}/${division}`);
  writeFileSync(join(CACHE_DIR, season, `${division}.csv`), text);
  matches.push(...parseSeason(text, league, seasonLabel(season)));
}

const client = createPrismaClient(url);
try {
  // Decimal odds are not a column of the receipt: expected value = probability * odds - 1.
  const candidates = await client.$queryRaw<StoredCandidate[]>`
SELECT lg.name AS competition, hteam.name AS home, ateam.name AS away, fx."kickoffUtc" AS kickoff, vr.market, vr.selection,
       ((vr."expectedValue"::numeric + 1) / NULLIF(vr."modelProbability"::numeric, 0))::float8 AS odds
FROM "ValueReceipt" vr
JOIN "Fixture" fx ON fx.id = vr."fixtureId"
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
WHERE vr.outcome = 'VALUE_CANDIDATE' AND vr."modelProbability" IS NOT NULL AND vr."expectedValue" IS NOT NULL
ORDER BY fx."kickoffUtc", vr."createdAt"`;
  const report = renderClv(candidates, matches);
  const target = join(CACHE_DIR, "clv-report.md");
  writeFileSync(target, report);
  console.log(report);
  console.log(`Отчёт: ${target}`);
} finally {
  await client.$disconnect();
}
