import type { KnowledgeDocument } from "./knowledge";

const VERSION = "wims-knowledge-2026-12-18" as const;

/** Approved workflow explanations; live facts still come from source adapters. */
export const INVENTORY_WORKFLOW_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "inventory-canonical-quantities",
    title: "Inventory quantity definitions",
    text: "WIMS distinguishes qty_remaining (physical on-hand), qty_committed (reserved for active pick lists), and qty_available (the canonical lot_inventory_totals projection). The assistant must use the named quantity provided by the source and must not calculate a substitute. A pick-list allocation is not proof that goods were dispatched or delivered.",
    sourceLabel: "Core Data Model — inventory quantity contract",
    sourcePath: "specs/01-core-data-model/requirements.md",
    audience: "internal",
    requiredCapabilities: ["inventory.read"],
    pageKeys: ["inventory", "reports"],
    version: VERSION,
  },
  {
    id: "pick-list-commit-and-dispatch",
    title: "Pick-list commitment and dispatch",
    text: "Pick-list generation creates a Stage 1 commitment that reserves stock. Physical picking and Stage 2 dispatch confirmation are separate steps; confirmed dispatch decrements inventory and releases the reservation. A status or quantity on a pick list describes the recorded allocation and does not by itself prove a physical scan, dispatch, or delivery. The assistant is read-only; use the authorized pick/dispatch workflow for actions.",
    sourceLabel: "Outgoing Withdrawal — two-stage commitment requirements",
    sourcePath: "specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md",
    audience: "internal",
    requiredCapabilities: ["pick_list.read"],
    pageKeys: ["inventory", "general"],
    version: VERSION,
  },
  {
    id: "internal-transfer-workflow",
    title: "Internal inventory transfers",
    text: "A transfer is a controlled movement between two physical locations inside the single warehouse. A request or in-progress status does not prove the physical movement is complete; authorized source and destination scans and the owning workflow commit are required. The assistant can explain or summarize permitted status records, but cannot request, approve, execute, or commit a transfer.",
    sourceLabel: "Transfer and Inspection — internal transfer requirements",
    sourcePath: "specs/11-transfer-and-inspection/requirements.md",
    audience: "internal",
    requiredCapabilities: ["transfer.view"],
    pageKeys: ["inventory", "general"],
    version: VERSION,
  },
  {
    id: "inspection-workflow-boundary",
    title: "Inspection and disposition",
    text: "Inspection is a separate workflow for recording findings and authorized dispositions. A candidate or open case does not mean a lot has been accepted, returned, or released. The assistant may explain approved inspection guidance and summarize only an authorized inspection projection; it cannot record findings, resolve a case, or change a disposition.",
    sourceLabel: "Transfer and Inspection — inspection workflow requirements",
    sourcePath: "specs/11-transfer-and-inspection/requirements.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["inventory", "general"],
    version: VERSION,
  },
  {
    id: "pallet-identity-and-barcode-scans",
    title: "Pallet IDs and warehouse barcode scans",
    text: "A pallet QR represents one unique Pallet ID; it does not identify a carton or substitute for a quantity count. Receiving and dispatch scans must match the expected pallet, item/lot manifest, and location in the owning workflow. A label or scan alone does not commit inventory. Do not infer a pallet, lot, or item identity from a description or repeated lot text.",
    sourceLabel: "Barcode Integration and Pallet Traceability — identity rules",
    sourcePath: "specs/18-barcode-integration/requirements.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["receiving", "inventory"],
    version: VERSION,
  },
];
