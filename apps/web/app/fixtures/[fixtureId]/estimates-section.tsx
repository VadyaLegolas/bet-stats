"use client";

import { marketEstimate, type EnteredBook, type ExperimentalForecastView, type ForecastResponseDto } from "@bet-stats/domain";
import { useEffect, useState } from "react";

import { formatInstant } from "../../../components/time-format";

/** Sent by the odds form, so that the market row follows a saved book without reloading the page. */
export const ODDS_SAVED_EVENT = "bet-stats:odds-saved";

const percent = (value: number | undefined) => value === undefined ? "—" : `${Math.round(value * 100)}%`;
const COLUMNS = ["П1", "Ничья", "П2", "Тотал больше 2.5", "Обе забьют"] as const;

export function EstimatesSection({ fixtureId, forecast, experimental, books, timeZone }: {
  fixtureId: string; forecast: ForecastResponseDto | undefined; experimental: ExperimentalForecastView; books: readonly EnteredBook[]; timeZone: string;
}) {
  const [entered, setEntered] = useState(books);
  useEffect(() => {
    const add = (event: Event) => {
      const book = (event as CustomEvent<EnteredBook & { fixtureId?: string }>).detail;
      if (book.fixtureId === fixtureId) setEntered((current) => [...current, book]);
    };
    window.addEventListener(ODDS_SAVED_EVENT, add);
    return () => window.removeEventListener(ODDS_SAVED_EVENT, add);
  }, [fixtureId]);

  const market = marketEstimate(entered);
  const main = (name: "ONE_X_TWO" | "OVER_UNDER_2_5" | "BTTS", selection: string) => forecast?.probabilities[name].find((event) => event.selection === selection)?.probability;
  const second = experimental.state === "AVAILABLE" ? experimental : undefined;
  const rows = [
    ["Основная модель", [main("ONE_X_TWO", "HOME"), main("ONE_X_TWO", "DRAW"), main("ONE_X_TWO", "AWAY"), main("OVER_UNDER_2_5", "OVER_2_5"), main("BTTS", "YES")]],
    ["Экспериментальная", [second?.oneXTwo.home, second?.oneXTwo.draw, second?.oneXTwo.away, second?.over25, second?.bothTeamsScore]],
    ["Букмекер без маржи", [market.oneXTwo?.home, market.oneXTwo?.draw, market.oneXTwo?.away, market.over25?.probability, market.bothTeamsScore?.probability]],
  ] as const;
  const sources = [["1X2", market.oneXTwo], ["тотал 2.5", market.over25], ["обе забьют", market.bothTeamsScore]] as const;
  const known = sources.flatMap(([label, price]) => price ? [`${label}: ${price.sourceLabel}, ${formatInstant(price.enteredAt, timeZone)}`] : []);

  return (
    <section aria-labelledby="estimates-heading" className="panel panel--wrap">
      <h2 id="estimates-heading">Три оценки рядом</h2>
      <div className="evidence-table-scroll" role="region" aria-label="Три оценки рядом — таблица" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Оценка</th>{COLUMNS.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>{rows.map(([label, values]) => <tr key={label}><th scope="row">{label}</th>{values.map((value, index) => <td key={COLUMNS[index]}>{percent(value)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p>
        {known.length > 0 ? `Букмекер — по введённым вами коэффициентам (${known.join("; ")}). Цена могла измениться.` : "Чтобы появилась строка букмекера, введите коэффициенты этого матча."}
      </p>
      <p>На прошлых сезонах оценка букмекера была точнее обеих моделей. Это не совет к ставке.</p>
    </section>
  );
}
