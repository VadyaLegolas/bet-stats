import { describe, expect, it } from "vitest";

import {
  DIXON_COLES_CONFIG,
  FORECAST_CONFIG,
  FORECAST_CONFIG_VERSION_BY_MODEL,
  forecastConfigHashFor,
} from "../../packages/domain/src/forecast/config.js";
import { CALIBRATION_CONFIG, CALIBRATION_CONFIG_HASH } from "../../packages/domain/src/calibration/config.js";
import { DIXON_COLES_CONVENTION } from "../../packages/domain/src/forecast/dixon-coles.js";
import { DEFAULT_FORECAST_MODEL_VERSION } from "../../packages/domain/src/forecast/model-version.js";
import { MODEL_CARD, MODEL_CARD_SECTION_IDS } from "../../packages/domain/src/methodology/model-card.js";
import { ODDS_RATIO_CLV_POLICY_VERSION } from "../../packages/domain/src/evaluation/clv.js";
import { NO_VIG_CLV_POLICY_VERSION } from "../../packages/domain/src/evaluation/no-vig-clv.js";
import { MARKET_SELECTIONS } from "../../packages/domain/src/odds/contract.js";
import { AH_LINES_VERSION } from "../../packages/domain/src/markets/ah-lines.js";
import { AH_SETTLEMENT_VERSION } from "../../packages/domain/src/markets/asian-handicap.js";
import { EXACT_SCORE_BUCKETS_VERSION } from "../../packages/domain/src/markets/exact-score.js";
import { EXACT_SCORE_SETTLEMENT_VERSION } from "../../packages/domain/src/markets/settlement.js";
import { SCORE_MATRIX_REDERIVED_TOLERANCE, SCORE_MATRIX_VERSION } from "../../packages/domain/src/markets/score-matrix.js";
import { FLAT_ONE_UNIT_V2_POLICY_VERSION } from "../../packages/domain/src/evaluation/financial.js";
import { PUSH_AWARE_EV_POLICY_VERSION } from "../../packages/domain/src/value/extended-decision.js";
import { JOURNAL_KELLY_VERSION, JOURNAL_POLICY_V1, JOURNAL_SCHEDULE_VOID_RULE } from "../../packages/domain/src/journal/policy.js";

