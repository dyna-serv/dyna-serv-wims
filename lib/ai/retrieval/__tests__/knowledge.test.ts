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

  it("includes approved workflow guidance while keeping live data permission-filtered", () => {
    const receiving = context(["warehouse_staff"], [
      { resource: "receiving", action: "view", scopeKind: "global" },
    ]);
    const receivingHelp = ASSISTANT_KNOWLEDGE.find((document) => document.id === "receiving-wrr-expected-versus-actual");
    const importHelp = ASSISTANT_KNOWLEDGE.find((document) => document.id === "import-human-review-contract");
    expect(receivingHelp && canReadKnowledgeDocument(receivingHelp, receiving)).toBe(true);
    expect(importHelp && canReadKnowledgeDocument(importHelp, receiving)).toBe(true);
    expect(rankKnowledgeDocuments("WRR expected versus actual received quantity", ASSISTANT_KNOWLEDGE, "receiving")[0]?.id)
      .toBe("receiving-wrr-expected-versus-actual");
  });

  it("gates financial document semantics on the explicit financial capability", () => {
    const supervisor = context(["supervisor"], [
      { resource: "documents", action: "read", scopeKind: "global" },
      { resource: "reporting", action: "read", scopeKind: "global" },
    ]);
    const finance = context(["supervisor"], [
      ...supervisor.grants,
      { resource: "reporting", action: "financial_read", scopeKind: "global" },
    ]);
    const document = ASSISTANT_KNOWLEDGE.find((entry) => entry.id === "trading-and-vmi-price-semantics");
    expect(document && canReadKnowledgeDocument(document, supervisor)).toBe(false);
    expect(document && canReadKnowledgeDocument(document, finance)).toBe(true);
  });

  it("selects only allowlisted analytics topics from question text", () => {
    expect(inferAssistantAnalyticsTopic("How much qty_remaining do we have?")).toBe("inventory");
    expect(inferAssistantAnalyticsTopic("Summarize last week's transaction activity")).toBe("activity");
    expect(inferAssistantAnalyticsTopic("What is our gross margin?")).toBe("financial");
    expect(inferAssistantAnalyticsTopic("Explain my organization's pick lists")).toBe("party");
    expect(inferAssistantAnalyticsTopic("What does the dashboard show?")).toBe("overview");
  });
});
