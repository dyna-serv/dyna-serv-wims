import { randomUUID } from "node:crypto";
import { db } from "@/lib/db/client";
import { auditLog } from "@/lib/db/schema";

export const AUDIT_ACTIONS = {
  user_invited: { module: "rbac_admin", severity: "info" },
  invite_resent: { module: "rbac_admin", severity: "info" },
  admin_password_reset_initiated: { module: "security_byod", severity: "warning" },
  invite_cancelled: { module: "rbac_admin", severity: "info" },
  user_onboarded_and_activated: { module: "rbac_admin", severity: "info" },
  profile_updated: { module: "rbac_admin", severity: "info" },
  dynamic_role_saved: { module: "rbac_admin", severity: "critical" },
  dynamic_role_deactivated: { module: "rbac_admin", severity: "critical" },
  user_roles_replaced: { module: "rbac_admin", severity: "critical" },
  user_reactivated: { module: "rbac_admin", severity: "info" },
  user_suspended: { module: "rbac_admin", severity: "critical" },
  auth_password_changed: { module: "security_byod", severity: "info" },
  session_revoked: { module: "security_byod", severity: "warning" },
  emergency_killswitch_executed: { module: "security_byod", severity: "critical" },
  general_settings_updated: { module: "system_config", severity: "info" },
  security_policy_updated: { module: "system_config", severity: "warning" },
  trading_price_override: { module: "financial_billing", severity: "warning" },
  receiving_discrepancy_resolved: { module: "floor_stock", severity: "info" },
  inbound_pallet_disposition_applied: { module: "floor_stock", severity: "warning" },
  pick_list_shortage_reported: { module: "floor_stock", severity: "warning" },
  wrr_imported_from_cipl: { module: "floor_stock", severity: "info" },
  expiry_policy_changed: { module: "floor_stock", severity: "warning" },
  expiry_recovery: { module: "floor_stock", severity: "critical" },
  scan_mode_changed: { module: "floor_stock", severity: "warning" },
  proof_requirement_changed: { module: "floor_stock", severity: "warning" },
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;
export type AuditModule = (typeof AUDIT_ACTIONS)[AuditAction]["module"] | "unclassified";
export type AuditSeverity = (typeof AUDIT_ACTIONS)[AuditAction]["severity"];

export interface AuditRecordInput {
  actorUserId: string;
  actorRole: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  beforeData?: unknown;
  afterData?: unknown;
  diffData?: unknown;
  correlationId?: string;
}

export function buildAuditRecord(input: AuditRecordInput) {
  const classification = AUDIT_ACTIONS[input.action];
  return {
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    auditModule: classification.module,
    auditSeverity: classification.severity,
    beforeData: input.beforeData,
    afterData: input.afterData,
    diffData: input.diffData,
    correlationId: input.correlationId ?? randomUUID(),
  };
}

export async function recordAudit(input: AuditRecordInput) {
  return db.insert(auditLog).values(buildAuditRecord(input));
}
