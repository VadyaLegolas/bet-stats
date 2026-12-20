import { isSuspiciousEdge } from "../../components/suspicious-edge";

export const QUICK_MARKETS = [
  { market: "ONE_X_TWO", label: "1X2", fields: [["HOME", "П1"], ["DRAW", "Ничья"], ["AWAY", "П2"]] },
  { market: "OVER_UNDER_2_5", label: "Тотал 2.5", fields: [["OVER_2_5", "Больше"], ["UNDER_2_5", "Меньше"]] },
  { market: "BTTS", label: "Обе забьют", fields: [["YES", "Да"], ["NO", "Нет"]] },
] as const;

export type RowFields = Readonly<Record<string, string>>;
export type Book = Readonly<{ market: string; selections: readonly Readonly<{ selection: string; decimalOdds: string }>[] }>;
export type SaveResult = Readonly<{ ok: true; candidates: number; suspicious: boolean }> | Readonly<{ ok: false; code: string }>;

const DECIMAL_PATTERN = /^\d{1,6}(?:\.\d{1,6})?$/;

function canonicalOdds(input: string): string | null {
  const value = input.trim().replace(",", ".");
  if (!DECIMAL_PATTERN.test(value) || Number(value) <= 1) return null;
  const [whole = "", fraction = ""] = value.split(".");
  const tail = fraction.replace(/0+$/, "");
  return `${whole.replace(/^0+(?=\d)/, "")}${tail ? `.${tail}` : ""}`;
}

/** A market is sent only when complete; one bad market stops the whole row, so nothing is stored half-way. */
export function readRow(fields: RowFields): Readonly<{ books: readonly Book[]; error: string | null }> {
  const books: Book[] = [];
  for (const { market, label, fields: selections } of QUICK_MARKETS) {
    if (selections.every(([selection]) => !fields[selection]?.trim())) continue;
    const odds = selections.map(([selection]) => ({ selection, decimalOdds: canonicalOdds(fields[selection] ?? "") }));
    if (odds.some((entry) => entry.decimalOdds === null)) return { books: [], error: `${label}: заполните все исходы коэффициентами больше 1.00.` };
    books.push({ market, selections: odds as Book["selections"] });
  }
  return { books, error: null };
}

export function latestForecastId(forecasts: readonly Readonly<{ id: string; cutoff: string }>[]): string | null {
  let latest: Readonly<{ id: string; cutoff: string }> | null = null;
  for (const forecast of forecasts) if (latest === null || forecast.cutoff > latest.cutoff) latest = forecast;
  return latest?.id ?? null;
}

async function call(fetchImpl: typeof fetch, url: string, body?: unknown): Promise<unknown> {
  const response = await fetchImpl(url, body === undefined
    ? { cache: "no-store" }
    : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const payload = await response.json() as { code?: string };
  if (!response.ok) throw new Error(payload.code ?? "REQUEST_FAILED");
  return payload;
}

/** The same two requests as the match page, for every filled market and each of its selections. */
export async function saveRow(fetchImpl: typeof fetch, fixtureId: string, sourceLabel: string, books: readonly Book[]): Promise<SaveResult> {
  const base = `/internal-api/fixtures/${encodeURIComponent(fixtureId)}`;
  try {
    const forecastSnapshotId = latestForecastId(await call(fetchImpl, `${base}/forecasts`) as { id: string; cutoff: string }[]);
    if (forecastSnapshotId === null) return { ok: false, code: "FORECAST_UNAVAILABLE" };
    let candidates = 0;
    let suspicious = false;
    for (const { market, selections } of books) {
      const { oddsSnapshotId } = await call(fetchImpl, `${base}/odds`, {
        oddsSnapshotId: crypto.randomUUID(), market, sourceLabel: sourceLabel.trim(), capturedAt: new Date().toISOString(), selections,
      }) as { oddsSnapshotId: string };
      for (const { selection } of selections) {
        const value = await call(fetchImpl, `${base}/value`, { forecastSnapshotId, oddsSnapshotId, market, selection }) as { outcome: string; edge: string | null };
        if (value.outcome === "VALUE_CANDIDATE") candidates += 1;
        if (isSuspiciousEdge(value.edge, market)) suspicious = true;
      }
    }
    return { ok: true, candidates, suspicious };
  } catch (error) {
    return { ok: false, code: error instanceof Error ? error.message : "REQUEST_FAILED" };
  }
}
