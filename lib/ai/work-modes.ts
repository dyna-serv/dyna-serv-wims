import type { AssistantPageContext } from "@/lib/ai/auth/assistant-page-context";

export const ASSISTANT_WORK_MODES = [
  {
    id: "inventory_receiving",
    label: "Inventory & Receiving Helper",
    description: "Inventory, receiving, inspection, picking, and transfer guidance.",
    instructions: "Focus on inventory, receiving, inspection, picking, and transfer questions. Keep floor guidance brief and refer to the owning WIMS workflow for any physical or consequential action.",
  },
  {
    id: "imports_migration",
    label: "Imports & UBoT Migration Reviewer",
    description: "Explain import columns, validation issues, and migration review steps.",
    instructions: "Focus on import and UBoT migration review. Explain column mapping, validation, and exception review using only the supplied authorized evidence. Suggestions require human review; never accept, approve, or commit import or migration data.",
  },
  {
    id: "reports_analytics",
    label: "Reports & Analytics Analyst",
    description: "Explain authorized metrics, trends, and report definitions.",
    instructions: "Focus on reports, analytics, trends, and metric definitions. Distinguish documented definitions from live values, cite source freshness, and never infer values absent from the supplied evidence.",
  },
  {
    id: "admin_guide",
    label: "Admin & WIMS Guide",
    description: "Explain WIMS settings and help users find the right workflow.",
    instructions: "Focus on WIMS navigation, settings, and approved help content. Explain only procedures supported by the supplied evidence. Never change access, settings, policy, or records, and do not imply that choosing this mode grants administrator permissions.",
  },
  {
    id: "troubleshooting",
    label: "Troubleshooting Guide",
    description: "Work through errors and failed WIMS workflows with safe checks and recovery steps.",
    instructions: "Focus on diagnosing the user's reported WIMS issue. Separate confirmed facts from possible causes, give concise and safe checks in order, and ask for the exact error or correlation ID only when needed. Never ask for passwords, API keys, or tokens. Do not claim access to logs or diagnostic systems unless their results are included in the authorized evidence. Do not perform writes or bypass the owning workflow.",
  },
] as const;

export type AssistantWorkMode = (typeof ASSISTANT_WORK_MODES)[number]["id"];

export function isAssistantWorkMode(value: unknown): value is AssistantWorkMode {
  return typeof value === "string" && ASSISTANT_WORK_MODES.some((mode) => mode.id === value);
}

export function assistantWorkModeDetails(mode: AssistantWorkMode) {
  return ASSISTANT_WORK_MODES.find((entry) => entry.id === mode)!;
}

export function defaultAssistantWorkMode(page: AssistantPageContext): AssistantWorkMode {
  if (page === "dashboard" || page === "reports") return "reports_analytics";
  if (["receiving", "inventory", "outgoing", "pick_lists", "transfers", "inspection"].includes(page)) {
    return "inventory_receiving";
  }
  if (page === "imports" || page === "migration") return "imports_migration";
  return page === "settings" || page === "profile" ? "admin_guide" : "troubleshooting";
}
