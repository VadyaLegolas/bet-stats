import { marketEstimate, type EnteredBook, type MarketEstimate } from "@bet-stats/domain";

import { ProbBar, PROB_OUTCOME_LABELS } from "../../components/prob-bar";

export type MarketOutcome = MarketEstimate["oneXTwo"];

/** Окно списка включает матчи, начавшиеся незадолго до его начала. */
const LIVE_MS = 4 * 60 * 60 * 1000;

/** Оценка 1X2 по введённым коэффициентам для матчей списка. undefined — данные не загрузились: строка тогда не выводится. */
export async function loadMarketOutcomes(input: { apiOrigin: string; range: { from: string; to: string }; headers: Readonly<Record<string, string>>; fetchImpl?: typeof fetch }): Promise<ReadonlyMap<string, MarketOutcome> | undefined> {
  try {
    const query = new URLSearchParams({ from: new Date(Date.parse(input.range.from) - LIVE_MS).toISOString(), to: input.range.to });
    const response = await (input.fetchImpl ?? fetch)(`${input.apiOrigin}/entered-odds?${query}`, { headers: { accept: "application/json", ...input.headers }, cache: "no-store" });
    if (!response.ok) return undefined;
    const body = await response.json() as { items: readonly (EnteredBook & { fixtureId: string })[] };
    const books = new Map<string, EnteredBook[]>();
    for (const book of body.items) books.set(book.fixtureId, [...books.get(book.fixtureId) ?? [], book]);
    return new Map([...books].map(([fixtureId, entered]) => [fixtureId, marketEstimate(entered).oneXTwo]));
  } catch {
    return undefined;
  }
}

/** Третья полоса 1X2 в строке матча: цена букмекера без маржи. */
export function MarketLine({ values, sourceLabel }: { values: readonly number[] | null; sourceLabel?: string | undefined }) {
  if (!values) return <p className="fixture-forecast-caption fixture-market-empty">Букмекер: коэффициенты не введены</p>;
  return (
    <div className="fixture-forecast fixture-forecast--market">
      <span className="fixture-forecast-caption">Букмекер без маржи{sourceLabel ? ` · ${sourceLabel}` : ""}</span>
      <ProbBar probs={values} small />
      <p className="fixture-row-numbers">
        {values.map((value, index) => (
          <span key={PROB_OUTCOME_LABELS[index]}>
            <span className="sr-only">{PROB_OUTCOME_LABELS[index]} </span>
            {value}%
          </span>
        ))}
      </p>
    </div>
  );
}
