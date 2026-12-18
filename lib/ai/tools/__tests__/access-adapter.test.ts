import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/auth/assistant-context", () => ({
  resolveAssistantAuthorization: vi.fn(),
}));

import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { getMyAccess } from "../access-adapter";

const authorization: AssistantAuthorization = {
  persona: "floor",
  allowedTools: ["get_my_access"],
  context: {
    userId: "current-user",
    profileStatus: "active",
    activeRoleKeys: ["warehouse_staff", "supervisor"],
    grants: [
      { resource: "inventory", action: "read", scopeKind: "global" },
      { resource: "receiving", action: "view", scopeKind: "global" },
    ],
    partyScopes: [],
  },
};

describe("getMyAccess", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns only the current user's additive role and capability summary", async () => {
    vi.mocked(resolveAssistantAuthorization).mockResolvedValue(authorization);
    const result = await getMyAccess(authorization);
    expect(result.tool).toBe("get_my_access");
    expect(result.facts).toContainEqual({ currentActiveRoles: "supervisor, warehouse_staff" });
    expect(result.facts).toContainEqual({ effectiveCapability: "inventory.read (global)" });
    expect(result.facts).toContainEqual({ effectiveCapability: "receiving.view (global)" });
    expect(JSON.stringify(result)).not.toContain("current-user");
  });

  it("fails closed when the role/grant set changes during the request", async () => {
    vi.mocked(resolveAssistantAuthorization).mockResolvedValue({
      ...authorization,
      context: { ...authorization.context, grants: [] },
    });
    await expect(getMyAccess(authorization)).rejects.toThrow("authorization changed");
  });
});
