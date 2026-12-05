import type { ExperimentalForecastView } from "@bet-stats/domain";

/**
 * Серверная загрузка экспериментального блока. Не бросает исключений: сбой блока не должен ломать страницу матча.
 * Всё, что не распознано, превращается в UNAVAILABLE — непроверенные числа не показываются.
 */

const UNAVAILABLE: ExperimentalForecastView = { state: "UNAVAILABLE" };
const EMPTY_STATES = ["NOT_COVERED", "OUTDATED", "UNAVAILABLE", "STARTED"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isProbability = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

function parseView(body: unknown): ExperimentalForecastView {
  if (!isRecord(body)) return UNAVAILABLE;
  const empty = EMPTY_STATES.find((state) => state === body.state);
  if (empty) return { state: empty };
  const { generatedAt, codeCommit, stale, leagueMissingResults, oneXTwo, over25, bothTeamsScore } = body;
  if (body.state !== "AVAILABLE" || typeof generatedAt !== "string" || typeof codeCommit !== "string" || typeof stale !== "boolean" || typeof leagueMissingResults !== "number") return UNAVAILABLE;
  if (!isRecord(oneXTwo) || !isProbability(oneXTwo.home) || !isProbability(oneXTwo.draw) || !isProbability(oneXTwo.away) || !isProbability(over25) || !isProbability(bothTeamsScore)) return UNAVAILABLE;
  return { state: "AVAILABLE", generatedAt, codeCommit, stale, leagueMissingResults, oneXTwo: { home: oneXTwo.home, draw: oneXTwo.draw, away: oneXTwo.away }, over25, bothTeamsScore };
}

export async function loadExperimentalForecast(input: { apiOrigin: string; fixtureId: string; headers: Readonly<Record<string, string>>; fetchImpl?: typeof fetch }): Promise<ExperimentalForecastView> {
  try {
    const response = await (input.fetchImpl ?? fetch)(`${input.apiOrigin}/fixtures/${encodeURIComponent(input.fixtureId)}/experimental-forecast`, { headers: { accept: "application/json", ...input.headers }, cache: "no-store" });
    return response.ok ? parseView(await response.json()) : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}
