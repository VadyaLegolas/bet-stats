import type { ReviewCandidate, ReviewCheck, ReviewCheckResponse, ReviewItem, ReviewListResponse, ReviewResultsLoad, ReviewScore, ReviewVerdict } from "@bet-stats/domain/ai-review";

/** Заметное расхождение второго мнения с расчётом приложения, в долях вероятности. */
const DIVERGENCE = 0.05;

export const percentText = (value: number): string => `${Math.round(value * 100)} %`;
export const edgeText = (value: number): string => `${value > 0 ? "+" : ""}${Math.round(value * 100)} %`;

export const todayIn = (timeZone: string, offsetDays = 0, now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(now.getTime() + offsetDays * 86_400_000));

export const kickoffText = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("ru-RU", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function experimentalText(candidate: ReviewCandidate): string {
  const value = candidate.experimentalProbability;
  if (value === null) return "эксперимент: нет расчёта";
  const agreement = Math.abs(value - candidate.probability) > DIVERGENCE ? "расходится" : "совпадает";
  const noEdge = candidate.decimalOdds !== null && value * candidate.decimalOdds <= 1 ? ", по нему перевеса нет" : "";
  return `эксперимент ${percentText(value)}: ${agreement}${noEdge}`;
}

export const goalsText = ({ home, away }: { home: number; away: number }): string => `${home.toFixed(1)} : ${away.toFixed(1)}`.replaceAll(".", ",");

const LARGE_EDGE = 0.1;
/** Большой перевес — повод для сомнения, а не лучшая ставка. */
export const isDoubtful = ({ edge, market }: ReviewCandidate): boolean => edge !== null && edge >= LARGE_EDGE && !market.startsWith("ASIAN_HANDICAP");

/** Меньше этого числа прогнозов совпадение легко объяснить случайностью. */
const ENOUGH = 100;

export function scoreText({ decided, hit, expected, pending }: ReviewScore): string {
  if (decided === 0) return "Счёт по всем разборам появится, когда загрузятся результаты матчей.";
  return `По всем разборам без повторов сыграло ${hit} из ${decided}, по расчёту ожидалось около ${Math.round(expected)}.${pending > 0 ? ` Ждут результата: ${pending}.` : ""}${decided < ENOUGH ? " Данных пока мало для выводов." : ""}`;
}

export interface RankedCandidate {
  readonly candidate: ReviewCandidate;
  readonly why: string;
  readonly risks: string;
}

/** Порядок задаёт сервер: в нём варианты и сохранены. */
export function ranked(review: ReviewItem, kind: ReviewCandidate["kind"]): readonly RankedCandidate[] {
  const picks = review.answer?.picks ?? [];
  const texts = new Map(picks.map((pick) => [pick.key, pick]));
  return review.candidates
    .filter((candidate) => candidate.kind === kind)
    .map((candidate) => ({ candidate, why: texts.get(candidate.key)?.why ?? "", risks: texts.get(candidate.key)?.risks ?? "" }));
}

const VERDICTS: Readonly<Record<ReviewVerdict, string>> = {
  HIT: "✓ Сыграл",
  HALF_HIT: "✓ Сыграл наполовину",
  PUSH: "↺ Возврат ставки",
  HALF_MISS: "✗ Не сыграл наполовину",
  MISS: "✗ Не сыграл",
  PENDING: "Результата ещё нет",
  VOID: "Матч отменён",
  UNKNOWN: "Этот рынок не проверяется",
};

export const verdictText = ({ verdict, score }: ReviewCheck): string => `${score === null ? "" : `Счёт ${score}. `}${VERDICTS[verdict]}`;

/** Итог по прогнозам: возвраты, отменённые и матчи без результата не считаются ни удачными, ни неудачными. */
export function checkSummary(candidates: readonly ReviewCandidate[], checks: Readonly<Record<string, ReviewCheck>>): string {
  const verdicts = candidates.map((candidate) => checks[candidate.key]?.verdict ?? "PENDING");
  const count = (...wanted: readonly ReviewVerdict[]) => verdicts.filter((verdict) => wanted.includes(verdict)).length;
  const hit = count("HIT", "HALF_HIT");
  const decided = hit + count("MISS", "HALF_MISS");
  const parts = [decided > 0 ? `Сыграло ${hit} из ${decided}.` : "Проверить пока нечего."];
  const pending = count("PENDING");
  const refunded = count("PUSH");
  const skipped = count("VOID", "UNKNOWN");
  if (pending > 0) parts.push(`Без результата: ${pending}. Загрузите результаты на странице «Матчи» и проверьте ещё раз.`);
  if (refunded > 0) parts.push(`Возвратов: ${refunded}.`);
  if (skipped > 0) parts.push(`Не проверяются: ${skipped}.`);
  return parts.join(" ");
}

const MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: "Этот разбор или прогноз уже удалён. Обновите страницу.",
  NOT_CONFIGURED: "Нет ключа OpenRouter. Впишите OPENROUTER_API_KEY в .env и перезапустите приложение.",
  NO_CANDIDATES: "На эти даты нечего разбирать: нет прогнозов с подходящими вариантами. Прогнозы выпускаются примерно за две недели до матча.",
  MODEL_NOT_FREE: "Эта модель больше не бесплатная. Выберите другую.",
  MODELS_UNAVAILABLE: "Не удалось получить список моделей OpenRouter. Попробуйте позже.",
  BUSY: "Предыдущий разбор ещё готовится. Подождите его окончания.",
  RATE_LIMITED: "Бесплатный лимит этой модели исчерпан. Подождите или выберите другую.",
  KEY_REJECTED: "OpenRouter не принял ключ. Проверьте OPENROUTER_API_KEY в .env.",
  MODEL_FAILED: "Модель не ответила. Выберите другую или попробуйте позже.",
  NETWORK_ERROR: "Сервер не смог соединиться с OpenRouter. Проверьте подключение и повторите попытку.",
  PROVIDER_UNAVAILABLE: "Поставщик модели временно недоступен. Повторите позже или выберите другую модель.",
  MODEL_UNAVAILABLE: "У выбранной модели сейчас нет доступного бесплатного подключения. Выберите другую.",
  EMPTY_RESPONSE: "Модель вернула пустой ответ. Повторите попытку или выберите другую модель.",
  OUTPUT_TRUNCATED: "Модель исчерпала лимит ответа. Повторите попытку или выберите другую модель.",
  TIMEOUT: "Модель отвечала слишком долго. Выберите другую.",
  BAD_ANSWER: "Модель ответила не по формату. Выберите другую.",
  INTERRUPTED: "Разбор прервался, например из-за перезапуска. Запустите его снова.",
  AI_REVIEW_UNAVAILABLE: "Сервер приложения не ответил. Обновите страницу чуть позже.",
  INVALID_REVIEW_REQUEST: "Проверьте даты: период не длиннее 14 дней, конец не раньше начала.",
};

