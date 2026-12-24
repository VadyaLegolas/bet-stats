import { FREE_MODEL_ID } from "@bet-stats/domain";

/** The only place that talks to OpenRouter. Neither the key nor a response body is ever logged or returned. */

const BASE_URL = "https://openrouter.ai/api/v1";
const MODELS_TIMEOUT_MS = 8_000;
const CHAT_TIMEOUT_MS = 150_000;

export interface FreeModel {
  readonly id: string;
  readonly name: string;
}

export type ChatMessage = Readonly<{ role: "system" | "user"; content: string }>;

export class OpenRouterError extends Error {
  constructor(readonly code: "MODELS_UNAVAILABLE" | "RATE_LIMITED" | "KEY_REJECTED" | "MODEL_FAILED" | "TIMEOUT" | "NETWORK_ERROR" | "PROVIDER_UNAVAILABLE" | "MODEL_UNAVAILABLE" | "EMPTY_RESPONSE", readonly status?: number) {
    super(status === undefined ? code : `${code} (HTTP ${status})`);
  }
}

interface ListedModel {
  id?: unknown;
  name?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown };
  architecture?: { output_modalities?: unknown };
}

/** Free means the `:free` suffix AND a zero price in the provider's own list: either alone is not enough. */
export async function fetchFreeModels(fetchImpl: typeof fetch): Promise<readonly FreeModel[]> {
  try {
    const response = await fetchImpl(`${BASE_URL}/models`, { signal: AbortSignal.timeout(MODELS_TIMEOUT_MS) });
    if (!response.ok) throw new OpenRouterError("MODELS_UNAVAILABLE");
    const { data } = (await response.json()) as { data: readonly ListedModel[] };
    return data
      .filter((model) => typeof model.id === "string" && FREE_MODEL_ID.test(model.id)
        && Number(model.pricing?.prompt) === 0 && Number(model.pricing?.completion) === 0
        && (!Array.isArray(model.architecture?.output_modalities) || model.architecture.output_modalities.includes("text")))
      .map((model) => ({ id: model.id as string, name: typeof model.name === "string" ? model.name : (model.id as string) }))
      .sort((left, right) => left.name.localeCompare(right.name));
  } catch {
    throw new OpenRouterError("MODELS_UNAVAILABLE");
  }
}

export async function completeChat(input: { fetchImpl: typeof fetch; apiKey: string; model: string; messages: readonly ChatMessage[] }): Promise<string> {
  let response: Response;
  let body: { choices?: readonly { message?: { content?: unknown } }[]; error?: { code?: unknown } } | null;
  try {
    response = await input.fetchImpl(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${input.apiKey}`, "content-type": "application/json" },
      // max_price keeps the router from ever choosing a paid endpoint.
      body: JSON.stringify({ model: input.model, messages: input.messages, temperature: 0.2, provider: { max_price: { prompt: 0, completion: 0 } } }),
      signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    });
    body = (await response.json().catch(() => ({}))) as typeof body;
  } catch (error) {
    throw new OpenRouterError(error instanceof Error && error.name === "TimeoutError" ? "TIMEOUT" : "NETWORK_ERROR");
  }
  // OpenRouter also reports provider failures as 200 with an `error` object.
  const status = typeof body?.error?.code === "number" ? body.error.code : response.status;
  if (status === 429) throw new OpenRouterError("RATE_LIMITED", status);
  if (status === 401 || status === 403) throw new OpenRouterError("KEY_REJECTED", status);
  if (status === 402 || status === 404) throw new OpenRouterError("MODEL_UNAVAILABLE", status);
  if (status >= 500) throw new OpenRouterError("PROVIDER_UNAVAILABLE", status);
  if (!response.ok || body?.error) throw new OpenRouterError("MODEL_FAILED", status);
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") throw new OpenRouterError("EMPTY_RESPONSE", status);
  return content;
}
