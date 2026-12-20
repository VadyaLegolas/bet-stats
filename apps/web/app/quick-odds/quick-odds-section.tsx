import { QuickOddsForm, type QuickMatch } from "./quick-odds-form";

const DAY_MS = 86_400_000;
type Fixture = { id: string; status: string; kickoff: string; competition: { name: string }; teams: { home: { name: string }; away: { name: string } }; forecast?: unknown };

/** Matches of the next seven days that already have a forecast; null when the list cannot be read. */
export async function loadMatches(): Promise<readonly QuickMatch[] | null> {
  try {
    const now = Date.now();
    const query = new URLSearchParams({ from: new Date(now).toISOString(), to: new Date(now + 7 * DAY_MS).toISOString(), timezone: "UTC" });
    const response = await fetch(`${process.env.API_ORIGIN ?? "http://127.0.0.1:3001"}/fixtures?${query}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const { items } = await response.json() as { items: readonly Fixture[] };
    return items
      .filter((item) => item.status === "SCHEDULED" && item.forecast && Date.parse(item.kickoff) > now)
      .map((item) => ({ id: item.id, home: item.teams.home.name, away: item.teams.away.name, competition: item.competition.name, kickoff: item.kickoff }));
  } catch {
    return null;
  }
}

// Synchronous on purpose: the page awaits the data, so it renders with renderToStaticMarkup too.
export function QuickOddsSection({ matches }: { matches: readonly QuickMatch[] | null }) {
  return (
    <details className="panel panel--stack">
      <summary>Быстрый ввод коэффициентов</summary>
      {matches === null ? <p role="alert">Не удалось загрузить матчи для ввода.</p>
        : matches.length === 0 ? <p>На ближайшие 7 дней нет матчей с выпущенным прогнозом.</p>
          : <QuickOddsForm matches={matches} />}
    </details>
  );
}
