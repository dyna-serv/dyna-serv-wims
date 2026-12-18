import type { KnowledgeDocument } from "./knowledge";

const VERSION = "wims-knowledge-2026-12-18" as const;

/** Approved explanatory sources for document and import review; no live records. */
export const IMPORT_DOCUMENT_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "import-human-review-contract",
    title: "Import suggestions and human review",
    text: "Imports use deterministic parsing, normalization, duplicate checks, validation, and reconciliation as the authority. AI assistance is optional and may suggest mappings or explain already-produced validation results. Suggestions are untrusted: a person reviews each suggestion, explicitly accepts or rejects it, and the server reruns validation. AI cannot clear blocking issues, approve a batch, or commit canonical records. The normal authorized import workflow remains available when AI is disabled or unavailable.",
    sourceLabel: "Data Migration & Seeding — AI-Assisted Import Review",
    sourcePath: "specs/24-data-migration-and-seeding/amendment-ai-assisted-review.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["migration", "master_data", "receiving", "inventory"],
    version: VERSION,
  },
  {
    id: "supported-import-surfaces",
    title: "Supported import review surfaces",
    text: "The approved AI suggestion pattern applies to UBoT migration, CIPL receiving, DRA pick-list requests, and bulk item enrollment where each owning workflow permits it. Suggestions use bounded workbook metadata or server-generated candidate sets; the system does not infer missing owners, item codes, lot identities, quantities, dates, rates, or historical movements. Opening Stock import is not a separate supported path; opening balances use UBoT migration.",
    sourceLabel: "Data Migration & Seeding — AI-Assisted Import Review",
    sourcePath: "specs/24-data-migration-and-seeding/amendment-ai-assisted-review.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["migration", "master_data", "receiving", "inventory"],
    version: VERSION,
  },
  {
    id: "document-artifact-boundary",
    title: "Generated documents and assistant access",
    text: "The assistant may explain approved document workflows and available metadata only when the current authorized source projection provides it. It does not retrieve or expose generated file contents, storage paths, or artifact URLs through help retrieval. Open the Documents workflow for authorized document access.",
    sourceLabel: "AI Chatbot system-wide assistant — source boundary",
    sourcePath: "specs/15-ai-chatbot/amendment-system-wide-assistant/design.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["general"],
    version: VERSION,
  },
];
