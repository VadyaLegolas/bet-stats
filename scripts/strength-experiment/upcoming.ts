// Experimental forecasts of upcoming matches beside the application's own. Computes no score and no metric: the
// season stays unseen for the recheck declared in docs/superpowers/specs/2026-12-05-strength-model-recheck-design.md.
import type { AliasTable, LeagueCode, Match } from "./dataset.ts";
import { predictStrength, type Prediction, type Settings } from "./walk-forward.ts";

export const CURRENT_SEASON = "2026-27";

type Markets = Pick<Prediction, "oneXTwo" | "over25" | "btts">;
export interface CurrentForecast extends Markets { modelVersion: string; kind: string; cutoff: string }
export interface UpcomingFixture { fixtureId: string; league: LeagueCode; kickoffUtc: string; home: string; away: string; homeName: string; awayName: string; current: CurrentForecast | null }
export interface UpcomingRow extends UpcomingFixture { strength: Markets }
export interface Completeness { league: LeagueCode; played: number; missing: number }

const RESULT_DUE_MS = 3 * 3_600_000;
const CALLED_OFF: readonly string[] = ["CANCELLED", "POSTPONED"];

/**
 * A match is played when its latest result is final. The fixture status is not evidence either way: results sync stores
 * the result and leaves the status as the last fixtures sync wrote it.
 */
export function classifyFixture(input: { status: string; kickoffMs: number; result: { status: string; homeGoals: number | null; awayGoals: number | null } | undefined; nowMs: number; horizonMs: number }): "played" | "missing" | "upcoming" | "ignored" {
  const { result, kickoffMs, nowMs } = input;
  const started = kickoffMs <= nowMs;
  if (started && result?.status === "FINISHED" && result.homeGoals !== null && result.awayGoals !== null) return "played";
  if (CALLED_OFF.includes(input.status)) return "ignored";
  if (started) return kickoffMs < nowMs - RESULT_DUE_MS ? "missing" : "ignored";
  return kickoffMs < input.horizonMs ? "upcoming" : "ignored";
}

export function clubResolver(history: AliasTable, database: AliasTable): (league: LeagueCode, name: string) => string {
  return (league, name) => {
    const table = { ...history[league], ...database[league] };
    if (!Object.hasOwn(table, name)) throw new Error(`STRENGTH_UNKNOWN_TEAM: ${league} ${name}`);
    return table[name]!;
  };
}

/** One walk-forward step per fixture date, so a placeholder score of one date can never enter another date's fit. */
export function predictUpcoming(input: { history: readonly Match[]; played: readonly Match[]; fixtures: readonly UpcomingFixture[]; settings: Settings }): UpcomingRow[] {
  const dates = [...new Set(input.fixtures.map((fixture) => fixture.kickoffUtc.slice(0, 10)))].sort();
  const results = new Map<string, Markets>();
  for (const date of dates) {
    const today = input.fixtures.filter((fixture) => fixture.kickoffUtc.slice(0, 10) === date);
    const placeholders: Match[] = today.map((fixture) => ({ league: fixture.league, season: CURRENT_SEASON, date, home: fixture.home, away: fixture.away, homeGoals: 0, awayGoals: 0 }));
    const wanted = new Set(placeholders);
    const known = [...input.history, ...input.played.filter((match) => match.date < date)];
    const predictions = predictStrength({ matches: [...known, ...placeholders], seasons: [CURRENT_SEASON], settings: input.settings, only: (match) => wanted.has(match) });
    for (const prediction of predictions) {
      const fixture = today.find((entry) => prediction.league === entry.league && prediction.matchKey.endsWith(`|${entry.home}|${entry.away}`));
      if (fixture) results.set(fixture.fixtureId, { oneXTwo: prediction.oneXTwo, over25: prediction.over25, btts: prediction.btts });
    }
  }
  return [...input.fixtures]
    .sort((left, right) => left.kickoffUtc.localeCompare(right.kickoffUtc) || left.fixtureId.localeCompare(right.fixtureId))
    .map((fixture) => {
      const strength = results.get(fixture.fixtureId);
      if (!strength) throw new Error(`STRENGTH_NO_FORECAST: ${fixture.fixtureId}`);
      return { ...fixture, strength };
    });
}