export const errorText = (code: string | null): string => MESSAGES[code ?? ""] ?? "Не получилось. Обновите страницу и попробуйте ещё раз.";

export interface FreeModelOption {
  readonly id: string;
  readonly name: string;
}

type Outcome<T> = Readonly<{ ok: true; data: T }> | Readonly<{ ok: false; code: string | null }>;

async function call<T>(url: string, init: RequestInit, valid: (data: T) => boolean, fetchImpl: typeof fetch): Promise<Outcome<T>> {
  try {
    const response = await fetchImpl(url, { cache: "no-store", ...init });
    const body = (await response.json()) as T & { code?: string };
    return response.ok && valid(body) ? { ok: true, data: body } : { ok: false, code: body.code ?? null };
  } catch {
    return { ok: false, code: null };
  }
}

export const loadReviews = (fetchImpl: typeof fetch = fetch) =>
  call<ReviewListResponse>("/internal-api/ai-review", {}, (data) => Array.isArray(data.reviews), fetchImpl);
export const loadModels = (fetchImpl: typeof fetch = fetch) =>
  call<{ models: readonly FreeModelOption[] }>("/internal-api/ai-review/models", {}, (data) => Array.isArray(data.models), fetchImpl);
export const loadScore = (fetchImpl: typeof fetch = fetch) =>
  call<ReviewScore>("/internal-api/ai-review/score", {}, (data) => typeof data.decided === "number", fetchImpl);
export const startReview = (request: { from: string; to: string; model: string }, fetchImpl: typeof fetch = fetch) =>
  call<ReviewListResponse>(`/internal-api/ai-review?${new URLSearchParams(request)}`, { method: "POST" }, (data) => Array.isArray(data.reviews), fetchImpl);
export const checkReview = (id: string, fetchImpl: typeof fetch = fetch) =>
  call<ReviewCheckResponse>(`/internal-api/ai-review/${id}/check`, {}, (data) => typeof data.checks === "object", fetchImpl);
export const resultsLoad = (id: string, start: boolean, fetchImpl: typeof fetch = fetch) =>
  call<ReviewResultsLoad>(`/internal-api/ai-review/${id}/results`, { method: start ? "POST" : "GET" },
    (data) => ["IDLE", "PENDING", "DONE", "FAILED"].includes(data.state), fetchImpl);
/** Без `key` удаляется весь разбор, с `key` только один прогноз из него. */
export const deleteReview = (id: string, key?: string, fetchImpl: typeof fetch = fetch) =>
  call<ReviewListResponse>(`/internal-api/ai-review/${id}${key ? `/picks/${key}` : ""}`, { method: "DELETE" }, (data) => Array.isArray(data.reviews), fetchImpl);
