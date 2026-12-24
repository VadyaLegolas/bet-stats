import { describe, expect, it } from "vitest";

import { completeChat, OpenRouterError } from "../../apps/api/src/modules/ai-review/openrouter.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const run = (fetchImpl: typeof fetch) => completeChat({
  fetchImpl, apiKey: "secret", model: "test/model:free", messages: [{ role: "user", content: "test" }],
});

describe("OpenRouter review responses", () => {
  it.each([
    [401, "KEY_REJECTED"], [402, "MODEL_UNAVAILABLE"], [404, "MODEL_UNAVAILABLE"],
    [429, "RATE_LIMITED"], [502, "PROVIDER_UNAVAILABLE"], [400, "MODEL_FAILED"],
  ])("classifies HTTP %s", async (status, code) => {
    await expect(run(async () => json({ error: { code: status, message: "secret" } }, status)))
      .rejects.toMatchObject({ code, status });
  });

  it("handles errors inside successful HTTP responses", async () => {
    await expect(run(async () => json({ error: { code: 503 } })))
      .rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 503 });
  });

  it("rejects reasoning without a final answer and malformed bodies", async () => {
    for (const body of [null, { choices: [{ message: { content: "  ", reasoning: "internal" } }] }]) {
      await expect(run(async () => json(body))).rejects.toMatchObject({ code: "EMPTY_RESPONSE" });
    }
  });

  it("distinguishes network errors and timeouts without exposing secrets", async () => {
    await expect(run(async () => { throw new Error("secret"); })).rejects.toEqual(new OpenRouterError("NETWORK_ERROR"));
    await expect(run(async () => { throw new DOMException("timeout", "TimeoutError"); }))
      .rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("preserves timeouts while reading the response body", async () => {
    const response = json({});
    Object.defineProperty(response, "json", { value: async () => { throw new DOMException("timeout", "TimeoutError"); } });
    await expect(run(async () => response)).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("assembles streamed text across network boundaries and ignores reasoning", async () => {
    const encoder = new TextEncoder();
    const wire = ': OPENROUTER PROCESSING\r\n\r\ndata: {"choices":[{"delta":{"reasoning":"hidden","content":"Привет "}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"мир"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
    const bytes = encoder.encode(wire);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let index = 0; index < bytes.length; index += 3) controller.enqueue(bytes.slice(index, index + 3));
        controller.close();
      },
    });
    const fetchImpl: typeof fetch = async (_url, init) => {
      expect(JSON.parse(String(init?.body)).stream).toBe(true);
      return new Response(stream, { headers: { "content-type": "text/event-stream" } });
    };
    await expect(run(fetchImpl)).resolves.toBe("Привет мир");
  });

  it("classifies errors arriving after streaming starts", async () => {
    const fetchImpl: typeof fetch = async () => new Response(
      'data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: {"error":{"code":429}}\n\n',
      { headers: { "content-type": "text/event-stream" } },
    );
    await expect(run(fetchImpl)).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });
  });

  it("retries a stream cut off before its terminal event", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      const data = calls === 1 ? 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'
        : 'data: {"choices":[{"delta":{"content":"complete"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
      return new Response(data, { headers: { "content-type": "text/event-stream" } });
    };
    await expect(run(fetchImpl)).resolves.toBe("complete");
    expect(calls).toBe(2);
  });

  it("returns only the final text and restricts routing to free endpoints", async () => {
    const fetchImpl: typeof fetch = async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { provider: { max_price: unknown } };
      expect(request.provider.max_price).toEqual({ prompt: 0, completion: 0 });
      return json({ choices: [{ message: { content: "answer", reasoning: "internal" } }] });
    };
    await expect(run(fetchImpl)).resolves.toBe("answer");
  });

  it("retries empty or truncated output once with a larger budget", async () => {
    for (const first of [
      { choices: [{ message: { content: null } }] },
      { choices: [{ finish_reason: "length", message: { content: "partial" } }] },
    ]) {
      const requests: { max_tokens: number; reasoning?: { effort: string }; provider: unknown }[] = [];
      const fetchImpl: typeof fetch = async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)));
        return requests.length === 1 ? json(first) : json({ choices: [{ message: { content: "complete" } }] });
      };
      await expect(run(fetchImpl)).resolves.toBe("complete");
      expect(requests.map((request) => request.reasoning?.effort)).toEqual(["low", "minimal"]);
      expect(requests[1]!.max_tokens).toBeGreaterThan(requests[0]!.max_tokens);
      expect(requests[1]!.provider).toEqual({ max_price: { prompt: 0, completion: 0 } });
    }
  });

  it("retries without reasoning controls when the provider rejects them", async () => {
    const requests: { reasoning?: unknown }[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      return requests.length === 1
        ? json({ error: { code: 400, message: "Reasoning effort is not supported" } }, 400)
        : json({ choices: [{ message: { content: "complete" } }] });
    };
    await expect(run(fetchImpl)).resolves.toBe("complete");
    expect(requests[1]!.reasoning).toBeUndefined();
  });

  it("does not retry indefinitely when the model keeps truncating", async () => {
    let calls = 0;
    await expect(run(async () => {
      calls += 1;
      return json({ choices: [{ finish_reason: "length", message: { content: null } }] });
    })).rejects.toMatchObject({ code: "OUTPUT_TRUNCATED" });
    expect(calls).toBe(2);
  });

  it("respects the model's completion limit on both attempts", async () => {
    const budgets: number[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      budgets.push((JSON.parse(String(init?.body)) as { max_tokens: number }).max_tokens);
      return budgets.length === 1 ? json({ choices: [] }) : json({ choices: [{ message: { content: "ok" } }] });
    };
    await expect(completeChat({ fetchImpl, apiKey: "secret", model: "test/model:free", messages: [], maxCompletionTokens: 4096 })).resolves.toBe("ok");
    expect(budgets).toEqual([4096, 4096]);
  });
});
