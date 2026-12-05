// The holdout report: every number the design asks for, and the verdict computed by `judge`.
import type { Excluded, Match } from "./dataset.ts";
import { byModel, DECIDING_BASELINES, judge, MARKETS, meanScores, outcomeOf, pairedDifference, vectorOf, type Condition } from "./metrics.ts";
import { matchKey, type ModelId, type Prediction, type Settings } from "./walk-forward.ts";

const INFORMATIONAL: readonly ModelId[] = ["v1-full-history", "v2-full-history"];
const ORDER: readonly ModelId[] = ["strength", ...DECIDING_BASELINES, ...INFORMATIONAL];
const MARKET_NAMES = { ONE_X_TWO: "1X2", OVER_UNDER_2_5: "Тотал 2.5", BTTS: "Обе забьют" } as const;
const CONDITION_NAMES: Record<Condition["name"], string> = {
  ONE_X_TWO_BRIER: "1X2: Brier лучше минимум на 0.002, верхняя граница ниже нуля",
  ONE_X_TWO_LOG_LOSS: "1X2: log loss лучше",
  OVER_UNDER_2_5_BRIER: "Тотал 2.5: Brier хуже не более чем на 0.002",
  BTTS_BRIER: "Обе забьют: Brier хуже не более чем на 0.002",
};

/** Matches in which both clubs had played fewer than `rounds` league matches of that season. */
export function openingMatches(matches: readonly Match[], rounds = 5): Set<string> {
  const played = new Map<string, number>();
  const opening = new Set<string>();
  for (const match of [...matches].sort((left, right) => left.date.localeCompare(right.date))) {
    const keys = [match.home, match.away].map((team) => `${match.league}|${match.season}|${team}`);
    if (keys.every((key) => (played.get(key) ?? 0) < rounds)) opening.add(matchKey(match));
    for (const key of keys) played.set(key, (played.get(key) ?? 0) + 1);
  }
  return opening;
}

export function calibration(predictions: readonly Prediction[], outcomes: ReadonlyMap<string, Match>) {
  const bins = Array.from({ length: 10 }, () => ({ predicted: 0, observed: 0, count: 0 }));
  const classes = ["HOME", "DRAW", "AWAY"];
  for (const prediction of predictions) {
    const outcome = outcomeOf(outcomes.get(prediction.matchKey)!, "ONE_X_TWO");
    vectorOf(prediction, "ONE_X_TWO").forEach((probability, index) => {
      const bin = bins[Math.min(9, Math.max(0, Math.floor(probability * 10)))]!;
      bin.predicted += probability;
      bin.observed += outcome === classes[index] ? 1 : 0;
      bin.count += 1;
    });
  }
  return bins.flatMap((bin, index) => bin.count === 0 ? [] : [{ from: index / 10, to: (index + 1) / 10, count: bin.count, predicted: bin.predicted / bin.count, observed: bin.observed / bin.count }]);
}

export interface ReportInput {
  predictions: readonly Prediction[];
  matches: readonly Match[];
  excluded: readonly Excluded[];
  seasons: readonly string[];
  settings: Settings;
  dataCommit: string;
  manifestSha256: string;
  codeCommit: string;
  seed: number;
  resamples: number;
}

