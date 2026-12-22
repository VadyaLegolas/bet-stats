/**
 * Личная история настоящих ставок: разбор команд и статистика. Деньги приходят и уходят строками, а считаются в целых
 * грошах (BigInt), поэтому суммы не накапливают ошибок плавающей точки.
 */

export const BET_CURRENCIES = ["PLN"] as const;
export type BetCurrency = (typeof BET_CURRENCIES)[number];

export const BET_STATUSES = ["PENDING", "WON", "LOST", "VOID", "CASHOUT"] as const;
export type BetStatus = (typeof BET_STATUSES)[number];

export const BET_SELECTION_MAX = 200;

export interface BetDraft {
  readonly id: string;
  /** Календарная дата YYYY-MM-DD. */
  readonly placedOn: string;
  readonly selection: string;
  readonly odds: string;
  readonly stake: string;
  readonly currency: BetCurrency;
}

export interface BetRecord extends BetDraft {
  readonly status: BetStatus;
  /** Всё, что вернул букмекер, вместе со ставкой; есть только у выигранной и у закрытой досрочно (cash out). */
  readonly payout: string | null;
  /** Последний коэффициент того же букмекера перед началом матча; null, пока его не записали. */
  readonly closingOdds: string | null;
}

export type BetCommand =
  | Readonly<{ action: "create"; bet: BetDraft }>
  | Readonly<{ action: "update"; bet: BetDraft }>
  | Readonly<{ action: "settle"; id: string; status: BetStatus; payout: string | null }>
  | Readonly<{ action: "closing"; id: string; closingOdds: string | null }>
  | Readonly<{ action: "delete"; id: string }>;

export interface BetStats {
  readonly profit: string;
  readonly loss: string;
  readonly net: string;
  /** Итог к сумме ставок выигранных, проигранных и закрытых досрочно; null, пока таких нет. */
  readonly roiPercent: string | null;
  readonly winRatePercent: string | null;
  readonly pendingStake: string;
  readonly counts: Readonly<{ won: number; lost: number; void: number; pending: number; cashout: number }>;
  /** Сравнение с последним коэффициентом: только ставки, где он записан, независимо от результата. */
  readonly closing: Readonly<{ count: number; better: number; averagePercent: string | null }>;
  /** Накопленный итог по дням, в которых есть рассчитанные ставки. */
  readonly curve: readonly Readonly<{ date: string; net: string }>[];
  readonly months: readonly Readonly<{ month: string; net: string }>[];
}