describe("model card v1.8.0", () => {
  it("names the dixon-coles hybrid and keeps the previous sections, with calibration between evaluation and responsible use", () => {
    expect(MODEL_CARD.version).toBe("model-card-v1.8.0");
    expect(MODEL_CARD.effectiveDate).toBe("2026-12-22");
    expect([...MODEL_CARD_SECTION_IDS]).toEqual(["inputs", "dixon-coles", "what-is-excluded", "confidence", "limitations", "evaluation", "calibration", "extended-markets", "clv", "journal", "responsible-use"]);
    expect(MODEL_CARD.forecast.dixonColes.integration).toBe("hybrid-elo-form-poisson-with-tau");
    expect(MODEL_CARD.forecast.dixonColes.integration).not.toBe("dixon-coles");
  });

  it("tracks the production default and its config identity", () => {
    expect(MODEL_CARD.currentModel.modelVersion).toBe(DEFAULT_FORECAST_MODEL_VERSION);
    expect(MODEL_CARD.currentModel.modelVersion).toBe("dixon-coles-ensemble-v2");
    expect(MODEL_CARD.currentModel.configVersion).toBe(FORECAST_CONFIG_VERSION_BY_MODEL[DEFAULT_FORECAST_MODEL_VERSION]);
    expect(MODEL_CARD.currentModel.configVersion).toBe("forecast-config-v3");
    expect(MODEL_CARD.currentModel.configHash).toBe(forecastConfigHashFor(DEFAULT_FORECAST_MODEL_VERSION));
    expect(MODEL_CARD.currentModel.configHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("publishes the pinned tau convention and all four formulas", () => {
    const { dixonColes } = MODEL_CARD.forecast;
    expect(dixonColes.convention).toBe(DIXON_COLES_CONVENTION);
    expect(dixonColes.convention).toBe("tau-1x2-v1");
    for (const formula of ["τ(0,0)=1−λh·λa·ρ", "τ(1,0)=1+λa·ρ", "τ(0,1)=1+λh·ρ", "τ(1,1)=1−ρ"]) {
      expect(dixonColes.tau).toContain(formula);
    }
    expect(dixonColes.rhoBounds).toBe("max(−1/λh, −1/λa) < ρ < min(1/(λh·λa), 1)");
  });

  it("derives rho policy from the frozen config instead of hardcoding it", () => {
    const estimation = DIXON_COLES_CONFIG.dixonColes.estimation;
    expect(MODEL_CARD.forecast.dixonColes.rhoPolicy).toEqual({
      method: estimation.method,
      windowDays: estimation.windowDays,
      minLeagueMatches: estimation.minLeagueMatches,
      minPooledMatches: estimation.minPooledMatches,
      fallback: estimation.fallback,
    });
    expect(MODEL_CARD.forecast.dixonColes.rhoPolicy).toEqual({
      method: "mle-low-score-v1",
      windowDays: 730,
      minLeagueMatches: 150,
      minPooledMatches: 300,
      fallback: "zero",
    });
  });

  it("states the O/U 2.5 neutrality and the hybrid limitation in plain text", () => {
    const text = MODEL_CARD.forecast.dixonColes.effects.join(" ");
    const limitations = MODEL_CARD.forecast.dixonColes.limitations.join(" ");
    expect(text).toContain("тотала 2.5 нейтрален");
    expect(limitations).toContain("гибридная");
    expect(limitations).toContain("не полный DC-refit");
    expect(limitations).toContain("ρ = 0");
    expect(limitations).toMatch(/не гарантия лучших вероятностей/u);
  });

  it("keeps V1 available for rollback and comparison", () => {
    expect(MODEL_CARD.alternatives.map(({ modelVersion }) => modelVersion)).toEqual(["dixon-coles-ensemble-v1", "poisson-ensemble-v1"]);
    expect(MODEL_CARD.alternatives[1]).toEqual({
      modelVersion: "poisson-ensemble-v1",
      configVersion: FORECAST_CONFIG.version,
      configHash: forecastConfigHashFor("poisson-ensemble-v1"),
      role: "ROLLBACK_AND_COMPARISON",
    });
    expect(MODEL_CARD.alternatives[1]!.configHash).toBe(forecastConfigHashFor("poisson-ensemble-v1"));
  });

  it("records the model change without rewriting historical receipts", () => {
    const latest = MODEL_CARD.changeHistory[4]!;
    expect(latest.version).toBe("model-card-v1.4.0");
    expect(latest.effectiveDate).toBe("2026-11-25");
    for (const version of [AH_LINES_VERSION, AH_SETTLEMENT_VERSION, EXACT_SCORE_BUCKETS_VERSION, PUSH_AWARE_EV_POLICY_VERSION, SCORE_MATRIX_VERSION, FLAT_ONE_UNIT_V2_POLICY_VERSION]) {
      expect(latest.affected).toContain(version);
    }
    expect(latest.summary).toContain("азиатский гандикап и точный счёт");
    expect(latest.interpretation).toContain("Выданные снимки не переписаны.");
    expect(latest.interpretation).toContain("Три основных рынка, их калибровка и оценка не изменены.");
    const clvEntry = MODEL_CARD.changeHistory[5]!;
    expect(clvEntry.version).toBe("model-card-v1.3.0");
    expect(clvEntry.effectiveDate).toBe("2026-11-24");
    expect(clvEntry.affected).toContain(NO_VIG_CLV_POLICY_VERSION);
    expect(clvEntry.interpretation).toContain("не переписаны");
    expect(clvEntry.interpretation).toContain("при чтении");
    const calibrationEntry = MODEL_CARD.changeHistory[6]!;
    expect(calibrationEntry.version).toBe("model-card-v1.2.0");
    expect(calibrationEntry.affected).toContain("calibration-config-v1");
    expect(calibrationEntry.interpretation).toContain("не переписаны");
    expect(calibrationEntry.interpretation).toContain("при чтении");
    const previous = MODEL_CARD.changeHistory[7]!;
    expect(previous.version).toBe("model-card-v1.1.0");
    expect(previous.affected).toContain("dixon-coles-ensemble-v1");
    expect(previous.affected).toContain("poisson-ensemble-v1");
    expect(previous.interpretation).toContain("не переписаны");
    expect(MODEL_CARD.changeHistory.map((entry) => entry.version)).toEqual(["model-card-v1.8.0", "model-card-v1.7.0", "model-card-v1.6.0", "model-card-v1.5.0", "model-card-v1.4.0", "model-card-v1.3.0", "model-card-v1.2.0", "model-card-v1.1.0", "model-card-v1.0.0", "model-card-v0.9.0"]);
    const dates = MODEL_CARD.changeHistory.map((entry) => entry.effectiveDate);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(dates[0]).toBe(MODEL_CARD.effectiveDate);
  });

  it("preserves the previously published policy and formula fields", () => {
    expect(MODEL_CARD.forecast.scoreGrid).toContain("Poisson");
    expect(MODEL_CARD.forecast.minimumSamples).toEqual(FORECAST_CONFIG.minimumSamples);
    expect(MODEL_CARD.forecast.valueFormulas).toHaveLength(2);
    expect(MODEL_CARD.policies.scoreFormula).toBe("proper-score-v1");
    expect(MODEL_CARD.evaluation.brier).toContain("Brier");
    expect(MODEL_CARD.evaluation.logLoss).toContain("Log Loss");
  });

  it("contains no profit promises and no secrets", () => {
    const serialized = JSON.stringify(MODEL_CARD);
    expect(serialized).not.toMatch(/гарантир|точно выигра|прибыль гарант/iu);
    expect(serialized).not.toMatch(/api[_-]?key|token|password/iu);
  });
});

describe("model card calibration block", () => {
  const block = MODEL_CARD.calibration;

  it("derives every value from calibration-config-v1, not from literals", () => {
    expect(block.configVersion).toBe(CALIBRATION_CONFIG.version);
    expect(block.configHash).toBe(CALIBRATION_CONFIG_HASH);
    expect(block.configHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(block.markets).toEqual(CALIBRATION_CONFIG.markets);
    expect(block.minimumSamples).toEqual(CALIBRATION_CONFIG.minimumSamples);
    expect(block.holdoutFraction).toBe(CALIBRATION_CONFIG.holdoutFraction);
    expect(block.materiality).toBe(CALIBRATION_CONFIG.materiality);
    expect(block.rollback).toEqual(CALIBRATION_CONFIG.rollback);
    expect(block.probabilityClipEpsilon).toBe(CALIBRATION_CONFIG.probabilityClipEpsilon);
    expect(block.cadence).toEqual(CALIBRATION_CONFIG.cadence);
    expect(block.fit).toEqual({ kinds: CALIBRATION_CONFIG.fit.kinds, servedKinds: CALIBRATION_CONFIG.fit.servedKinds });
  });

  it("pins the D-07 numbers once", () => {
    expect(block.minimumSamples).toEqual({ platt: 300, isotonic: 1500, holdout: 60 });
    expect(block.materiality).toBe(0.002);
    expect(block.rollback).toEqual({ consecutiveWorse: 3, minimumEvaluationSample: 30 });
  });

  it("states the method, the rollback policy and the frozen-receipt rule in the published texts using the config numbers", () => {
    const effects = block.effects.join(" ");
    expect(effects).toContain("Platt");
    expect(effects).toContain("один против всех");
    expect(effects).toContain("суммы 1");
    expect(effects).toContain(`${CALIBRATION_CONFIG.minimumSamples.isotonic} и более`);
    expect(effects).toContain("изотоническая регрессия");
    expect(effects).toContain("предматчевые прогнозы PRODUCTION");
    expect(effects).toContain("закреплён за точной версией модели и конфигурации");
    expect(effects).toContain(`${CALIBRATION_CONFIG.rollback.consecutiveWorse} подряд`);
    expect(effects).toContain(`не меньше ${CALIBRATION_CONFIG.rollback.minimumEvaluationSample} исходов`);
    // WR-01: the re-promotion rule is the one the lifecycle enforces, with the config numbers, not a bare promise.
    expect(effects).toContain("Тот же самый калибратор повторно не продвигается");
    expect(effects).toContain("после отката");
    expect(effects).toContain(`не меньше ${CALIBRATION_CONFIG.minimumSamples.holdout} в отложенной выборке кандидата`);
    expect(effects).toContain(`опережать откатанный калибратор не меньше чем на ${CALIBRATION_CONFIG.materiality} по Brier`);
    expect(effects).not.toContain("откатанный калибратор повторно не продвигается");
    expect(effects).toContain("Замороженные снимки");
    expect(effects).toContain("сырые вероятности");
  });

  it("lists the honest limitations, including the two read-time ones", () => {
    const limitations = block.limitations.join(" ");
    expect(limitations).toContain(`${CALIBRATION_CONFIG.minimumSamples.platt} исходов`);
    expect(limitations).toContain("не обещает");
    expect(limitations).toContain("первичный прогноз");
    expect(limitations).toContain("многоклассовая");
    // WR-04: the holdout used to choose the method also scores it; the card says so instead of hiding the optimism.
    expect(limitations).toContain("одну и ту же отложенную выборку");
    expect(limitations).toContain("лучший из двух методов");
    expect(limitations).toContain(`от ${CALIBRATION_CONFIG.minimumSamples.isotonic} исходов`);
    // The calibrator is fitted on PRE_MATCH snapshots and also shown for LINEUP_CONFIRMED ones.
    expect(limitations).toContain("по подтверждённому составу");
    // The state is computed at read time with today's census and today's calibrator.
    expect(limitations).toContain("сегодняшним калибратором");
  });

  it("never promises an improvement or a guarantee", () => {
    const text = [...block.effects, ...block.limitations, MODEL_CARD.changeHistory[4]!.summary, MODEL_CARD.changeHistory[4]!.interpretation].join(" ");
    expect(text).not.toMatch(/гарантир|точно выигра|прибыль гарант|улучш|точнее|надёжнее/iu);
  });
});

describe("model card CLV block (Phase 13, D-07)", () => {
  const block = MODEL_CARD.clv;

  it("takes the policy versions and the market set sizes from the domain constants", () => {
    expect(block.policyVersion).toBe(NO_VIG_CLV_POLICY_VERSION);
    expect(block.policyVersion).toBe("no-vig-clv-v1");
    expect(block.frozenPolicyVersion).toBe(ODDS_RATIO_CLV_POLICY_VERSION);
    expect(MODEL_CARD.policies.noVigClv).toBe(NO_VIG_CLV_POLICY_VERSION);
    expect(MODEL_CARD.policies.clv).toBe(ODDS_RATIO_CLV_POLICY_VERSION);
    const recording = block.recording.join(" ");
    for (const [market, selections] of Object.entries(MARKET_SELECTIONS)) expect(recording).toContain(`${market} — ${selections.length}`);
  });

  it("defines CLV and states the no-vig method and its formula", () => {
    expect(block.definition).toContain("CLV");
    expect(block.definition).toContain("закрытия");
    expect(block.formula).toBe("clv = pClose_fair / pCandidate_fair − 1");
    const method = block.method.join(" ");
    expect(method).toContain("удаление маржи");
    expect(method).toContain("полному набору выборов одного рынка и одного источника");
    expect(method).toContain(ODDS_RATIO_CLV_POLICY_VERSION);
    expect(method).toContain("не достраивают");
  });

  it("states the evaluation-only role and that CLV is not a forecast or a profit promise", () => {
    const role = block.evaluationOnly.join(" ");
    expect(role).toContain("только для оценки качества");
    expect(role).toContain("не входит в отбор");
    expect(role).toContain("сканер");
    expect(role).toContain("не является прогнозом");
    expect(role).toContain("не обещает прибыли");
  });

  it("states that late entries are refused rather than stored with a flag", () => {
    const recording = block.recording.join(" ");
    expect(recording).toContain("append-only");
    expect(recording).toContain("Поздние записи отклоняются");
    expect(recording).toContain("после начала матча");
    expect(recording).toContain("после расчёта");
  });

  it("lists the honest limits: one source, small samples, manual entry, no replacement for proper scores", () => {
    const limitations = block.limitations.join(" ");
    expect(limitations).toContain("Один источник");
    expect(limitations).toContain("Малые выборки");
    expect(limitations).toContain("вручную");
    expect(limitations).toContain("Brier");
  });

  it("is a new card version recorded once in the change history and never promises anything", () => {
    const latest = MODEL_CARD.changeHistory[5]!;
    expect(latest.version).toBe("model-card-v1.3.0");
    expect(MODEL_CARD.changeHistory.filter((entry) => entry.version === "model-card-v1.3.0")).toHaveLength(1);
    expect(latest.summary).toContain("CLV");
    const text = [block.definition, block.formula, ...block.method, ...block.evaluationOnly, ...block.recording, ...block.limitations, latest.summary, latest.interpretation].join(" ");
    expect(text).not.toMatch(/гарантир|точно выигра|прибыль гарант|улучш|точнее|надёжнее|заработ/iu);
  });
});

describe("model card extended markets block (D-21)", () => {
  const block = MODEL_CARD.extendedMarkets;

  it("takes every version from the domain constants instead of string literals", () => {
    expect(block.versions).toEqual({
      scoreMatrix: SCORE_MATRIX_VERSION,
      ahLines: AH_LINES_VERSION,
      ahSettlement: AH_SETTLEMENT_VERSION,
      exactScoreBuckets: EXACT_SCORE_BUCKETS_VERSION,
      exactScoreSettlement: EXACT_SCORE_SETTLEMENT_VERSION,
      pushAwareEv: PUSH_AWARE_EV_POLICY_VERSION,
      flatOneUnitV2: FLAT_ONE_UNIT_V2_POLICY_VERSION,
    });
    expect(block.legacyTolerance).toBe(String(SCORE_MATRIX_REDERIVED_TOLERANCE));
    expect(block.legacyTolerance).toBe("1e-9");
    expect(MODEL_CARD.policies.financialV2).toBe(FLAT_ONE_UNIT_V2_POLICY_VERSION);
  });

  it("publishes the three formulas and the method list", () => {
    expect(block.formulas).toEqual([
      "fairOdds = 1 + (LOSS + HALF_LOSS/2) / (WIN + HALF_WIN/2)",
      "EV = WIN·(k−1) + HALF_WIN·(k−1)/2 − HALF_LOSS/2 − LOSS",
      "P(OTHER) = 1 − Σ(16 явных счетов)",
    ]);
    expect(block.derivation).toContain("замороженной матрицы счёта");
    expect(block.derivation).toContain("не меняется задним числом");
    const method = block.method.join(" ");
    for (const phrase of ["Полулинии", "четвертных", "пять исходов", "Главная линия", "Любой другой счёт", "нормировкой на сохранённую массу", "не калибруются"]) expect(method).toContain(phrase);
  });

  it("states the six limitations, including the stored full-time score", () => {
    expect(block.limitations).toHaveLength(6);
    const text = block.limitations.join(" ");
    expect(text).toContain("распределение самой модели, а не рыночное");
    expect(text).toContain("Выборки по завершённым матчам малы");
    expect(text).toContain("точной сверкой по трём основным рынкам");
    expect(text).toContain("пропорциональным приближением");
    expect(text).toContain("вводятся вручную полным набором");
    expect(text).toContain("хранимому итоговому счёту");
    expect(text).toContain("дополнительным временем");
    expect(text).toContain("серией пенальти");
  });

  it("describes the tail with the corrected wording and never calls it part of the other-score row", () => {
    const serialized = JSON.stringify(MODEL_CARD.extendedMarkets);
    expect(serialized).toContain("уже учтён нормировкой на сохранённую массу");
    expect(serialized).not.toMatch(/хвост[^."]*входит в строку/iu);
    expect(serialized).not.toContain("в которую входит всё остальное");
  });
});

describe("model card journal block (Phase 16, D-25)", () => {
  const block = MODEL_CARD.journal;

  it("takes the versions and the numbers from the journal domain constants", () => {
    expect(block.policyVersion).toBe(JOURNAL_POLICY_V1.version);
    expect(block.kellyVersion).toBe(JOURNAL_KELLY_VERSION);
    expect(block.startingBankrollUnits).toBe(JOURNAL_POLICY_V1.startingBankrollUnits);
    expect(block.flatStakeUnits).toBe(JOURNAL_POLICY_V1.flatStakeUnits);
    expect(block.sampleGate).toBe(JOURNAL_POLICY_V1.sampleGate);
    expect(MODEL_CARD.policies.journal).toBe(JOURNAL_POLICY_V1.version);
    expect(MODEL_CARD.policies.kelly).toBe(JOURNAL_KELLY_VERSION);
    const method = block.method.join(" ");
    expect(method).toContain(`${JOURNAL_POLICY_V1.startingBankrollUnits} условных юнитов на старте`);
    expect(method).toContain(`пик начинается со ${JOURNAL_POLICY_V1.startingBankrollUnits}`);
    expect(method).toContain(`Фиксированная ставка равна ${JOURNAL_POLICY_V1.flatStakeUnits} юниту`);
    expect(method).toContain(`округлением вниз до ${JOURNAL_POLICY_V1.stakeDecimalPlaces} знаков`);
    expect(method).toContain(`от ${JOURNAL_POLICY_V1.sampleGate} рассчитанных сделок`);
  });

  it("defines yield, ROI and drawdown, states the exclusions and the sample gate", () => {
    expect(block.intro).toContain("Журнал это симуляция: реальные ставки не делаются и деньги не участвуют.");
    expect(block.intro).toContain("в публичные разделы данные журнала не попадают");
    expect(block.method).toHaveLength(9);
    const method = block.method.join(" ");
    expect(method).toContain("Это описание модели, а не совет.");
    expect(method).toContain("Записи не редактируются");
    expect(method).toContain("Yield равен результату в юнитах, делённому на сумму рассчитанных ставок.");
    expect(method).toContain("ROI равен результату в юнитах, делённому на стартовый банкролл.");
    expect(method).toContain("раздельно по правилам расчёта");
    expect(method).toContain("Максимальная просадка в юнитах и в процентах определяется независимо.");
    expect(method).toContain("не входят в кривые и знаменатели");
    expect(method).toContain("Возврат ставки входит в знаменатель со своей ставкой и нулевым результатом.");
    expect(method).toContain("Кривые и просадка показываются всегда как факты.");
  });

  it("states the schedule void rule with the numbers of the domain constant and the one exception to the freeze", () => {
    const { windowHours, version } = JOURNAL_SCHEDULE_VOID_RULE;
    expect([windowHours, version]).toEqual([48, "schedule-void-v1"]);
    expect(block.method.at(-1)).toBe(`Если с записанного начала матча прошло больше ${windowHours} часов, а в этот срок матч не сыгран (перенесён на более позднее время либо отмечен перенесённым или отменённым без результата), сделка аннулирована по правилу ${version} и не входит в кривые и знаменатели. Матч, сыгранный позже этого срока, такую сделку не рассчитывает.`);
    expect(block.method).toContain("Записи не редактируются: отмена или смена режима это новая запись и только до начала матча; прежнее время начала тоже учитывается. Исключение: сделку, аннулированную по расписанию, можно отменить, пока новое начало матча впереди.");
  });

  it("publishes the formulas and the three limitations", () => {
    expect(block.formulas).toEqual([
      "f* = (p·o − 1) / (o − 1)",
      "Для азиатского гандикапа f* максимизирует ожидаемый логарифм по пяти исходам квитанции.",
      "stake = fraction × f* × bankroll",
      "yield = result / settledStakes",
      `ROI = result / ${JOURNAL_POLICY_V1.startingBankrollUnits}`,
      "drawdown = peak − bankroll",
    ]);
    expect(block.limitations).toHaveLength(3);
    const limitations = block.limitations.join(" ");
    expect(block.limitations[0]).toBe("Статус «перенесён» или «отменён» и новое время начала появляются только после синхронизации матчей: пока она не выполнена, такая сделка остаётся в ожидании.");
    expect(limitations).not.toContain("сделки по отменённым и перенесённым матчам остаются в ожидании");
    expect(limitations).toContain("не учитывает лимиты букмекера");
    expect(limitations).toContain("Малые выборки шумные");
  });

  it("records the tuned weights as the newest entry", () => {
    const latest = MODEL_CARD.changeHistory[0]!;
    expect(latest.version).toBe(MODEL_CARD.version);
    expect(latest.effectiveDate).toBe(MODEL_CARD.effectiveDate);
    expect(latest.affected).toBe("dixon-coles-ensemble-v2, forecast-config-v3, value-policy-v3");
    expect(latest.interpretation).toContain("не переписаны");
  });

  it("keeps the value policy change of v1.7.0", () => {
    const latest = MODEL_CARD.changeHistory[1]!;
    expect(latest.version).toBe("model-card-v1.7.0");
    expect(MODEL_CARD.policies.value).toBe("value-policy-v3");
    expect(latest.affected).toBe("value-policy-v2, forecast-config-v1, forecast-config-v2");
  });

  it("keeps the v1.6.0 record once, without promises", () => {
    const latest = MODEL_CARD.changeHistory[2]!;
    expect(latest.version).toBe("model-card-v1.6.0");
    expect(latest.effectiveDate).toBe("2026-11-29");
    expect(latest.effectiveDate >= MODEL_CARD.changeHistory[3]!.effectiveDate).toBe(true);
    expect(MODEL_CARD.changeHistory.filter((entry) => entry.version === "model-card-v1.6.0")).toHaveLength(1);
    expect(latest.summary).toBe(`Журнал симуляции: сделка по матчу, не сыгранному в течение ${JOURNAL_SCHEDULE_VOID_RULE.windowHours} часов после записанного начала, аннулируется.`);
    expect(latest.affected).toBe(JOURNAL_SCHEDULE_VOID_RULE.version);
    expect(latest.interpretation).toContain("сохранённые сделки не изменены");
    expect(latest.interpretation).toContain("статус определяется при чтении");
    expect(latest.interpretation).toContain("могут измениться");
    const text = [latest.summary, latest.interpretation].join(" ");
    expect(text).not.toMatch(/гарантир|точно выигра|улучш|точнее|надёжнее|заработ/iu);
    expect(text).not.toMatch(/(?<![\p{L}])(?:вывод|снят|гарант|уверенн|прибыл)/iu);
  });

  it("keeps the v1.5.0 record once, below it, without promises", () => {
    const latest = MODEL_CARD.changeHistory[3]!;
    expect(latest.version).toBe("model-card-v1.5.0");
    expect(latest.effectiveDate).toBe("2026-11-29");
    expect(MODEL_CARD.changeHistory.filter((entry) => entry.version === "model-card-v1.5.0")).toHaveLength(1);
    expect(latest.summary).toContain("операторский журнал симуляции");
    expect(latest.affected).toBe(`${JOURNAL_POLICY_V1.version}, ${JOURNAL_KELLY_VERSION}`);
    expect(latest.interpretation).toContain("не изменены");
    const text = [block.intro, ...block.method, ...block.limitations, ...block.formulas, latest.summary, latest.interpretation].join(" ");
    expect(text).not.toMatch(/гарантир|точно выигра|улучш|точнее|надёжнее|заработ/iu);
    expect(text).not.toMatch(/(?<![\p{L}])(?:вывод|снят|гарант|уверенн|прибыл)/iu);
  });
});
