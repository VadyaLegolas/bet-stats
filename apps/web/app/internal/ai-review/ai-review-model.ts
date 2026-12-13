import type { ReviewCandidate, ReviewItem, ReviewListResponse } from "@bet-stats/domain/ai-review";

/** Заметное расхождение второго мнения с расчётом приложения, в долях вероятности. */
const DIVERGENCE = 0.05;

export const percentText = (value: number): string => `${Math.round(value * 100)} %`;
export const edgeText = (value: number): string => `${value > 0 ? "+" : ""}${Math.round(value * 100)} %`;

export const todayWarsaw = (offsetDays = 0, now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(now.getTime() + offsetDays * 86_400_000));

export const kickoffText = (iso: string): string =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Warsaw", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function experimentalText(candidate: ReviewCandidate): string {
  const value = candidate.experimentalProbability;
  if (value === null) return "эксперимент: нет расчёта";
  const agreement = Math.abs(value - candidate.probability) > DIVERGENCE ? "расходится" : "совпадает";
  const noEdge = candidate.decimalOdds !== null && value * candidate.decimalOdds <= 1 ? ", по нему перевеса нет" : "";
  return `эксперимент ${percentText(value)}: ${agreement}${noEdge}`;
}

export interface RankedCandidate {
  readonly candidate: ReviewCandidate;
  readonly why: string;
  readonly risks: string;
}

/** Порядок задаёт модель; всё, что она пропустила, остаётся в конце без комментария. */
export function ranked(review: ReviewItem, kind: ReviewCandidate["kind"]): readonly RankedCandidate[] {
  const picks = review.answer?.picks ?? [];
  const position = new Map(picks.map((pick, index) => [pick.key, index]));
  return review.candidates
    .filter((candidate) => candidate.kind === kind)
    .map((candidate) => ({ candidate, why: picks[position.get(candidate.key) ?? -1]?.why ?? "", risks: picks[position.get(candidate.key) ?? -1]?.risks ?? "" }))
    .sort((left, right) => (position.get(left.candidate.key) ?? picks.length) - (position.get(right.candidate.key) ?? picks.length));
}

const MESSAGES: Readonly<Record<string, string>> = {
  NOT_CONFIGURED: "Нет ключа OpenRouter. Впишите OPENROUTER_API_KEY в .env и перезапустите приложение.",
  NO_CANDIDATES: "На эти даты нечего разбирать: нет прогнозов с подходящими вариантами. Прогнозы выпускаются примерно за две недели до матча.",
  MODEL_NOT_FREE: "Эта модель больше не бесплатная. Выберите другую.",
  MODELS_UNAVAILABLE: "Не удалось получить список моделей OpenRouter. Попробуйте позже.",
  BUSY: "Предыдущий разбор ещё готовится. Подождите его окончания.",
  RATE_LIMITED: "Бесплатный лимит этой модели исчерпан. Подождите или выберите другую.",
  KEY_REJECTED: "OpenRouter не принял ключ. Проверьте OPENROUTER_API_KEY в .env.",
  MODEL_FAILED: "Модель не ответила. Выберите другую или попробуйте позже.",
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
export const startReview = (request: { from: string; to: string; model: string }, fetchImpl: typeof fetch = fetch) =>
  call<ReviewListResponse>(`/internal-api/ai-review?${new URLSearchParams(request)}`, { method: "POST" }, (data) => Array.isArray(data.reviews), fetchImpl);
