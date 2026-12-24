// The types of the AI review and the plain words for its failures, the same as on the page.
export type { ReviewCandidate, ReviewCheckResponse, ReviewItem, ReviewListResponse } from "@bet-stats/domain/ai-review";

const MESSAGES: Readonly<Record<string, string>> = {
  NOT_CONFIGURED: "Нет ключа OpenRouter. Впишите OPENROUTER_API_KEY в .env и перезапустите приложение.",
  NO_CANDIDATES: "На эти даты нечего разбирать: нет прогнозов с подходящими вариантами.",
  MODELS_UNAVAILABLE: "Не удалось получить список моделей OpenRouter. Попробуйте позже.",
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
};

export const errorTextOfReview = (code: string | null): string => MESSAGES[code ?? ""] ?? `Разбор не получился${code ? ` (${code})` : ""}.`;
