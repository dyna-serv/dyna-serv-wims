import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("OpenRouter provider privacy and free-model gate", () => {
  it("keeps migration-derived requests disabled until the provider data policy is explicitly approved", async () => {
    vi.stubEnv("OPENROUTER_DATA_POLICY_APPROVED", "false");
    const { isOpenRouterDataPolicyApproved } = await import("../openrouter");
    expect(isOpenRouterDataPolicyApproved()).toBe(false);
    vi.stubEnv("OPENROUTER_DATA_POLICY_APPROVED", "true");
    expect(isOpenRouterDataPolicyApproved()).toBe(true);
  });

  it("refuses paid or unpinned models before making a network request", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_FREE_MODEL_ALLOWLIST", "provider/model-paid");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { callOpenRouter } = await import("../openrouter");

    await expect(callOpenRouter({
      purpose: "chat",
      userId: "user-1",
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
    })).rejects.toMatchObject({ reason: "not_configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("enforces per-request privacy routing without a separate approval flag", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_FREE_MODEL_ALLOWLIST", "openrouter/free");
    vi.stubEnv("OPENROUTER_DATA_POLICY_APPROVED", "false");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({
      id: "request-1",
      model: "provider/model:free",
      choices: [{ message: { content: "{}" } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const { callOpenRouter } = await import("../openrouter");

    const result = await callOpenRouter({
      purpose: "rag_answer",
      userId: "user-1",
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
    });
    expect(result.text).toBe("{}");
    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as { provider: Record<string, unknown> };
    expect(body.provider).toEqual({ allow_fallbacks: false, data_collection: "deny", zdr: true });
    fetchSpy.mockRestore();
  });

  it("fails closed when the shared distributed limiter is missing", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_FREE_MODEL_ALLOWLIST", "provider/model:free");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { callOpenRouter } = await import("../openrouter");

    await expect(callOpenRouter({
      purpose: "import_review",
      userId: "user-1",
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
    })).rejects.toMatchObject({ reason: "not_configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
