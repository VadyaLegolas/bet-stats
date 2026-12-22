/**
 * Причины прогноза простыми словами: вклад факторов из замороженной квитанции относительно выбранного исхода.
 * Числа только сравниваются, прогноз не пересчитывается.
 */
export interface ReviewFactors {
  readonly for: readonly string[];
  readonly against: readonly string[];
}

const FACTORS = ["goalRates", "elo", "form", "venue", "rest", "h2h"] as const;
type Factor = (typeof FACTORS)[number];

export interface ReviewWhy {
  readonly expectedGoals: { readonly home: number; readonly away: number };
  readonly home: Readonly<Record<Factor, number>>;
  readonly away: Readonly<Record<Factor, number>>;
}

/** Вклад меньше одного процента ожидаемых голов не называется причиной. */
const NOTICEABLE = 0.01;
const LIMIT = 3;
/** Базовые голы модели у хозяев выше, чем у гостей: это не фактор, но часть любого прогноза на сторону. */
const HOME_ADVANTAGE = "обычное преимущество своего поля у хозяев";

const SIDE: Readonly<Record<Factor, (side: string) => string>> = {
  goalRates: (side) => `забитые и пропущенные голы в пользу ${side}`,
  elo: (side) => `рейтинг силы выше у ${side}`,
  form: (side) => `недавняя форма лучше у ${side}`,
  venue: (side) => `показатели дома и в гостях в пользу ${side}`,
  rest: (side) => `отдых перед матчем в пользу ${side}`,
  h2h: (side) => `личные встречи в пользу ${side}`,
};
const TOTAL: Readonly<Record<Factor, string>> = {
  goalRates: "забитые и пропущенные голы обещают", elo: "рейтинги силы обещают", form: "недавняя форма обещает",
  venue: "показатели дома и в гостях обещают", rest: "отдых перед матчем обещает", h2h: "личные встречи обещают",
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** `receipt` хранится внутри квитанции прогноза; у старых прогнозов вкладов может не быть. */
export function readReviewWhy(snapshotReceipt: unknown): ReviewWhy | null {
  const receipt = isRecord(snapshotReceipt) ? snapshotReceipt.receipt : null;
  if (!isRecord(receipt) || !isRecord(receipt.expectedGoals) || !isRecord(receipt.adjustments)) return null;
  const { home, away } = receipt.expectedGoals;
  const side = (value: unknown): Record<Factor, number> | null => {
    const components = isRecord(value) ? value.components : null;
    if (!isRecord(components)) return null;
    return Object.fromEntries(FACTORS.map((factor) => {
      const component = components[factor];
      const applied = isRecord(component) ? component.applied : 0;
      return [factor, typeof applied === "number" && Number.isFinite(applied) ? applied : 0];
    })) as Record<Factor, number>;
  };
  const homeSide = side(receipt.adjustments.home);
  const awaySide = side(receipt.adjustments.away);
  if (typeof home !== "number" || typeof away !== "number" || !homeSide || !awaySide) return null;
  return { expectedGoals: { home, away }, home: homeSide, away: awaySide };
}

export function reviewFactors(why: ReviewWhy | null, market: string, selection: string): ReviewFactors {
  const total = market === "OVER_UNDER_2_5" || market === "BTTS";
  const side = market === "ONE_X_TWO" || market.startsWith("ASIAN_HANDICAP");
  // Ничья и точный счёт не раскладываются на «за» и «против» по одному фактору.
  if (!why || (!total && !(side && (selection === "HOME" || selection === "AWAY")))) return { for: [], against: [] };
  const wanted = total ? (selection === "OVER_2_5" || selection === "YES" ? 1 : -1) : selection === "HOME" ? 1 : -1;
  const effects = FACTORS.map((factor) => {
    const effect = total ? why.home[factor] + why.away[factor] : why.home[factor] - why.away[factor];
    return { support: effect * wanted, text: total ? `${TOTAL[factor]} ${effect > 0 ? "больше" : "меньше"} голов` : SIDE[factor](effect > 0 ? "хозяев" : "гостей") };
  }).filter(({ support }) => Math.abs(support) >= NOTICEABLE).sort((left, right) => Math.abs(right.support) - Math.abs(left.support));
  const list = (sign: 1 | -1) => [
    ...effects.filter(({ support }) => support * sign > 0).slice(0, LIMIT).map(({ text }) => text),
    ...(!total && wanted === sign ? [HOME_ADVANTAGE] : []),
  ];
  return { for: list(1), against: list(-1) };
}
