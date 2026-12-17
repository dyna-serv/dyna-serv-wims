import { describe, expect, it } from "vitest";
import type { AuthorizationContext } from "@/lib/rbac/session";
import {
  ASSISTANT_KNOWLEDGE,
  canReadKnowledgeDocument,
  inferAssistantAnalyticsTopic,
  rankKnowledgeDocuments,
} from "../knowledge";

function context(
  activeRoleKeys: string[],
  grants: AuthorizationContext["grants"],
): AuthorizationContext {
  return {
    userId: "user-1",
    profileStatus: "active",
    activeRoleKeys,
    grants,
    partyScopes: [],
  };
}

describe("assistant knowledge retrieval", () => {
  it("ranks report definitions for report questions and respects page relevance", () => {
    const results = rankKnowledgeDocuments(
      "what does Total Committed Qty mean",
      ASSISTANT_KNOWLEDGE,
      "reports",
    );
    expect(results[0]?.id).toBe("dashboard-kpi-definitions");
  });

  it("retrieves safe assistant troubleshooting guidance", () => {
    const results = rankKnowledgeDocuments(
      "Why is the assistant unavailable with a provider error?",
      ASSISTANT_KNOWLEDGE,
      "general",
    );
    expect(results[0]?.id).toBe("assistant-service-troubleshooting");
    expect(results[0]?.text).toContain("Never share an API key");
  });

  it("does not expose internal financial or migration guidance to party contexts", () => {
    const party = context(["party_user"], [
      { resource: "reporting", action: "party_read", scopeKind: "assigned_party" },
    ]);
    const internalFinancial = ASSISTANT_KNOWLEDGE.find((document) => document.id === "financial-visibility");
    const migration = ASSISTANT_KNOWLEDGE.find((document) => document.id === "migration-review-help");
    const partyAnalytics = ASSISTANT_KNOWLEDGE.find((document) => document.id === "dashboard-party-analytics");

    expect(internalFinancial && canReadKnowledgeDocument(internalFinancial, party)).toBe(false);
    expect(migration && canReadKnowledgeDocument(migration, party)).toBe(false);
    expect(partyAnalytics && canReadKnowledgeDocument(partyAnalytics, party)).toBe(true);
  });

  it("requires reporting financial access for internal financial guidance", () => {
    const supervisor = context(["supervisor"], [
      { resource: "reporting", action: "read", scopeKind: "global" },
    ]);
    const financial = ASSISTANT_KNOWLEDGE.find((document) => document.id === "financial-visibility");
    expect(financial && canReadKnowledgeDocument(financial, supervisor)).toBe(false);
  });

  it("selects only allowlisted analytics topics from question text", () => {
    expect(inferAssistantAnalyticsTopic("How much qty_remaining do we have?")).toBe("inventory");
    expect(inferAssistantAnalyticsTopic("Summarize last week's transaction activity")).toBe("activity");
    expect(inferAssistantAnalyticsTopic("What is our gross margin?")).toBe("financial");
    expect(inferAssistantAnalyticsTopic("Explain my organization's pick lists")).toBe("party");
    expect(inferAssistantAnalyticsTopic("What does the dashboard show?")).toBe("overview");
  });
});
