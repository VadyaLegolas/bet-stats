import { FREE_MODEL_ID } from "@bet-stats/domain";

/** The only place that talks to OpenRouter. Neither the key nor a response body is ever logged or returned. */

const BASE_URL = "https://openrouter.ai/api/v1";
const MODELS_TIMEOUT_MS = 8_000;
const CHAT_TIMEOUT_MS = 300_000;
const MAX_STREAM_CHARS = 1_000_000;

export interface FreeModel {
  readonly id: string;
  readonly name: string;
  readonly maxCompletionTokens?: number;
}

export type ChatMessage = Readonly<{ role: "system" | "user"; content: string }>;

export class OpenRouterError extends Error {
  constructor(readonly code: "MODELS_UNAVAILABLE" | "RATE_LIMITED" | "KEY_REJECTED" | "MODEL_FAILED" | "TIMEOUT" | "NETWORK_ERROR" | "PROVIDER_UNAVAILABLE" | "MODEL_UNAVAILABLE" | "EMPTY_RESPONSE" | "OUTPUT_TRUNCATED" | "REASONING_UNSUPPORTED", readonly status?: number) {
    super(status === undefined ? code : `${code} (HTTP ${status})`);
  }
}

interface ListedModel {
  id?: unknown;
  name?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown };
  architecture?: { output_modalities?: unknown };
  top_provider?: { max_completion_tokens?: unknown };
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
      .map((model) => ({ id: model.id as string, name: typeof model.name === "string" ? model.name : (model.id as string),
        ...(typeof model.top_provider?.max_completion_tokens === "number" && Number.isSafeInteger(model.top_provider.max_completion_tokens)
          && model.top_provider.max_completion_tokens > 0 ? { maxCompletionTokens: model.top_provider.max_completion_tokens } : {}) }))
      .sort((left, right) => left.name.localeCompare(right.name));
  } catch {
    throw new OpenRouterError("MODELS_UNAVAILABLE");
  }
}

type ChatInput = { fetchImpl: typeof fetch; apiKey: string; model: string; messages: readonly ChatMessage[]; maxCompletionTokens?: number };
type ChatBody = { choices?: readonly { finish_reason?: unknown; message?: { content?: unknown } }[]; error?: { code?: unknown; message?: unknown } };

/** OpenRouter sends one JSON chunk per data line and may send comments while queuing. */
async function readChatStream(response: Response): Promise<ChatBody> {
  if (!response.body) throw new OpenRouterError("EMPTY_RESPONSE", response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finish: unknown;
  let done = false;
  let size = 0;
  const consume = (line: string): ChatBody | undefined => {
    if (!line.startsWith("data:")) return undefined;
    const data = line.slice(5).trim();
    if (!data) return undefined;
    if (data === "[DONE]") { done = true; return undefined; }
    let chunk: { error?: ChatBody["error"]; choices?: readonly { finish_reason?: unknown; delta?: { content?: unknown } }[] };
    try { chunk = JSON.parse(data) as typeof chunk; } catch { throw new OpenRouterError("OUTPUT_TRUNCATED", response.status); }
    if (!chunk || typeof chunk !== "object") throw new OpenRouterError("OUTPUT_TRUNCATED", response.status);
    if (chunk.error) return { error: chunk.error };
    const choice = chunk.choices?.[0];
    if (typeof choice?.delta?.content === "string") content += choice.delta.content;
    if (choice?.finish_reason != null) finish = choice.finish_reason;
    if (finish === "error") return { error: { code: 502 } };
    return undefined;
  };
  try {
    while (!done) {
      const part = await reader.read();
      const decoded = decoder.decode(part.value, { stream: !part.done });
      size += decoded.length;
      if (size > MAX_STREAM_CHARS) throw new OpenRouterError("OUTPUT_TRUNCATED", response.status);
      buffer += decoded;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const error = consume(line);
        if (error) return error;
        if (done) break;
      }
      if (part.done) {
        if (buffer) { const error = consume(buffer); if (error) return error; }
        break;
      }
    }
    if (!done && finish == null) throw new OpenRouterError("OUTPUT_TRUNCATED", response.status);
    return { choices: [{ finish_reason: finish, message: { content } }] };
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function completeChat(input: ChatInput): Promise<string> {
  // Both attempts share one deadline, including time spent reading the response.
  const signal = AbortSignal.timeout(CHAT_TIMEOUT_MS);
  const budget = (requested: number) => Math.min(requested, input.maxCompletionTokens ?? requested);
  try {
    return await requestChat(input, signal, "low", budget(16_384));
  } catch (error) {
    if (!(error instanceof OpenRouterError) || signal.aborted) throw error;
    if (error.code === "REASONING_UNSUPPORTED") return requestChat(input, signal, undefined, budget(16_384));
    if (error.code === "EMPTY_RESPONSE" || error.code === "OUTPUT_TRUNCATED") {
      return requestChat(input, signal, "minimal", budget(32_768));
    }
    throw error;
  }
}

async function requestChat(input: ChatInput, signal: AbortSignal, effort: "low" | "minimal" | undefined, maxTokens: number): Promise<string> {
  let response: Response;
  let body: ChatBody | null;
  try {
    response = await input.fetchImpl(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${input.apiKey}`, "content-type": "application/json" },
      // max_price keeps the router from ever choosing a paid endpoint.
      body: JSON.stringify({ model: input.model, messages: input.messages, temperature: 0.2, max_tokens: maxTokens, stream: true,
        ...(effort ? { reasoning: { effort, exclude: true } } : {}),
        provider: { max_price: { prompt: 0, completion: 0 } } }),
      signal,
    });
    if (response.ok && response.headers.get("content-type")?.includes("text/event-stream")) {
      body = await readChatStream(response);
    } else {
      body = (await response.json().catch((error: unknown) => {
        if (error instanceof SyntaxError) return null;
        throw error;
      })) as typeof body;
    }
  } catch (error) {
    if (error instanceof OpenRouterError) throw error;
    throw new OpenRouterError(signal.aborted || (error instanceof Error && error.name === "TimeoutError") ? "TIMEOUT" : "NETWORK_ERROR");
  }
  // OpenRouter also reports provider failures as 200 with an `error` object.
  const status = typeof body?.error?.code === "number" ? body.error.code : response.status;
  if (status === 429) throw new OpenRouterError("RATE_LIMITED", status);
  if (status === 401 || status === 403) throw new OpenRouterError("KEY_REJECTED", status);
  if (status === 402 || status === 404) throw new OpenRouterError("MODEL_UNAVAILABLE", status);
  if (status >= 500) throw new OpenRouterError("PROVIDER_UNAVAILABLE", status);
  if (status === 400 && effort && typeof body?.error?.message === "string" && /reasoning|effort/i.test(body.error.message)
    && /unsupported|not support|invalid|not allowed|mandatory|cannot|must/i.test(body.error.message)) {
    throw new OpenRouterError("REASONING_UNSUPPORTED", status);
  }
  if (!response.ok || body?.error) throw new OpenRouterError("MODEL_FAILED", status);
  if (body?.choices?.[0]?.finish_reason === "length") throw new OpenRouterError("OUTPUT_TRUNCATED", status);
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") throw new OpenRouterError("EMPTY_RESPONSE", status);
  return content;
}
