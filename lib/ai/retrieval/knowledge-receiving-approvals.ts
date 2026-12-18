import type { KnowledgeDocument } from "./knowledge";

const VERSION = "wims-knowledge-2026-12-18";

/** Approved, permission-labeled workflow explanations. Live state comes from RLS-bound adapters. */
export const RECEIVING_APPROVAL_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "receiving-wrr-expected-versus-actual",
    title: "Incoming shipment and WRR quantities",
    text: "A WRR records expected shipment lines. On arrival, staff record actual item and lot quantities separately and reconcile shortages, overages, damage, inspection, rejection, and accepted-to-storage amounts. Expected quantity is not proof of physical receipt, stock availability, or pallet commitment. Staged pallet manifests are not inventory; only the confirmed receiving commit creates authoritative pallet, lot-balance, and inventory-transaction records. CIPL imports fill a local draft for operator review and do not silently create stock.",
    sourceLabel: "Incoming Receiving requirements — WRR and quantity reconciliation",
    sourcePath: "specs/07-incoming-receiving/requirements.md",
    audience: "internal",
    requiredCapabilities: ["receiving.view"],
    pageKeys: ["receiving", "inventory"],
    version: VERSION,
  },
  {
    id: "receiving-pallet-commit-boundary",
    title: "Receiving pallet placement and commit",
    text: "Receiving requires item- and lot-specific manifest lines, an eligible destination, and a physical pallet/location scan before the server commits placement. Capacity, authorization, current versions, quantities, and idempotency are rechecked at commit. A label, scan, or staged draft alone does not confirm stock placement. Use the receiving workflow to resolve discrepancies or perform a commit; the assistant is read-only.",
    sourceLabel: "Incoming Receiving design — workflow and command boundary",
    sourcePath: "specs/07-incoming-receiving/design.md#workflow-and-command-boundary",
    audience: "internal",
    requiredCapabilities: ["receiving.view"],
    pageKeys: ["receiving", "inventory"],
    version: VERSION,
  },
  {
    id: "fifo-override-approval-workflow",
    title: "FIFO/FEFO override approvals",
    text: "The approved v1 approval type is a FIFO/FEFO override. A request is a durable record and does not itself perform the inventory allocation. Only a separate authorized reviewer can record a decision, and a requester cannot approve their own request. Requests expire after 24 hours. Expired requests may be soft-archived by an authorized reviewer; archiving preserves the request, decision, audit history, and attribution. The assistant can explain or summarize authorized status but cannot request, approve, reject, archive, or commit the underlying allocation.",
    sourceLabel: "Approval Queue requirements — FIFO/FEFO approval and expiry",
    sourcePath: "specs/09-approval-queue/requirements.md#3-approval-type-scope--v1",
    audience: "internal",
    requiredCapabilities: ["fifo_override.request"],
    pageKeys: ["approvals", "inventory"],
    version: VERSION,
  },
];
