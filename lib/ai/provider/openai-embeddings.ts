import "server-only";

import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";
export const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small" as const;
export const OPENAI_EMBEDDING_DIMENSIONS = 1536;
export const EMBEDDING_DISCLOSURE_VERSION = "1.1.0";
const ENDPOINT = "https://api.openai.com/v1/embeddings";
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_INPUT = 1600;

export type EmbeddingPolicy = {
  enabled: boolean;
  apiKey: string;
  projectId: string;
  environment: string;
  approvedRegion: string;
  verifiedRegion: string;
  zdrVerifiedAt: string;
  regionVerifiedAt: string;
  disclosureVerifiedAt: string;
  disclosureVersion: string;
};

export class EmbeddingUnavailableError extends Error {
  constructor(readonly reason: "disabled" | "invalid_input" | "provider_error" | "budget_exhausted" | "not_configured") {
    super("Semantic search is unavailable; lexical search remains available.");
    this.name = "EmbeddingUnavailableError";
  }
}

type Limiter = { limit: (key: string) => Promise<{ success: boolean }> };
type SemanticLimiters = { perUserHour: Limiter; perUserDay: Limiter; globalDay: Limiter };
let activeLimiters: SemanticLimiters | null | undefined;

function localLimiter(max: number, windowMs: number): Limiter {
  const buckets = new Map<string, { count: number; expiresAt: number }>();
  return { async limit(key) {
    const now = Date.now();
    const value = buckets.get(key);
    if (!value || value.expiresAt <= now) {
      buckets.set(key, { count: 1, expiresAt: now + windowMs });
      return { success: true };
    }
    if (value.count >= max) return { success: false };
    value.count += 1;
    return { success: true };
  } };
}

function getSemanticLimiters(): SemanticLimiters | null {
  if (activeLimiters !== undefined) return activeLimiters;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    activeLimiters = process.env.NODE_ENV === "development" ? {
      perUserHour: localLimiter(20, 60 * 60 * 1000),
      perUserDay: localLimiter(100, 24 * 60 * 60 * 1000),
      globalDay: localLimiter(40, 24 * 60 * 60 * 1000),
    } : null;
    return activeLimiters;
  }
  const redis = new Redis({ url, token });
  activeLimiters = {
    // Share the existing assistant counters so semantic and chat requests
    // cannot each consume a separate allowance.
    perUserHour: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(20, "1 h"), analytics: false, prefix: "wims:ai:semantic:user-hour" }),
    perUserDay: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(100, "1 d"), analytics: false, prefix: "wims:ai:semantic:user-day" }),
    globalDay: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(40, "1 d"), analytics: false, prefix: "wims:ai:semantic:global-day" }),
  };
  return activeLimiters;
}

async function enforceSemanticBudget(userId: string, injected?: SemanticLimiters): Promise<void> {
  const limiters = injected ?? getSemanticLimiters();
  if (!limiters) throw new EmbeddingUnavailableError("not_configured");
  try {
    const [hour, day, global] = await Promise.all([
      limiters.perUserHour.limit(userId),
      limiters.perUserDay.limit(userId),
      limiters.globalDay.limit("all-users"),
    ]);
    if (!hour.success || !day.success || !global.success) throw new EmbeddingUnavailableError("budget_exhausted");
  } catch (error) {
    if (error instanceof EmbeddingUnavailableError) throw error;
    throw new EmbeddingUnavailableError("not_configured");
  }
}

export function setSemanticLimitersForTests(value: SemanticLimiters | undefined): void {
  activeLimiters = value;
}

