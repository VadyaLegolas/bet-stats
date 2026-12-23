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

export const STS_SOURCE = "STS";
export type StsItem = Readonly<{ fixtureId: string; status: "FOUND" | "NOT_FOUND" | "FAILED"; odds: RowFields }>;

const STS_FAILED = "Не удалось загрузить коэффициенты STS. Попробуйте ещё раз.";
const STS_OLD_API = "Работающее приложение ещё не знает эту кнопку. Перезапустите его: stop-app.bat, затем start-app.bat.";
const STS_ERRORS: Readonly<Record<string, string>> = {
  NOT_CONFIGURED: "Не задан ключ PropLine: впишите PROPLINE_API_KEY в файл .env и перезапустите приложение.",
  KEY_REJECTED: "PropLine не принял ключ: проверьте PROPLINE_API_KEY в файле .env.",
  RATE_LIMITED: "Лимит запросов PropLine исчерпан. Попробуйте позже.",
  BUDGET_EXHAUSTED: "Дневной лимит загрузок исчерпан. Он обновится в 00:00 UTC.",
};

/** Asks for the STS prices of the coming matches; a failure is a ready message for the operator. */
export async function loadSts(fetchImpl: typeof fetch): Promise<Readonly<{ items: readonly StsItem[] }> | Readonly<{ error: string }>> {
  try {
    const response = await fetchImpl("/internal-api/fixtures/sts-odds", { method: "POST", cache: "no-store" });
    const payload = await response.json() as { items?: readonly StsItem[]; code?: string; message?: string };
    if (response.ok && Array.isArray(payload.items)) return { items: payload.items };
    // The API runs from its last start, so after an update it has no such address until a restart.
    if (response.status === 404 && payload.message?.startsWith("Cannot POST")) return { error: STS_OLD_API };
    return { error: STS_ERRORS[payload.code ?? ""] ?? STS_FAILED };
  } catch {
    return { error: STS_FAILED };
  }
}

/** Fills whole markets only. A market the operator typed into is kept; one still holding the last loaded prices is refreshed. */
export function fillRow(fields: RowFields, lastLoaded: RowFields, odds: RowFields): Readonly<{ fields: RowFields; loaded: RowFields; filled: number; kept: number }> {
  const next: Record<string, string> = { ...fields };
  const loaded: Record<string, string> = {};
  let filled = 0;
  let kept = 0;
  for (const { fields: selections } of QUICK_MARKETS) {
    const names = selections.map(([selection]) => selection);
    const untouched = names.every((name) => !fields[name]?.trim()) || names.every((name) => fields[name] === lastLoaded[name]);
    const offered = names.every((name) => odds[name]);
    if (!untouched) {
      if (offered) kept += 1;
      continue;
    }
    // A price that is no longer offered must not stay in the form as if it were current.
    for (const name of names) next[name] = loaded[name] = offered ? odds[name]! : "";
    if (offered) filled += 1;
  }
  return { fields: next, loaded, filled, kept };
}
