import type { AssistantTool } from "@/lib/ai/auth/assistant-context";

export type FeatureAssistantIntent =
  | { tool: "get_my_access" }
  | { tool: "get_wrr_status"; wrrNumber?: string }
  | { tool: "get_pick_list_status"; pickListNumber?: string }
  | { tool: "get_approval_status" }
  | { tool: "get_transfer_status"; reference?: string }
  | { tool: "get_inspection_status" }
  | { tool: "get_document_status" }
  | { tool: "get_location_status"; label?: string }
  | { tool: "get_vmi_billing_facts" }
  | { tool: "get_trading_price_facts" }
  | { tool: "get_migration_status" }
  | { tool: "get_system_health" };

/** Deterministic, bounded intent routing. It never derives grants from text. */
export function classifyFeatureAssistantIntents(
  question: string,
  allowedTools: readonly AssistantTool[],
): FeatureAssistantIntent[] {
  const intents: FeatureAssistantIntent[] = [];
  const can = (tool: AssistantTool) => allowedTools.includes(tool);
  if (/\b(my roles?|my permissions?|my access|what can i access|why can't i access|why can’t i access|which modules can i access)\b/i.test(question) && can("get_my_access")) {
    intents.push({ tool: "get_my_access" });
  }
  const wrrNumber = question.match(/\b((?:[a-z0-9]+-)?wrr-[a-z0-9-]{3,})\b/i)?.[1];
  if ((wrrNumber || /\b(wrr|incoming shipment|shipment status|receiving status|received quantity)\b/i.test(question)) && can("get_wrr_status")) {
    intents.push({ tool: "get_wrr_status", wrrNumber });
  }
  const pickListNumber = question.match(/\b(PL-[A-Z0-9-]{2,})\b/i)?.[1];
  if ((pickListNumber || /\b(pick[\s-]?lists?|picklist|allocation status|commitment status)\b/i.test(question)) && can("get_pick_list_status")) {
    intents.push({ tool: "get_pick_list_status", pickListNumber });
  }
  if (/\b(approval|fifo|fefo|override request)\b/i.test(question) && can("get_approval_status")) {
    intents.push({ tool: "get_approval_status" });
  }
  if (/\b(transfer|location movement)\b/i.test(question) && can("get_transfer_status")) {
    const reference = question.match(/\b(?:transfer\s+)?(?:reference|ref)\s*[:#-]?\s*([a-z0-9][a-z0-9._/-]{1,119})\b/i)?.[1];
    intents.push({ tool: "get_transfer_status", reference });
  }
  if (/\b(inspection|quarantine|inspection case)\b/i.test(question) && can("get_inspection_status")) {
    intents.push({ tool: "get_inspection_status" });
  }
  if (/\b(generated document|document status|document failed|failed document|pdf status)\b/i.test(question) && can("get_document_status")) {
    intents.push({ tool: "get_document_status" });
  }
  const locationLabel = question.match(/\b(?:location|slot)\s*[:#]\s*([a-z0-9][a-z0-9._/-]{1,99})\b/i)?.[1];
  if ((locationLabel || /\b(location status|location capacity|location type|active locations|inactive locations)\b/i.test(question)) && can("get_location_status")) {
    intents.push({ tool: "get_location_status", label: locationLabel });
  }
  if (/\b(vmi billing|billing period|billing statement|soa balance|statement of account)\b/i.test(question) && can("get_vmi_billing_facts")) {
    intents.push({ tool: "get_vmi_billing_facts" });
  }
  if (/\b(trading price|sell price|rate card|buy cost|margin|trading pricing)\b/i.test(question) && can("get_trading_price_facts")) {
    intents.push({ tool: "get_trading_price_facts" });
  }
  if (/\b(ubot|migration batch|migration status|opening balance import)\b/i.test(question) && can("get_migration_status")) {
    intents.push({ tool: "get_migration_status" });
  }
  if (/\b(system health|service health|system troubleshooting|service outage|is wims (?:working|down|available)|app (?:down|unavailable)|database (?:down|unavailable))\b/i.test(question) && can("get_system_health")) {
    intents.push({ tool: "get_system_health" });
  }
  return intents;
}
