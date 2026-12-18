import type { KnowledgeDocument } from "./knowledge";

const VERSION = "wims-knowledge-2026-12-18" as const;

/** Approved operational help; it does not expose live notifications or logs. */
export const SYSTEM_WORKFLOW_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "assistant-online-only",
    title: "Assistant availability and offline behavior",
    text: "The WIMS assistant is a Tier 2 online-only operation. A new question is not queued while offline, and cached conversation text is not current warehouse evidence. After connectivity returns, submit a new question so WIMS can reauthenticate, recheck permissions, and retrieve fresh sources. Offline queue behavior for a warehouse workflow is controlled by that workflow's approved spec and does not authorize assistant actions.",
    sourceLabel: "Offline Mode requirements — Tier 2 operations",
    sourcePath: "specs/03-offline-mode-and-client-storage/requirements.md#3-tier-classification",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["general"],
    version: VERSION,
  },
  {
    id: "notification-source-of-truth",
    title: "Notification status versus workflow status",
    text: "Notifications are scoped attention signals, not authoritative workflow state. Read or acknowledged does not mean that work was approved, received, dispatched, or completed. Open the linked workflow to refetch and reauthorize the current source record. Notification text, links, counts, and metadata must not reveal records the signed-in user cannot currently open. The assistant does not send, acknowledge, or change notification preferences.",
    sourceLabel: "Notifications & Alerts requirements — record and action boundaries",
    sourcePath: "specs/14-notifications-and-alerts/requirements.md#2-aligned-principles-and-boundaries",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["general"],
    version: VERSION,
  },
];