export function resolveEmbeddingPolicy(env: Record<string, string | undefined> = process.env): EmbeddingPolicy | null {
  const environment = env.WIMS_ENVIRONMENT;
  const allowed = ["development", "preview", "staging", "production"];
  if (!environment || !allowed.includes(environment)) return null;
  return {
    enabled: env.OPENAI_EMBEDDINGS_ENABLED === "true",
    apiKey: env.OPENAI_API_KEY ?? "",
    projectId: env.OPENAI_EMBEDDINGS_PROJECT_ID ?? "",
    environment,
    approvedRegion: env.OPENAI_EMBEDDINGS_APPROVED_REGION ?? "",
    verifiedRegion: env.OPENAI_EMBEDDINGS_VERIFIED_REGION ?? "",
    zdrVerifiedAt: env.OPENAI_EMBEDDINGS_ZDR_VERIFIED_AT ?? "",
    regionVerifiedAt: env.OPENAI_EMBEDDINGS_REGION_VERIFIED_AT ?? "",
    disclosureVerifiedAt: env.OPENAI_EMBEDDINGS_DISCLOSURE_VERIFIED_AT ?? "",
    disclosureVersion: env.OPENAI_EMBEDDINGS_DISCLOSURE_VERSION ?? "",
  };
}

function recent(value: string, now: number): boolean {
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now && now - time <= MAX_AGE_MS;
}

export function embeddingPolicyIsReady(
  policy: EmbeddingPolicy | null,
  acknowledgedDisclosureVersion: string | null,
  now = Date.now(),
): boolean {
  return Boolean(policy?.enabled && ["development", "preview", "staging", "production"].includes(policy.environment) && policy.apiKey && policy.projectId &&
    policy.approvedRegion && policy.verifiedRegion === policy.approvedRegion &&
    recent(policy.zdrVerifiedAt, now) && recent(policy.regionVerifiedAt, now) && recent(policy.disclosureVerifiedAt, now) &&
    policy.disclosureVersion.startsWith(`${EMBEDDING_DISCLOSURE_VERSION}-`) &&
    policy.disclosureVersion.endsWith(`-${policy.approvedRegion}`) &&
    acknowledgedDisclosureVersion === policy.disclosureVersion);
}

export function embeddingDisclosureIsCurrent(
  document: { version: string; contentMarkdown: string } | null,
  policy: EmbeddingPolicy | null = resolveEmbeddingPolicy(),
): boolean {
  if (!document || !policy?.approvedRegion ||
    document.version !== policy.disclosureVersion ||
    policy.disclosureVersion !== `${EMBEDDING_DISCLOSURE_VERSION}-${policy.approvedRegion}`) return false;
  const content = document.contentMarkdown.toLocaleLowerCase();
  if (/\b(?:not enabled|not approved|not verified|unverified|disabled)\b/.test(content)) return false;
  return content.includes("openai") &&
    content.includes(policy.approvedRegion.toLocaleLowerCase()) &&
    /(?:zero data retention|\bzdr\b)[^.]{0,100}\b(?:enabled|approved|active|verified)\b/.test(content) &&
    content.includes("question") && content.includes("help");
}

export async function createQueryEmbedding(
  query: string,
  input: {
    policy?: EmbeddingPolicy | null;
    acknowledgedDisclosureVersion: string | null;
    userId: string;
    limiters?: SemanticLimiters;
    now?: number;
    fetcher?: typeof fetch;
  },
): Promise<number[]> {
  if (typeof query !== "string" || !query.trim() || query.length > MAX_INPUT) {
    throw new EmbeddingUnavailableError("invalid_input");
  }
  const policy = input.policy === undefined ? resolveEmbeddingPolicy() : input.policy;
  if (!embeddingPolicyIsReady(policy, input.acknowledgedDisclosureVersion, input.now)) {
    throw new EmbeddingUnavailableError("disabled");
  }
  await enforceSemanticBudget(input.userId, input.limiters);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await (input.fetcher ?? fetch)(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${policy!.apiKey}`,
        "Content-Type": "application/json",
        "OpenAI-Project": policy!.projectId,
      },
      body: JSON.stringify({ model: OPENAI_EMBEDDING_MODEL, input: query.trim(), dimensions: OPENAI_EMBEDDING_DIMENSIONS }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error("provider");
    const payload: unknown = await response.json();
    const vector = (payload as { data?: Array<{ embedding?: unknown }> })?.data?.[0]?.embedding;
    if (!Array.isArray(vector) || vector.length !== OPENAI_EMBEDDING_DIMENSIONS ||
      !vector.every((v) => typeof v === "number" && Number.isFinite(v))) throw new Error("provider");
    return vector as number[];
  } catch {
    throw new EmbeddingUnavailableError("provider_error");
  } finally {
    clearTimeout(timeout);
  }
}
