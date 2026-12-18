import type { KnowledgeDocument } from "./knowledge";

const VERSION = "wims-knowledge-2026-12-18" as const;

/** Financial workflow explanations remain gated; this corpus contains no values. */
export const FINANCIAL_BOUNDARY_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "trading-and-vmi-price-semantics",
    title: "Trading and VMI price semantics",
    text: "Trading price recorded on a document is the final price for that transaction. A VMI price on a document is a per-release reference, not a new price for the whole stored balance. The assistant may explain these definitions for users with financial reporting access, but any live amounts, costs, margin, or billing facts must come from a current authorized projection and include its as-of time.",
    sourceLabel: "Trading Pricing and Reporting — document price semantics",
    sourcePath: "specs/13-trading-orders-and-pricing/requirements.md",
    audience: "internal",
    requiredCapabilities: ["reporting.financial_read"],
    pageKeys: ["billing", "reports"],
    version: VERSION,
  },
];
