import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/rls-transaction", () => ({ withRlsTransaction: vi.fn() }));
vi.mock("@/lib/ai/auth/assistant-context", () => ({ resolveAssistantAuthorization: vi.fn() }));
vi.mock("@/lib/auth/get-authenticated-session", () => ({ getAuthenticatedSession: vi.fn() }));
vi.mock("@/lib/db/rls-pool", () => ({ rlsPool: {} }));

import type { AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { getApprovalStatus } from "../approval-adapter";
import { getDocumentStatus } from "../documents-adapter";
import { getInspectionStatus } from "../inspection-adapter";
import { getLocationStatus } from "../location-adapter";
import { getPickListStatus } from "../picklist-adapter";
import { getTransferStatus } from "../transfer-adapter";
import { getWrrStatus } from "../wrr-adapter";

const noDataGrants: AssistantAuthorization = {
  persona: "floor",
  allowedTools: ["get_my_access"],
  context: {
    userId: "internal-user",
    profileStatus: "active",
    activeRoleKeys: ["warehouse_staff"],
    grants: [],
    partyScopes: [],
  },
};

describe("assistant data adapter denial boundary", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["WRR", () => getWrrStatus(noDataGrants)],
    ["approval", () => getApprovalStatus(noDataGrants)],
    ["transfer", () => getTransferStatus(noDataGrants)],
    ["pick list", () => getPickListStatus(noDataGrants)],
    ["inspection", () => getInspectionStatus(noDataGrants)],
    ["document", () => getDocumentStatus(noDataGrants)],
    ["location", () => getLocationStatus(noDataGrants)],
  ])("does not query %s records without its source grant", async (_label, load) => {
    const result = await load();
    expect(result.status).toBe("not_available");
    expect(result.facts).toEqual([]);
    expect(withRlsTransaction).not.toHaveBeenCalled();
  });
});
