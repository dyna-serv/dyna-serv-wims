export const ASSISTANT_PAGE_CONTEXTS = [
  "dashboard", "reports", "receiving", "inventory", "outgoing", "pick_lists",
  "transfers", "inspection", "approvals", "enrollment", "billing_pricing",
  "documents", "portal", "settings", "profile", "imports", "migration", "other",
] as const;

export type AssistantPageContext = (typeof ASSISTANT_PAGE_CONTEXTS)[number];

export function isAssistantPageContext(value: unknown): value is AssistantPageContext {
  return typeof value === "string" && ASSISTANT_PAGE_CONTEXTS.includes(value as AssistantPageContext);
}

export function assistantPageContextFromPath(pathname: string): AssistantPageContext {
  if (pathname === "/") return "dashboard";
  if (pathname.startsWith("/migration")) return "migration";
  if (pathname.startsWith("/master-data/items/import")) return "imports";
  if (pathname.startsWith("/reports")) return "reports";
  if (pathname.startsWith("/receiving")) return "receiving";
  if (pathname.startsWith("/inventory")) return "inventory";
  if (pathname.startsWith("/outgoing")) return "outgoing";
  if (pathname.startsWith("/pick-lists")) return "pick_lists";
  if (pathname.startsWith("/transfers")) return "transfers";
  if (pathname.startsWith("/inspection")) return "inspection";
  if (pathname.startsWith("/approvals")) return "approvals";
  if (pathname.startsWith("/enrollment") || pathname.startsWith("/master-data")) return "enrollment";
  if (pathname.startsWith("/billing-pricing")) return "billing_pricing";
  if (pathname.startsWith("/documents")) return "documents";
  if (pathname.startsWith("/portal")) return "portal";
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname.startsWith("/profile")) return "profile";
  return "other";
}