export function buildReport(input: ReportInput) {
  const outcomes = new Map(input.matches.map((match) => [matchKey(match), match]));
  const models = byModel(input.predictions);
  const present = ORDER.filter((model) => models.has(model));
  const of = (model: ModelId) => [...models.get(model)!.values()];
  const verdict = judge({ predictions: input.predictions, outcomes, seed: input.seed, resamples: input.resamples });
  const scores = present.flatMap((model) => MARKETS.map((market) => ({ model, market, ...meanScores(of(model), outcomes, market) })));
  const differences = present.filter((model) => model !== "strength").flatMap((baseline) => MARKETS.flatMap((market) => (["brier", "logLoss"] as const).map((metric) => ({
    baseline, market, metric, deciding: !INFORMATIONAL.includes(baseline),
    ...pairedDifference({ left: models.get("strength")!, right: models.get(baseline)!, outcomes, market, metric, seed: input.seed, resamples: input.resamples }),
  }))));
  const opening = openingMatches(input.matches.filter((match) => input.seasons.includes(match.season)));
  const evaluated = of("strength");
  const groups: [string, (prediction: Prediction) => boolean][] = [
    ...[...new Set(evaluated.map((prediction) => prediction.league))].sort().map((league): [string, (prediction: Prediction) => boolean] => [`лига ${league}`, (prediction) => prediction.league === league]),
    ...[...new Set(evaluated.map((prediction) => prediction.season))].sort().map((season): [string, (prediction: Prediction) => boolean] => [`сезон ${season}`, (prediction) => prediction.season === season]),
    ["первые пять туров", (prediction) => opening.has(prediction.matchKey)],
    ["после пяти туров", (prediction) => !opening.has(prediction.matchKey)],
  ];
  const breakdowns = groups.flatMap(([group, belongs]) => present.flatMap((model) => {
    const selected = of(model).filter(belongs);
    return selected.length === 0 ? [] : [{ group, model, ...meanScores(selected, outcomes, "ONE_X_TWO") }];
  }));
  const tables = (["strength", ...DECIDING_BASELINES] as const).map((model) => ({ model, bins: calibration(of(model), outcomes) }));
  const excluded = input.excluded.filter((entry) => input.seasons.includes(entry.season));
  const data = {
    dataCommit: input.dataCommit, manifestSha256: input.manifestSha256, codeCommit: input.codeCommit, seasons: input.seasons,
    settings: input.settings, seed: input.seed, resamples: input.resamples, verdict, scores, differences, breakdowns, calibration: tables, excluded,
  };

  const number = (value: number) => value.toFixed(5);
  const table = (header: string[], rows: string[][]) => [`| ${header.join(" | ")} |`, `|${header.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");
  const label = (model: string) => INFORMATIONAL.includes(model as ModelId) ? `${model} (справочно)` : model;
  const failed = verdict.conditions.filter((condition) => !condition.met);
  const markdown = [
    "# Модель сил команд: отложенная проверка",
    `**Вердикт: ${verdict.passed ? "прошла" : `не прошла — не выполнено условий: ${failed.length} из ${verdict.conditions.length}`}.**`,
    "Отчёт не даёт оснований для выводов о прибыльности ставок.",
    "## Что считалось",
    [`- Сезоны отложенной проверки: ${input.seasons.join(", ")}; матчей: ${evaluated.length}.`, `- Данные: openfootball \`${input.dataCommit}\`; SHA-256 манифеста \`${input.manifestSha256}\`.`, `- Код: \`${input.codeCommit}\`.`, `- Параметры: период полураспада ${input.settings.halfLifeDays} дней, κ ${input.settings.ridge}.`, `- Бутстреп по блокам «лига и ISO-неделя»: ${input.resamples} повторов, зерно ${input.seed}.`].join("\n"),
    "## Критерий",
    "Разности считаются как модель сил минус базовая: отрицательная лучше.",
    table(["Базовая", "Условие", "Разность", "95% интервал", "Выполнено"], verdict.conditions.map((condition) => [condition.baseline, CONDITION_NAMES[condition.name], number(condition.difference.mean), `${number(condition.difference.lower)} … ${number(condition.difference.upper)}`, condition.met ? "да" : "нет"])),
    "## Средние оценки",
    table(["Модель", "Рынок", "Brier", "Log loss"], scores.map((score) => [label(score.model), MARKET_NAMES[score.market], number(score.brier), number(score.logLoss)])),
    "## Все парные разности",
    table(["Базовая", "Рынок", "Метрика", "Разность", "95% интервал"], differences.map((entry) => [label(entry.baseline), MARKET_NAMES[entry.market], entry.metric, number(entry.mean), `${number(entry.lower)} … ${number(entry.upper)}`])),
    "## Разбивки (1X2, только для сведения)",
    table(["Группа", "Модель", "Матчей", "Brier", "Log loss"], breakdowns.map((entry) => [entry.group, label(entry.model), String(entry.matches), number(entry.brier), number(entry.logLoss)])),
    "## Калибровка 1X2 (все три исхода вместе)",
    table(["Модель", "Вероятность", "Случаев", "Средний прогноз", "Частота"], tables.flatMap((entry) => entry.bins.map((bin) => [entry.model, `${bin.from.toFixed(1)}–${bin.to.toFixed(1)}`, String(bin.count), bin.predicted.toFixed(3), bin.observed.toFixed(3)]))),
    "## Исключённые матчи",
    excluded.length === 0 ? "Нет." : table(["Лига", "Сезон", "Дата", "Матч", "Причина"], excluded.map((entry) => [entry.league, entry.season, entry.date, `${entry.home} – ${entry.away}`, entry.reason])),
  ].join("\n\n");
  return { data, markdown: `${markdown}\n` };
}

/** The holdout runs once, on committed parameters and code. */
export function assertHoldoutAllowed(state: { parametersTracked: boolean; uncommitted: readonly string[]; resultExists: boolean }): void {
  if (state.resultExists) throw new Error("STRENGTH_HOLDOUT_ALREADY_RUN");
  if (!state.parametersTracked) throw new Error("STRENGTH_PARAMETERS_NOT_COMMITTED");
  if (state.uncommitted.length > 0) throw new Error(`STRENGTH_UNCOMMITTED_CHANGES: ${state.uncommitted.join(", ")}`);
}
