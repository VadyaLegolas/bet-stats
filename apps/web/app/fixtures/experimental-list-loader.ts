import type { ExperimentalListItem, ExperimentalListView } from "@bet-stats/domain";

/**
 * Серверная загрузка экспериментальных прогнозов для списка. Не бросает исключений: сбой не должен ломать список.
 * Всё, что не распознано, превращается в UNAVAILABLE — непроверенные числа не показываются.
 */

const UNAVAILABLE: ExperimentalListView = { state: "UNAVAILABLE" };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isProbability = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

function isItem(value: unknown): value is ExperimentalListItem {
  if (!isRecord(value) || typeof value.fixtureId !== "string" || typeof value.leagueMissingResults !== "number" || !isRecord(value.oneXTwo)) return false;
  return isProbability(value.oneXTwo.home) && isProbability(value.oneXTwo.draw) && isProbability(value.oneXTwo.away);
}

function parseView(body: unknown): ExperimentalListView {
  if (!isRecord(body)) return UNAVAILABLE;
  if (body.state === "OUTDATED") return { state: "OUTDATED" };
  const { generatedAt, stale, items } = body;
  if (body.state !== "AVAILABLE" || typeof generatedAt !== "string" || typeof stale !== "boolean" || !Array.isArray(items) || !items.every(isItem)) return UNAVAILABLE;
  return { state: "AVAILABLE", generatedAt, stale, items };
}

export async function loadExperimentalList(input: { apiOrigin: string; headers: Readonly<Record<string, string>>; fetchImpl?: typeof fetch }): Promise<ExperimentalListView> {
  try {
    const response = await (input.fetchImpl ?? fetch)(`${input.apiOrigin}/experimental-forecasts`, { headers: { accept: "application/json", ...input.headers }, cache: "no-store" });
    return response.ok ? parseView(await response.json()) : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}
