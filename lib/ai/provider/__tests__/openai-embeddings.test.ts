import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createQueryEmbedding,
  EMBEDDING_DISCLOSURE_VERSION,
  embeddingDisclosureIsCurrent,
  embeddingPolicyIsReady,
  EmbeddingUnavailableError,
  OPENAI_EMBEDDING_DIMENSIONS,
  OPENAI_EMBEDDING_MODEL,
  resolveEmbeddingPolicy,
  type EmbeddingPolicy,
} from "../openai-embeddings";

const now = Date.parse("2026-12-18T12:00:00Z");
const ready: EmbeddingPolicy = {
  enabled: true, apiKey: "test-key", projectId: "project-test", environment: "staging",
  approvedRegion: "approved-region", verifiedRegion: "approved-region",
  zdrVerifiedAt: new Date(now - 1000).toISOString(), regionVerifiedAt: new Date(now - 1000).toISOString(),
  disclosureVerifiedAt: new Date(now - 1000).toISOString(),
  disclosureVersion: `${EMBEDDING_DISCLOSURE_VERSION}-approved-region`,
};
const acceptedVersion = `${EMBEDDING_DISCLOSURE_VERSION}-approved-region`;

describe("OpenAI semantic embedding gates", () => {
  it("fails closed when environment settings are absent", () => {
    expect(resolveEmbeddingPolicy({})).toBeNull();
    expect(embeddingPolicyIsReady(null, acceptedVersion, now)).toBe(false);
  });

  it("rejects stale or mismatched ZDR/region/disclosure attestations", () => {
    expect(embeddingPolicyIsReady({ ...ready, zdrVerifiedAt: "2026-01-01T00:00:00Z" }, acceptedVersion, now)).toBe(false);
    expect(embeddingPolicyIsReady({ ...ready, verifiedRegion: "other" }, EMBEDDING_DISCLOSURE_VERSION, now)).toBe(false);
    expect(embeddingPolicyIsReady(ready, "1.0.0", now)).toBe(false);
  });

  it("requires the current disclosure to name OpenAI, region, ZDR, question and help", () => {
    const policy = { ...ready, disclosureVersion: `${EMBEDDING_DISCLOSURE_VERSION}-approved-region` };
    expect(embeddingDisclosureIsCurrent({
      version: policy.disclosureVersion,
      contentMarkdown: "OpenAI receives the current question and approved help. Zero Data Retention is enabled for approved-region.",
    }, policy)).toBe(true);
    expect(embeddingDisclosureIsCurrent({
      version: policy.disclosureVersion,
      contentMarkdown: "OpenAI receives questions and help. Zero Data Retention is enabled.",
    }, policy)).toBe(false);
    expect(embeddingDisclosureIsCurrent({
      version: policy.disclosureVersion,
      contentMarkdown: "OpenAI receives the current question and approved help. Zero Data Retention may be eligible, but is not verified for approved-region.",
    }, policy)).toBe(false);
  });

  it("does not call provider when current disclosure is not acknowledged", async () => {
    const fetcher = vi.fn();
    const limit = vi.fn(async () => ({ success: true }));
    const limiters = { perUserHour: { limit }, perUserDay: { limit }, globalDay: { limit } };
    await expect(createQueryEmbedding("where is receiving?", { policy: ready, acknowledgedDisclosureVersion: null, userId: "u1", now, fetcher, limiters }))
      .rejects.toMatchObject({ reason: "disabled" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(limit).not.toHaveBeenCalled();
  });

  it("pins endpoint/model/dimensions and returns only a valid vector", async () => {
    const vector = Array.from({ length: OPENAI_EMBEDDING_DIMENSIONS }, () => 0.1);
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(_url).toBe("https://api.openai.com/v1/embeddings");
      expect(JSON.parse(String(init?.body))).toMatchObject({ model: OPENAI_EMBEDDING_MODEL, dimensions: OPENAI_EMBEDDING_DIMENSIONS });
      return Response.json({ data: [{ embedding: vector }] });
    }) as unknown as typeof fetch;
    const limit = vi.fn(async () => ({ success: true }));
    const limiters = { perUserHour: { limit }, perUserDay: { limit }, globalDay: { limit } };
    await expect(createQueryEmbedding(" receiving ", { policy: ready, acknowledgedDisclosureVersion: acceptedVersion, userId: "u1", now, fetcher, limiters }))
      .resolves.toHaveLength(OPENAI_EMBEDDING_DIMENSIONS);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(limit).toHaveBeenCalledTimes(3);
    expect(limit).toHaveBeenCalledWith("u1");
    expect(limit).toHaveBeenCalledWith("all-users");
  });

  it("blocks provider when any shared assistant budget is exhausted", async () => {
    const fetcher = vi.fn();
    const limiters = {
      perUserHour: { limit: vi.fn(async () => ({ success: false })) },
      perUserDay: { limit: vi.fn(async () => ({ success: true })) },
      globalDay: { limit: vi.fn(async () => ({ success: true })) },
    };
    await expect(createQueryEmbedding("question", { policy: ready, acknowledgedDisclosureVersion: acceptedVersion, userId: "u1", now, fetcher, limiters }))
      .rejects.toMatchObject({ reason: "budget_exhausted" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects oversized questions and malformed provider vectors", async () => {
    const fetcher = vi.fn();
    await expect(createQueryEmbedding("x".repeat(1601), { policy: ready, acknowledgedDisclosureVersion: acceptedVersion, userId: "u1", now, fetcher }))
      .rejects.toBeInstanceOf(EmbeddingUnavailableError);
    const limit = vi.fn(async () => ({ success: true }));
    const limiters = { perUserHour: { limit }, perUserDay: { limit }, globalDay: { limit } };
    await expect(createQueryEmbedding("query", { policy: ready, acknowledgedDisclosureVersion: acceptedVersion, now,
      userId: "u1", limiters, fetcher: (async () => Response.json({ data: [{ embedding: [1, 2] }] })) as typeof fetch }))
      .rejects.toMatchObject({ reason: "provider_error" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
