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

  it("returns only the final text and restricts routing to free endpoints", async () => {
    const fetchImpl: typeof fetch = async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { provider: { max_price: unknown } };
      expect(request.provider.max_price).toEqual({ prompt: 0, completion: 0 });
      return json({ choices: [{ message: { content: "answer", reasoning: "internal" } }] });
    };
    await expect(run(fetchImpl)).resolves.toBe("answer");
  });
});
