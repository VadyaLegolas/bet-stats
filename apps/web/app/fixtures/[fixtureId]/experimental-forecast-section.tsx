import type { ExperimentalForecastView } from "@bet-stats/domain";

import { formatInstant } from "../../../components/time-format";

/**
 * Вероятности модели сил, не прошедшей отложенную проверку. Отдельная секция: она не участвует в расчёте
 * ценности, оценках и журнале, поэтому не принимает коэффициентов и ничего не отправляет.
 */

const LINES: Record<Exclude<ExperimentalForecastView["state"], "AVAILABLE">, string> = {
  NOT_COVERED: "Для этого матча экспериментального прогноза нет.",
  OUTDATED: "Расчёт старше трёх суток, цифры скрыты.",
  UNAVAILABLE: "Экспериментальный прогноз сейчас недоступен.",
  STARTED: "Матч начался: экспериментальный прогноз показывается только до начала.",
};

const percent = (value: number) => `${Math.round(value * 100)}%`;

function Values({ view, timeZone }: { view: Extract<ExperimentalForecastView, { state: "AVAILABLE" }>; timeZone: string }) {
  const markets = [["П1", view.oneXTwo.home], ["Ничья", view.oneXTwo.draw], ["П2", view.oneXTwo.away], ["Тотал больше 2.5", view.over25], ["Обе забьют", view.bothTeamsScore]] as const;
  return (
    <>
      <p>Рассчитано: <time dateTime={view.generatedAt}>{formatInstant(view.generatedAt, timeZone)}</time></p>
      {view.stale ? <p role="status" className="notice">Расчёт мог устареть: ему больше суток.</p> : null}
      {view.leagueMissingResults > 0 ? <p role="status" className="notice">Прошедших матчей лиги без результата: {view.leagueMissingResults}. Прогноз их не учитывает.</p> : null}
      <dl>{markets.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{percent(value)}</dd></div>)}</dl>
      <p>«Обе забьют»: на прошлых сезонах не лучше частот исходов.</p>
    </>
  );
}

export function ExperimentalForecastSection({ view, timeZone }: { view: ExperimentalForecastView; timeZone: string }) {
  return (
    <section aria-labelledby="experimental-forecast-heading" className="panel panel--wrap">
      <h2 id="experimental-forecast-heading">Экспериментальная модель сил</h2>
      <p className="notice notice--danger">Не прошла отложенную проверку: 11 условий из 12. Это не рекомендация к ставке.</p>
      {view.state === "AVAILABLE" ? <Values view={view} timeZone={timeZone} /> : <p>{LINES[view.state]}</p>}
      <p>Не используется в расчёте ценности, оценках и журнале.</p>
    </section>
  );
}
