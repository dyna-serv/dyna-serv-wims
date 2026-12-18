import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSql, mockHealth } = vi.hoisted(() => {
  const query = Object.assign(vi.fn(async () => []), { end: vi.fn(async () => undefined) });
  return { mockSql: query, mockHealth: vi.fn() };
});

vi.mock("postgres", () => ({ default: vi.fn(() => mockSql) }));
vi.mock("@/app/api/health/route", () => ({ GET: mockHealth }));

import { POST } from "./route";

describe("internal system health snapshot collector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_HEALTH_SNAPSHOT_SHARED_SECRET", "test-secret");
    vi.stubEnv("SYSTEM_HEALTH_SNAPSHOT_DATABASE_URL", "postgres://collector:test@localhost/wims");
    vi.stubEnv("WIMS_ENVIRONMENT", "production");
    mockHealth.mockResolvedValue(Response.json({ status: "ok", database: "reachable", schema: "ready" }));
  });

  it("rejects unauthorized calls before checking health or opening a writer connection", async () => {
    const response = await POST(new Request("https://wims.example/api/internal/system-health-snapshot", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(mockHealth).not.toHaveBeenCalled();
    expect(mockSql).not.toHaveBeenCalled();
  });

  it("records only the fixed app and database projections under the environment collector", async () => {
    const response = await POST(new Request("https://wims.example/api/internal/system-health-snapshot", {
      method: "POST",
      headers: { "x-system-health-snapshot-secret": "test-secret" },
    }));
    expect(response.status).toBe(200);
    expect(mockSql).toHaveBeenCalledTimes(2);
    expect(mockSql.mock.calls[0]?.slice(1)).toEqual(["wims_app", "production", "ok", "ready", null]);
    expect(mockSql.mock.calls[1]?.slice(1, 5)).toEqual(["database", "production", "ok", "ready"]);
    expect(mockSql.end).toHaveBeenCalledTimes(1);
  });

  it("records a bounded schema finding without exposing health payload details", async () => {
    mockHealth.mockResolvedValue(Response.json({ status: "not_ready", database: "schema_incomplete", secret: "never store" }, { status: 503 }));
    const response = await POST(new Request("https://wims.example/api/internal/system-health-snapshot", {
      method: "POST",
      headers: { "x-system-health-snapshot-secret": "test-secret" },
    }));
    expect(response.status).toBe(200);
    expect(mockSql.mock.calls[1]?.slice(1, 5)).toEqual(["database", "production", "degraded", "schema_incomplete"]);
    expect(JSON.stringify(await response.json())).not.toContain("never store");
  });

  it("fails closed when environment or collector URL is missing", async () => {
    vi.stubEnv("SYSTEM_HEALTH_SNAPSHOT_DATABASE_URL", "");
    const response = await POST(new Request("https://wims.example/api/internal/system-health-snapshot", {
      method: "POST",
      headers: { "x-system-health-snapshot-secret": "test-secret" },
    }));
    expect(response.status).toBe(503);
    expect(mockHealth).not.toHaveBeenCalled();
    expect(mockSql).not.toHaveBeenCalled();
  });
});