export interface BetListResponse {
  readonly bets: readonly BetRecord[];
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Не больше 9 знаков до точки: помещается в Decimal(12, 2). */
const MONEY = /^(\d{1,9})(?:\.(\d{1,2}))?$/;
const ODDS = /^(\d{1,4})(?:\.(\d{1,3}))?$/;

function fixed(value: string, pattern: RegExp, places: number): string | null {
  const match = pattern.exec(value.replace(",", ".").trim());
  return match ? `${Number(match[1])}.${(match[2] ?? "").padEnd(places, "0")}` : null;
}

/** «12,5» → «12.50»; null для всего, что не является неотрицательной суммой с грошами. */
export const parseMoney = (value: string): string | null => fixed(value, MONEY, 2);

export function parseOdds(value: string): string | null {
  const odds = fixed(value, ODDS, 3);
  return odds !== null && Number(odds) > 1 ? odds : null;
}

function isCalendarDate(value: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}

const DRAFT_KEYS = ["action", "id", "placedOn", "selection", "odds", "stake", "currency"];

/** Разбор параметров запроса. Любой лишний, повторённый или неверный параметр отклоняет команду целиком. */
export function parseBetCommand(query: unknown): BetCommand | null {
  if (typeof query !== "object" || query === null || Array.isArray(query)) return null;
  const input = query as Record<string, unknown>;
  if (!Object.values(input).every((value) => typeof value === "string")) return null;
  const { action, id, placedOn, selection = "", odds, stake, currency = "PLN", status, payout, closingOdds } = input as Record<string, string | undefined>;
  const only = (allowed: readonly string[]) => Object.keys(input).every((key) => allowed.includes(key));
  if (id === undefined || !ID.test(id)) return null;

  if (action === "delete") return only(["action", "id"]) ? { action, id } : null;

  if (action === "closing") {
    if (closingOdds === undefined || !only(["action", "id", "closingOdds"])) return null;
    // Пустое значение убирает записанный коэффициент.
    if (closingOdds === "") return { action, id, closingOdds: null };
    const last = parseOdds(closingOdds);
    return last === null ? null : { action, id, closingOdds: last };
  }

  if (action === "settle") {
    const known = BET_STATUSES.find((value) => value === status);
    if (!known || !only(["action", "id", "status", "payout"])) return null;
    if (known !== "WON" && known !== "CASHOUT") return payout === undefined ? { action, id, status: known, payout: null } : null;
    const paid = payout === undefined ? null : parseMoney(payout);
    return paid === null ? null : { action, id, status: known, payout: paid };
  }

  if (action !== "create" && action !== "update") return null;
  const knownCurrency = BET_CURRENCIES.find((value) => value === currency);
  const parsedOdds = odds === undefined ? null : parseOdds(odds);
  const parsedStake = stake === undefined ? null : parseMoney(stake);
  const text = (selection as string).trim();
  if (!only(DRAFT_KEYS) || !knownCurrency || parsedOdds === null || parsedStake === null || Number(parsedStake) <= 0) return null;
  if (placedOn === undefined || !isCalendarDate(placedOn) || text.length > BET_SELECTION_MAX) return null;
  return { action, bet: { id, placedOn, selection: text, odds: parsedOdds, stake: parsedStake, currency: knownCurrency } };
}

export function toGrosze(money: string): bigint {
  const negative = money.startsWith("-");
  const [whole = "0", part = ""] = (negative ? money.slice(1) : money).split(".");
  const value = BigInt(whole) * 100n + BigInt(part.padEnd(2, "0").slice(0, 2));
  return negative ? -value : value;
}

export function fromGrosze(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

/** Чистый результат ставки в грошах; null, пока по ней нет результата. */
export function betNet(bet: Pick<BetRecord, "status" | "stake" | "payout">): bigint | null {
  if (bet.status === "PENDING") return null;
  if (bet.status === "VOID") return 0n;
  // У проигранной payout всегда null, поэтому возвращено ноль.
  return toGrosze(bet.payout ?? "0") - toGrosze(bet.stake);
}

/**
 * На сколько процентов взятый коэффициент выше последнего перед матчем (минус: ниже); null, пока последний не записан.
 * Маржа букмекера есть в обоих числах, поэтому это сравнение цен, а не доказанная прибыль.
 */
export function closingEdgePercent(bet: Pick<BetRecord, "odds" | "closingOdds">): number | null {
  return !bet.closingOdds ? null : (Number(bet.odds) / Number(bet.closingOdds) - 1) * 100;
}

const percent = (part: bigint, whole: bigint): string | null =>
  whole === 0n ? null : ((Number(part) / Number(whole)) * 100).toFixed(1);

export function buildBetStats(bets: readonly BetRecord[]): BetStats {
  let profit = 0n;
  let loss = 0n;
  let staked = 0n;
  let pendingStake = 0n;
  const counts = { won: 0, lost: 0, void: 0, pending: 0, cashout: 0 };
  const days = new Map<string, bigint>();
  const months = new Map<string, bigint>();

  const edges = bets.map(closingEdgePercent).filter((edge) => edge !== null);
  const average = edges.reduce((sum, edge) => sum + edge, 0) / edges.length;

  for (const bet of bets) {
    counts[bet.status.toLowerCase() as keyof typeof counts] += 1;
    const net = betNet(bet);
    if (net === null) {
      pendingStake += toGrosze(bet.stake);
      continue;
    }
    if (bet.status === "VOID") continue;
    staked += toGrosze(bet.stake);
    if (net > 0n) profit += net;
    else loss -= net;
    days.set(bet.placedOn, (days.get(bet.placedOn) ?? 0n) + net);
    const month = bet.placedOn.slice(0, 7);
    months.set(month, (months.get(month) ?? 0n) + net);
  }

  const sorted = (map: ReadonlyMap<string, bigint>) => [...map].sort(([left], [right]) => left.localeCompare(right));
  let running = 0n;
  return {
    profit: fromGrosze(profit),
    loss: fromGrosze(loss),
    net: fromGrosze(profit - loss),
    roiPercent: percent(profit - loss, staked),
    winRatePercent: percent(BigInt(counts.won), BigInt(counts.won + counts.lost)),
    pendingStake: fromGrosze(pendingStake),
    counts,
    closing: { count: edges.length, better: edges.filter((edge) => edge > 0).length, averagePercent: edges.length === 0 ? null : average.toFixed(1).replace(/^-0\.0$/, "0.0") },
    curve: sorted(days).map(([date, net]) => {
      running += net;
      return { date, net: fromGrosze(running) };
    }),
    months: sorted(months).map(([month, net]) => ({ month, net: fromGrosze(net) })),
  };
}
