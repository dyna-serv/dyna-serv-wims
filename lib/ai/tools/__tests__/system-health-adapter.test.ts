import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/auth/assistant-context", () => ({ resolveAssistantAuthorization: vi.fn() }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({ getAuthenticatedSession: vi.fn() }));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));
vi.mock("@/lib/db/rls-transaction", () => ({ withRlsTransaction: vi.fn() }));

import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { getSystemHealth } from "../system-health-adapter";

const allowed: AssistantAuthorization = {
  persona: "administrator",
  allowedTools: ["get_system_health"],
  context: {
    userId: "user-1",
    profileStatus: "active",
    activeRoleKeys: ["administrator"],
    grants: [{ resource: "diagnostics", action: "read", scopeKind: "global" }],
    partyScopes: [],
  },
};

function healthRow(service_key: string, overrides: Record<string, unknown> = {}) {
  return {
    service_key,
    status: "ok",
    finding_code: "ready",
    observed_at: new Date().toISOString(),
    latency_ms: 42,
    ...overrides,
  };
}

describe("getSystemHealth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("WIMS_ENVIRONMENT", "production");
    vi.mocked(resolveAssistantAuthorization).mockResolvedValue(allowed);
    vi.mocked(withRlsTransaction).mockImplementation(async (_deps, callback) => callback({
      db: { execute: vi.fn().mockResolvedValue({ rows: [] }) },
    } as never, { userId: "user-1" } as never).then((value) => ({ kind: "ok", value }) as never));
  });

  it("denies without diagnostics.read and does not query", async () => {
    const result = await getSystemHealth({ ...allowed, context: { ...allowed.context, grants: [] } });
    expect(result.status).toBe("not_available");
    expect(result.facts).toEqual([]);
    expect(withRlsTransaction).not.toHaveBeenCalled();
  });

  it("denies if the grant is revoked during the request", async () => {
    vi.mocked(resolveAssistantAuthorization).mockResolvedValue({
      ...allowed,
      context: { ...allowed.context, grants: [] },
    });
    const result = await getSystemHealth(allowed);
    expect(result.status).toBe("not_available");
    expect(withRlsTransaction).not.toHaveBeenCalled();
  });

  it("runs the query only inside the current user's RLS transaction", async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [healthRow("database")] });
    vi.mocked(withRlsTransaction).mockImplementation(async (_deps, callback) => callback({
      db: { execute },
    } as never, { userId: "user-1" } as never).then((value) => ({ kind: "ok", value }) as never));
    const result = await getSystemHealth(allowed);
    expect(withRlsTransaction).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]?.serviceKey).toBe("database");
  });

  it("maps only fixed health fields, marks stale readings, and caps results at two", async () => {
    const rows = [
      healthRow("wims_app", { observed_at: new Date(Date.now() - 16 * 60_000) }),
      healthRow("database", { status: "degraded", finding_code: "schema_incomplete" }),
      healthRow("not-allowlisted", { secret: "do not expose" }),
    ];
    vi.mocked(withRlsTransaction).mockImplementation(async (_deps, callback) => callback({
      db: { execute: vi.fn().mockResolvedValue({ rows }) },
    } as never, { userId: "user-1" } as never).then((value) => ({ kind: "ok", value }) as never));

    const result = await getSystemHealth(allowed);
    expect(result.facts).toHaveLength(2);
    expect(result.facts.map((fact) => fact.serviceKey)).toEqual(["wims_app", "database"]);
    expect(result.facts[0]?.status).toBe("stale");
    expect(result.facts[1]).toMatchObject({ status: "degraded", findingCode: "schema_incomplete", latencyMs: 42 });
    expect(Object.keys(result.facts[0] ?? {}).sort()).toEqual(["findingCode", "latencyMs", "observedAt", "serviceKey", "status"]);
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.sourceLabel).toBe("WIMS health checks");
    expect(result).not.toHaveProperty("href");
    expect(result.facts[0]).not.toHaveProperty("href");
  });
});
