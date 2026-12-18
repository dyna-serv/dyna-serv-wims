import type { KnowledgeDocument } from "./knowledge";

const VERSION = "wims-knowledge-2026-12-18" as const;

/** Approved, help-only guidance. Current user/profile data stays in its own screens. */
export const MASTER_SETTINGS_KNOWLEDGE: readonly KnowledgeDocument[] = [
  {
    id: "master-data-enrollment",
    title: "Organization and item enrollment",
    text: "Master data enrollment maintains Organizations, items, and locations used by warehouse workflows. Item and Organization records should be resolved through the enrollment workflow; imports and suggestions do not bypass validation or approval. The assistant can explain the approved workflow but cannot create, edit, deactivate, or import master data.",
    sourceLabel: "Party and Item Enrollment — requirements",
    sourcePath: "specs/06-party-and-item-enrollment/requirements.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["master_data"],
    version: VERSION,
  },
  {
    id: "profile-and-settings-boundary",
    title: "Profile and administrative settings",
    text: "The signed-in user manages their own profile and preferences on Profile. Administrative user management and system settings are available only through their existing permission-gated Settings workflows. Invitation acceptance does not activate access; an administrator controls activation. The assistant cannot change profile, preferences, user roles, Organization scopes, account status, or system settings.",
    sourceLabel: "User Profile and Settings — requirements",
    sourcePath: "specs/21-user-profile-and-settings/requirements.md",
    audience: "internal",
    requiredCapabilities: [],
    pageKeys: ["general"],
    version: VERSION,
  },
];
