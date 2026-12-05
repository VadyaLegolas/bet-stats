import type { ExperimentalListView } from "@bet-stats/domain";

import { ProbBar, PROB_OUTCOME_LABELS } from "../../components/prob-bar";
import { formatInstant } from "../../components/time-format";

/** Вторая полоса 1X2 в строке матча: модель сил, не прошедшая отложенную проверку. */
export function ExperimentalLine({ values, leagueMissingResults }: { values: readonly number[]; leagueMissingResults: number }) {
  return (
    <div className="fixture-forecast fixture-forecast--experimental">
      <span className="fixture-forecast-caption">Эксперимент</span>
      <ProbBar probs={values} small />
      <p className="fixture-row-numbers">
        {values.map((value, index) => (
          <span key={PROB_OUTCOME_LABELS[index]}>
            <span className="sr-only">{PROB_OUTCOME_LABELS[index]} </span>
            {value}%
          </span>
        ))}
      </p>
      {leagueMissingResults > 0 ? <p className="fixture-forecast-caption">Без результата в лиге: {leagueMissingResults}</p> : null}
    </div>
  );
}

/** Одно предупреждение над списком; молчит, пока экспериментальных цифр в списке нет. */
export function ExperimentalListNotice({ view, shown, timeZone }: { view: ExperimentalListView; shown: number; timeZone: string }) {
  if (view.state === "OUTDATED") return <p className="notice">Экспериментальная модель сил: расчёт старше трёх суток, цифры скрыты.</p>;
  if (view.state !== "AVAILABLE" || shown === 0) return null;
  return (
    <p className="notice notice--danger">
      Полоса «Эксперимент» — модель сил, она не прошла отложенную проверку: 11 условий из 12. Это не рекомендация к ставке; в расчёте ценности, оценках и журнале она не участвует. Рассчитано:{" "}
      <time dateTime={view.generatedAt}>{formatInstant(view.generatedAt, timeZone)}</time>.
      {view.stale ? " Расчёт мог устареть: ему больше суток." : null}
    </p>
  );
}
