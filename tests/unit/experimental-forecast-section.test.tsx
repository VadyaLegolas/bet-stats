import type { ExperimentalForecastView } from "@bet-stats/domain";
import { createElement } from "../../apps/web/node_modules/react/index.js";
import { renderToStaticMarkup } from "../../apps/web/node_modules/react-dom/server.js";
import { describe, expect, it } from "vitest";

import { ExperimentalForecastSection } from "../../apps/web/app/fixtures/[fixtureId]/experimental-forecast-section.js";

const available: Extract<ExperimentalForecastView, { state: "AVAILABLE" }> = { state: "AVAILABLE", generatedAt: "2026-12-05T03:00:00.000Z", codeCommit: "abc1234", stale: false, leagueMissingResults: 0, oneXTwo: { home: 0.512, draw: 0.267, away: 0.221 }, over25: 0.608, bothTeamsScore: 0.554 };
const render = (view: ExperimentalForecastView) => renderToStaticMarkup(createElement(ExperimentalForecastSection, { view, timeZone: "UTC" }));

const HEADING = "Экспериментальная модель сил";
const DISCLAIMER = "Не прошла отложенную проверку: 11 условий из 12. Это не рекомендация к ставке.";
const FOOTER = "Не используется в расчёте ценности, оценках и журнале.";
const STALE = "Расчёт мог устареть: ему больше суток.";
const MISSING = "Прошедших матчей лиги без результата: 3. Прогноз их не учитывает.";

describe("experimental forecast section", () => {
  it("shows the three markets with the disclaimer", () => {
    const html = render(available);
    for (const text of [HEADING, DISCLAIMER, FOOTER, "П1", "Ничья", "П2", "Тотал больше 2.5", "Обе забьют", "51%", "27%", "22%", "61%", "55%", "Рассчитано: ", "5 декабря 2026", "«Обе забьют»: на прошлых сезонах не лучше частот исходов."]) expect(html).toContain(text);
    expect(html).not.toContain("Расчёт мог устареть");
    expect(html).not.toContain("без результата");
  });

  it("warns about an old calculation and missing results only when there are any", () => {
    const html = render({ ...available, stale: true, leagueMissingResults: 3 });
    expect(html).toContain(STALE);
    expect(html).toContain(MISSING);
  });

  it.each([
    ["NOT_COVERED", "Для этого матча экспериментального прогноза нет."],
    ["OUTDATED", "Расчёт старше трёх суток, цифры скрыты."],
    ["UNAVAILABLE", "Экспериментальный прогноз сейчас недоступен."],
    ["STARTED", "Матч начался: экспериментальный прогноз показывается только до начала."],
  ] as const)("shows one line and no numbers when %s", (state, line) => {
    const html = render({ state });
    for (const text of [HEADING, DISCLAIMER, line]) expect(html).toContain(text);
    expect(html).not.toContain("%");
  });
});
