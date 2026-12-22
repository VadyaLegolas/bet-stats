import type { PrismaClient } from "@bet-stats/database";

type Cell = string | number | null;

/** Text a spreadsheet would evaluate; a plain negative number stays a number. */
const FORMULA_PATTERN = /^[=+@\t\r]|^-(?!\d+(\.\d+)?$)/;

function cell(value: Cell): string {
  if (value === null) return "";
  const text = typeof value === "string" && FORMULA_PATTERN.test(value) ? `'${value}` : String(value);
  return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Semicolons and a BOM: Excel with a Russian locale then opens the file in columns and keeps the names readable. */
export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}

export interface ExportChain {
  readonly kickoffAt: string; readonly competition: string; readonly homeTeam: string; readonly awayTeam: string; readonly market: string; readonly selection: string;
  readonly rows: readonly Readonly<{
    recordedAt: string; status: string; stakeMode: string; kellyFraction: string | null; stakeUnits: string | null;
    decimalOdds: string; modelProbability: string; outcome: string | null; resultUnits: string | null;
  }>[];
}

export function tradesCsv(chains: readonly ExportChain[]): string {
  return toCsv(
    ["kickoff_utc", "competition", "home", "away", "market", "selection", "recorded_at", "status", "stake_mode", "kelly_fraction", "stake_units", "decimal_odds", "model_probability", "outcome", "result_units"],
    chains.flatMap((chain) => chain.rows.map((row) => [
      chain.kickoffAt, chain.competition, chain.homeTeam, chain.awayTeam, chain.market, chain.selection,
      row.recordedAt, row.status, row.stakeMode, row.kellyFraction, row.stakeUnits, row.decimalOdds, row.modelProbability, row.outcome, row.resultUnits,
    ])),
  );
}

export interface ExportForecast {
  readonly kickoffAt: Date; readonly competition: string; readonly homeTeam: string; readonly awayTeam: string;
  readonly kind: string; readonly modelVersion: string; readonly cutoff: Date; readonly probabilities: unknown;
  readonly homeGoals: number | null; readonly awayGoals: number | null;
}

const PROBABILITY_COLUMNS = [
  ["p_home", "ONE_X_TWO", "HOME"], ["p_draw", "ONE_X_TWO", "DRAW"], ["p_away", "ONE_X_TWO", "AWAY"],
  ["p_over_2_5", "OVER_UNDER_2_5", "OVER_2_5"], ["p_under_2_5", "OVER_UNDER_2_5", "UNDER_2_5"],
  ["p_btts_yes", "BTTS", "YES"], ["p_btts_no", "BTTS", "NO"],
] as const;

function probability(stored: unknown, market: string, selection: string): number | null {
  const entries = (stored as Record<string, unknown> | null)?.[market];
  if (!Array.isArray(entries)) return null;
  const found = (entries as { selection?: unknown; probability?: unknown }[]).find((entry) => entry.selection === selection);
  return typeof found?.probability === "number" ? found.probability : null;
}

export function forecastsCsv(forecasts: readonly ExportForecast[]): string {
  return toCsv(
    ["kickoff_utc", "competition", "home", "away", "kind", "model_version", "cutoff_utc", ...PROBABILITY_COLUMNS.map(([name]) => name), "home_goals", "away_goals"],
    // Early snapshots stored no probabilities at all; a line of empty cells would only skew a spreadsheet count.
    forecasts.filter((row) => probability(row.probabilities, "ONE_X_TWO", "HOME") !== null).map((row) => [
      row.kickoffAt.toISOString(), row.competition, row.homeTeam, row.awayTeam, row.kind, row.modelVersion, row.cutoff.toISOString(),
      ...PROBABILITY_COLUMNS.map(([, market, selection]) => probability(row.probabilities, market, selection)),
      row.homeGoals, row.awayGoals,
    ]),
  );
}

/** Every issued production forecast with the latest result version of its match. "kickoffUtc" already holds the UTC wall clock. */
export async function loadExportForecasts(client: PrismaClient): Promise<readonly ExportForecast[]> {
  return client.$queryRaw<ExportForecast[]>`
SELECT fx."kickoffUtc" AS "kickoffAt", lg.name AS competition, hteam.name AS "homeTeam", ateam.name AS "awayTeam",
       fs.kind::text AS kind, fs."modelVersion", (fs.cutoff AT TIME ZONE 'UTC') AS cutoff, fs.probabilities,
       result."homeGoals", result."awayGoals"
FROM "ForecastSnapshot" fs
JOIN "Fixture" fx ON fx.id = fs."fixtureId"
JOIN "Team" hteam ON hteam.id = fx."homeTeamId"
JOIN "Team" ateam ON ateam.id = fx."awayTeamId"
JOIN "League" lg ON lg.id = fx."leagueId"
LEFT JOIN LATERAL (
  SELECT rv."homeGoals", rv."awayGoals" FROM "ResultVersion" rv WHERE rv."fixtureId" = fs."fixtureId" ORDER BY rv.revision DESC LIMIT 1
) result ON true
WHERE fs.state = 'ISSUED' AND fs.origin = 'PRODUCTION'
ORDER BY fx."kickoffUtc", fs."fixtureId", fs."createdAt"`;
}