const LEAGUE_NAMES: Record<LeagueCode, string> = { "en.1": "Англия", "es.1": "Испания", "de.1": "Германия", "it.1": "Италия", "fr.1": "Франция" };
const escape = (value: string) => value.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]!);
const percent = (value: number) => `${Math.round(value * 100)}`;

export function renderUpcoming(input: { rows: readonly UpcomingRow[]; generatedAt: string; settings: Settings; codeCommit: string; timeZone: string; completeness: readonly Completeness[] }): string {
  const when = new Intl.DateTimeFormat("ru-RU", { timeZone: input.timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const day = new Intl.DateTimeFormat("ru-RU", { timeZone: input.timeZone, weekday: "long", day: "numeric", month: "long" });
  const cells = (markets: Markets | null) => markets === null
    ? `<td colspan="3" class="none">нет прогноза приложения</td>`
    : `<td>${markets.oneXTwo.map(percent).join(" / ")}</td><td>${percent(markets.over25[0])}</td><td>${percent(markets.btts[0])}</td>`;
  const groups = new Map<string, UpcomingRow[]>();
  for (const row of input.rows) {
    const key = day.format(new Date(row.kickoffUtc));
    groups.set(key, [...groups.get(key) ?? [], row]);
  }
  const missing = input.completeness.filter((entry) => entry.missing > 0);
  const warning = missing.length === 0 ? "" : `<p class="warn"><strong>Данные неполные:</strong> ${missing.map((entry) => `${LEAGUE_NAMES[entry.league]} — ${entry.missing} прошедших матчей без результата (со счётом ${entry.played})`).join("; ")}. Подгрузите результаты в приложении и постройте отчёт заново.</p>`;
  const sections = [...groups].map(([title, rows]) => `<h2>${escape(title)}</h2>
<div class="scroll"><table>
<thead><tr><th rowspan="2">Матч</th><th colspan="3">Модель сил (эксперимент), %</th><th colspan="3">Приложение сейчас, %</th></tr>
<tr><th>П1 / Х / П2</th><th>ТБ 2.5</th><th>Обе забьют</th><th>П1 / Х / П2</th><th>ТБ 2.5</th><th>Обе забьют</th></tr></thead>
<tbody>
${rows.map((row) => `<tr><th scope="row">${escape(row.homeName)} – ${escape(row.awayName)}<small>${LEAGUE_NAMES[row.league]}, ${escape(when.format(new Date(row.kickoffUtc)))}${row.current ? ` · ${escape(row.current.modelVersion)}, ${escape(row.current.kind)}` : ""}</small></th>${cells(row.strength)}${cells(row.current)}</tr>`).join("\n")}
</tbody></table></div>`).join("\n");
  return `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Модель сил: ближайшие матчи</title>
<style>
:root{color-scheme:light dark}body{font:15px/1.45 system-ui,sans-serif;margin:0 auto;max-width:68rem;padding:1rem}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #8886;padding:.4rem .5rem;text-align:center;white-space:nowrap}
th[scope=row]{text-align:left;white-space:normal}small{display:block;font-weight:400;opacity:.7}.scroll{overflow-x:auto}
.warn{border:2px solid #c60;padding:.6rem .8rem;border-radius:.4rem}.none{opacity:.6}
</style></head><body>
<h1>Модель сил команд: ближайшие матчи</h1>
<p class="warn"><strong>Экспериментальная модель.</strong> Она не прошла объявленную проверку: 11 условий из 12. В 1X2 на сезонах 2024-25 и 2025-26 она точнее нынешней, в «Обе забьют» преимущества перед простыми частотами нет. С коэффициентами букмекеров она не сравнивалась. Вероятности — оценки, а не гарантии; на ставках можно потерять деньги.</p>
${warning}
<p>Построено ${escape(input.generatedAt)} · код ${escape(input.codeCommit)} · период полураспада ${input.settings.halfLifeDays} дней, κ ${input.settings.ridge} · время: ${escape(input.timeZone)}. Еврокубки не входят.</p>
${sections || "<p>Ближайших матчей топ-5 лиг в окне нет.</p>"}
</body></html>
`;
}
