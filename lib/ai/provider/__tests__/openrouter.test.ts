import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("OpenRouter provider privacy and free-model gate", () => {
  it("refuses paid or unpinned models before making a network request", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_FREE_MODEL_ALLOWLIST", "provider/model-paid");
    vi.stubEnv("OPENROUTER_DATA_POLICY_APPROVED", "true");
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

  it("requires explicit provider data-policy approval", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_FREE_MODEL_ALLOWLIST", "provider/model:free");
    vi.stubEnv("OPENROUTER_DATA_POLICY_APPROVED", "false");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { callOpenRouter } = await import("../openrouter");

    await expect(callOpenRouter({
      purpose: "rag_answer",
      userId: "user-1",
      messages: [{ role: "user", content: "hello" }],
      maxTokens: 100,
    })).rejects.toMatchObject({ reason: "not_configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("fails closed when the shared distributed limiter is missing", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    vi.stubEnv("OPENROUTER_FREE_MODEL_ALLOWLIST", "provider/model:free");
    vi.stubEnv("OPENROUTER_DATA_POLICY_APPROVED", "true");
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
