"use client";

import { useEffect, useState } from "react";
import {
  X,
  User,
  Shield,
  Smartphone,
  History,
  LogOut,
  Download,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Clock,
  Wifi,
} from "@/components/ui/icons";
import type { TeamMember, UserAuditItem } from "@/app/(authenticated)/settings/team/actions";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { getUserAuditTrail, revokeUserSession } from "@/app/(authenticated)/settings/team/actions";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

interface UserAuditDrawerProps {
  user: TeamMember | null;
  onClose: () => void;
}

export function UserAuditDrawer({ user, onClose }: UserAuditDrawerProps) {
  const { formatTime } = useFormatSettings();
  const [auditItems, setAuditItems] = useState<UserAuditItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [sessionFeedback, setSessionFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    setAuditError(null);
    setSessionFeedback(null);
    getUserAuditTrail(user.id).then((res) => {
      setLoading(false);
      if (res.ok) {
        setAuditItems(res.data);
      } else {
        setAuditItems([]);
        setAuditError(res.error);
      }
    });
  }, [user]);

  if (!user) return null;

  async function handleRevoke() {
    if (!user) return;
    if (confirm(`Revoke all active BYOD device sessions for ${user.displayName}?`)) {
      setRevoking(true);
      const result = await revokeUserSession(user.id);
      setRevoking(false);
      setSessionFeedback(result.ok
        ? { type: "success", message: `Active device sessions for ${user.displayName} were revoked.` }
        : { type: "error", message: result.error ?? "Device sessions could not be revoked. Refresh and try again." });
    }
  }

  function handleExportCsv() {
    if (!user || auditItems.length === 0) return;
    const headers = ["Timestamp", "Action", "Entity Type", "Entity ID", "Device Context", "Details"];
    const rows = auditItems.map((item) => [
      `"${item.timestamp}"`,
      `"${item.action}"`,
      `"${item.entityType}"`,
      `"${item.entityId || ""}"`,
      `"${item.deviceContext}"`,
      `"${item.details.replace(/"/g, '""')}"`,
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `user_audit_${user.employeeId}_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/40 animate-in fade-in duration-150">
      <div className="absolute inset-y-0 right-0 flex max-w-full pl-10">
        <div className="w-screen max-w-xl bg-surface shadow-2xl border-l border-border flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border bg-background px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-navy text-white font-bold font-heading text-body-sm">
                {user.displayName.substring(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-heading text-body-md font-bold text-text-primary">{user.displayName}</h3>
                  <span className="rounded-md bg-background px-1.5 py-0.5 font-mono text-body-sm font-bold text-text-primary">
                    {user.employeeId}
                  </span>
                </div>
                <p className="font-body text-body-sm text-text-secondary">{user.email || "No email registered"}</p>
              </div>
            </div>
            <Tooltip content="Close user audit">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Close user audit"
              onClick={onClose}
            >
              <X className="h-5 w-5" />
            </Button>
            </Tooltip>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Active BYOD Session Card */}
            <div className="rounded-xl border border-border bg-background p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-heading text-body-sm font-bold uppercase tracking-wider text-text-primary flex items-center gap-1.5">
                  <Smartphone className="h-4 w-4 text-primary" />
                  Active BYOD Device Session
                </span>
                <span className="rounded-full bg-success/5 px-2 py-0.5 font-mono text-body-sm font-bold text-status-success-strong border border-success/25 flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-success/50" />
                  {user.sessionStatus.toUpperCase()}
                </span>
              </div>

              <div className="grid gap-2 text-body-sm">
                <div className="flex justify-between font-mono">
                  <span className="text-text-secondary">Session UUID:</span>
                  <span className="font-bold text-brand-navy">{user.sessionUuid}</span>
                </div>
                <div className="flex justify-between font-body">
                  <span className="text-text-secondary">Client Type:</span>
                  <span className="font-semibold text-text-primary">Authenticated Web Client</span>
                </div>
                <div className="flex justify-between font-body">
                  <span className="text-text-secondary">Last Sign-In:</span>
                  <span className="font-semibold text-text-primary">
                    {user.lastSignInAt ? new Date(user.lastSignInAt).toLocaleString() : "—"}
                  </span>
                </div>
              </div>

              {sessionFeedback && (
                <div
                  role={sessionFeedback.type === "success" ? "status" : "alert"}
                  className={`flex items-center gap-2 rounded-lg border p-2.5 text-body-sm ${sessionFeedback.type === "success" ? "border-success/25 bg-success/5 text-status-success-strong" : "border-warning/30 bg-background text-status-warning-strong"}`}
                >
                  {sessionFeedback.type === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />}
                  <span>{sessionFeedback.message}</span>
                </div>
              )}

              <div className="pt-1 flex justify-end">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleRevoke}
                  disabled={revoking}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {revoking ? "Revoking..." : "Revoke Device Session"}
                </Button>
              </div>
            </div>

            {/* Unfiltered Chronological Activity & Audit Trail */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h4 className="font-heading text-eyebrow uppercase text-text-primary flex items-center gap-1.5">
                  <History className="h-4 w-4 text-text-primary" />
                  Activity &amp; Audit Trail
                </h4>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportCsv}
                >
                  <Download className="h-3.5 w-3.5 text-text-secondary" />
                  Export Log (CSV)
                </Button>
              </div>

              {loading ? (
                <div className="py-8 text-center text-body-sm text-text-secondary">Loading user audit history...</div>
              ) : auditError ? (
                <div className="rounded-xl border border-error/25 bg-error/5 p-6 text-center text-body-sm text-error">
                  {auditError}
                </div>
              ) : auditItems.length === 0 ? (
                <div className="rounded-xl border border-border p-6 text-center text-body-sm text-text-secondary">
                  No floor activities recorded for this user yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {auditItems.map((item) => (
                    <div key={item.id} className="rounded-xl border border-border/80 bg-surface p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-body-sm">
                        <span className="font-heading font-bold text-text-primary">{item.action}</span>
                        <span className="font-mono text-body-sm text-text-secondary">
                          {formatTime(item.timestamp)}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-text-secondary">{item.details}</p>
                      <div className="flex items-center gap-2 pt-1 font-mono text-body-sm text-text-secondary">
                        <Wifi className="h-3 w-3 text-text-secondary" />
                        <span>{item.deviceContext}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="border-t border-border bg-background px-6 py-3 flex justify-end">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onClose}
            >
              Close Drawer
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
