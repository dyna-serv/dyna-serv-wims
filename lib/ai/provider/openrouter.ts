import "server-only";

import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

export type OpenRouterPurpose = "chat" | "import_review" | "rag_answer";
export type OpenRouterMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type OpenRouterResult = {
  text: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
  requestId: string;
};

export class OpenRouterUnavailableError extends Error {
  constructor(
    readonly reason: "not_configured" | "budget_exhausted" | "provider_unavailable" | "invalid_response",
  ) {
    super("AI assistance is temporarily unavailable. Continue with the manual review workflow.");
    this.name = "OpenRouterUnavailableError";
  }
}

type LimitResult = { success: boolean };
type LimiterLike = { limit: (key: string) => Promise<LimitResult> };
let limiters: { perUserHour: LimiterLike; perUserDay: LimiterLike; globalDay: LimiterLike } | null | undefined;

function localWindowLimiter(limit: number, windowMs: number): LimiterLike {
  const buckets = new Map<string, { count: number; expiresAt: number }>();
  return {
    async limit(key) {
      const now = Date.now();
      const current = buckets.get(key);
      if (!current || current.expiresAt <= now) {
        buckets.set(key, { count: 1, expiresAt: now + windowMs });
        return { success: true };
      }
      if (current.count >= limit) return { success: false };
      current.count += 1;
      return { success: true };
    },
  };
}

function getLimiters() {
  if (limiters !== undefined) return limiters;
  // Upstash's direct setup uses UPSTASH_REDIS_REST_*. Its Vercel Marketplace
  // integration injects KV_REST_API_* instead; support both without copying
  // the same credentials into duplicate Vercel variables.
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    // Local development can run with a process-local cap. Production still
    // requires the shared Upstash guard so horizontally scaled instances
    // cannot exceed OpenRouter's free-tier budget together.
    limiters = process.env.NODE_ENV === "development" ? {
      perUserHour: localWindowLimiter(20, 60 * 60 * 1000),
      perUserDay: localWindowLimiter(100, 24 * 60 * 60 * 1000),
      globalDay: localWindowLimiter(40, 24 * 60 * 60 * 1000),
    } : null;
    return limiters;
  }
  const redis = new Redis({ url, token });
  limiters = {
    perUserHour: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(20, "1 h"), analytics: false, prefix: "wims:ai:user-hour" }),
    perUserDay: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(100, "1 d"), analytics: false, prefix: "wims:ai:user-day" }),
    // Stay below OpenRouter's current free-variant shared 50-request daily cap.
    globalDay: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(40, "1 d"), analytics: false, prefix: "wims:ai:global-day" }),
  };
  return limiters;
}

async function enforceBudget(userId: string): Promise<void> {
  const active = getLimiters();
  if (!active) throw new OpenRouterUnavailableError("not_configured");
  try {
    const [hour, day, global] = await Promise.all([
      active.perUserHour.limit(userId),
      active.perUserDay.limit(userId),
      active.globalDay.limit("all-users"),
    ]);
    if (!hour.success || !day.success || !global.success) {
      throw new OpenRouterUnavailableError("budget_exhausted");
    }
  } catch (error) {
    if (error instanceof OpenRouterUnavailableError) throw error;
    console.error("[ai] shared quota guard unavailable");
    throw new OpenRouterUnavailableError("not_configured");
  }
}

function configuredModel(): string {
  const configured = (process.env.OPENROUTER_FREE_MODEL_ALLOWLIST ?? "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  const model = configured[0];
  // OpenRouter's dedicated free router only selects free variants. It can
  // adapt as free IDs change while our per-request privacy filters remain on.
  if (!model || (model !== "openrouter/free" && !model.endsWith(":free"))) throw new OpenRouterUnavailableError("not_configured");
  return model;
}

export function isOpenRouterConfigured(): boolean {
  if (!process.env.OPENROUTER_API_KEY) return false;
  try {
    configuredModel();
  } catch {
    return false;
  }
  const hasSharedLimiter = Boolean(
    (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
    (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN),
  );
  return process.env.NODE_ENV === "development" || hasSharedLimiter;
}

/** Product-level gate: only send WIMS-derived content after provider policy review is recorded. */
export function isOpenRouterDataPolicyApproved(): boolean {
  return process.env.OPENROUTER_DATA_POLICY_APPROVED === "true";
}

function validateConfiguration(): { apiKey: string; model: string } {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = configuredModel();
  if (!apiKey) {
    throw new OpenRouterUnavailableError("not_configured");
  }
  return { apiKey, model };
}

/** Server-only provider call with free-model and per-request privacy routing constraints. */
export async function callOpenRouter(input: {
  purpose: OpenRouterPurpose;
  userId: string;
  messages: readonly OpenRouterMessage[];
  maxTokens: number;
}): Promise<OpenRouterResult> {
  if (!input.userId || input.messages.length < 1 || input.messages.length > 24) {
    throw new OpenRouterUnavailableError("invalid_response");
  }
  const { apiKey, model } = validateConfiguration();
  await enforceBudget(input.userId);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  let response: Response | undefined;
  let payload: unknown;
  try {
    response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.OPENROUTER_HTTP_REFERER ?? "https://wims.dyna-serv.com",
        "X-Title": "Dyna-Serv WIMS",
      },
      body: JSON.stringify({
        model,
        messages: input.messages,
        max_tokens: Math.max(64, Math.min(input.maxTokens, 1200)),
        temperature: 0.2,
        stream: false,
        response_format: { type: "json_object" },
        provider: { allow_fallbacks: false, data_collection: "deny", zdr: true },
        metadata: { purpose: input.purpose },
      }),
    });
    if (response.ok) payload = await response.json();
  } catch {
    throw new OpenRouterUnavailableError("provider_unavailable");
  } finally {
    clearTimeout(timeout);
  }

  if (!response) throw new OpenRouterUnavailableError("provider_unavailable");
  if (!response.ok) {
    // Do not log provider response bodies: they may echo prompt or source data.
    console.error("[ai] OpenRouter request failed", { status: response.status, purpose: input.purpose });
    throw new OpenRouterUnavailableError("provider_unavailable");
  }
  if (!payload || typeof payload !== "object") throw new OpenRouterUnavailableError("invalid_response");
  const record = payload as {
    id?: unknown;
    model?: unknown;
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  };
  const text = record.choices?.[0]?.message?.content;
  if (typeof text !== "string" || text.length === 0 || text.length > 12000) {
    throw new OpenRouterUnavailableError("invalid_response");
  }
  return {
    text,
    model: typeof record.model === "string" ? record.model : model,
    requestId: typeof record.id === "string" ? record.id : crypto.randomUUID(),
    usage: {
      promptTokens: typeof record.usage?.prompt_tokens === "number" ? record.usage.prompt_tokens : 0,
      completionTokens: typeof record.usage?.completion_tokens === "number" ? record.usage.completion_tokens : 0,
    },
  };
}
