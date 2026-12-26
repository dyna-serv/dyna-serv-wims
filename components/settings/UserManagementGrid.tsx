"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";
import { useMemo, useState, useEffect, useCallback } from "react";
import {
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  UserPlus,
  Sliders,
  Search,
  ChevronRight,
  Mail,
  UserX,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
} from "@/components/ui/icons";
import { roleLabel } from "@/lib/user-settings/roles";
import { InviteUserModal } from "./InviteUserModal";
import { SuspendUserDialog } from "./SuspendUserDialog";
import { CancelInviteDialog } from "./CancelInviteDialog";
import { UserAuditDrawer } from "./UserAuditDrawer";
import { RoleManagementModal } from "./RoleManagementModal";
import { UserAccessModal } from "./UserAccessModal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SettingsPageHeader } from "./SettingsLayoutPrimitives";
import settingsScope from "./UserSettingsScope.module.css";
import { DataTable } from "@/components/tables/DataTable";
import { SectionHeading } from "@/components/ui/PageHeadings";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type {
  ActivePartyOption,
  TeamMember,
  DynamicRole,
} from "@/app/(authenticated)/settings/team/actions";
import {
  listRoles,
  listTeamMembers,
  resendInvite as defaultResendInvite,
  cancelInvite as defaultCancelInvite,
} from "@/app/(authenticated)/settings/team/actions";
import type { InviteUserInput } from "@/lib/user-settings/schemas";

export function UserManagementGrid({
  initialMembers,
  parties,
  inviteUser,
  suspendUser,
  reactivateUser,
  resendInvite = defaultResendInvite,
  cancelInvite = defaultCancelInvite,
  canManageAccess = false,
}: {
  canManageAccess?: boolean;
  initialMembers: TeamMember[];
  parties: ActivePartyOption[];
  inviteUser: (input: InviteUserInput) => Promise<{ ok: boolean; error?: string }>;
  suspendUser: (input: { userId: string; reason: string }) => Promise<{ ok: boolean; error?: string }>;
  reactivateUser: (userId: string) => Promise<{ ok: boolean; error?: string }>;
  resendInvite?: (userId: string) => Promise<{ ok: boolean; error?: string }>;
  cancelInvite?: (userId: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [roles, setRoles] = useState<DynamicRole[]>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<TeamMember | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TeamMember | null>(null);
  const [auditTarget, setAuditTarget] = useState<TeamMember | null>(null);
  const [rolesModalOpen, setRolesModalOpen] = useState(false);
  const [accessTarget, setAccessTarget] = useState<TeamMember | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    listRoles().then((res) => {
      if (res.ok) setRoles(res.data);
      else setFeedback({ type: "error", message: res.error });
    });
  }, []);

  function refreshData() {
    listTeamMembers().then((res) => {
      if (res.ok) setMembers(res.data);
    });
    listRoles().then((res) => {
      if (res.ok) setRoles(res.data);
      else setFeedback({ type: "error", message: res.error });
    });
  }

  const handleReactivate = useCallback(async (member: TeamMember) => {
    setFeedback(null);
    try {
      const res = await reactivateUser(member.id);
      if (res.ok) {
        setMembers((curr) =>
          curr.map((m) => (m.id === member.id ? { ...m, status: "active" } : m)),
        );
        setFeedback({ type: "success", message: `${member.displayName}'s account is active again.` });
      } else {
        setFeedback({ type: "error", message: res.error ?? "The user could not be reactivated. Refresh and try again." });
      }
    } catch {
      setFeedback({ type: "error", message: "The reactivation request failed. Check the connection and try again." });
    }
  }, [reactivateUser]);

  const handleResendInvite = useCallback(async (member: TeamMember) => {
    setResendingId(member.id);
    setFeedback(null);
    try {
      const res = await resendInvite(member.id);
      if (res.ok) {
        setFeedback({
          type: "success",
          message: `Invitation link sent to ${member.email || member.displayName}. Ask them to check their inbox.`,
        });
      } else {
        setFeedback({
          type: "error",
          message: res.error ?? "Failed to resend invitation link.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        message: "An unexpected error occurred while resending the invite.",
      });
    } finally {
      setResendingId(null);
    }
  }, [resendInvite]);

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (statusFilter !== "all" && m.status !== statusFilter) return false;
      if (!globalFilter) return true;
      const search = globalFilter.toLowerCase();
      return (
        m.displayName.toLowerCase().includes(search) ||
        (m.email?.toLowerCase().includes(search) ?? false) ||
        m.employeeId.toLowerCase().includes(search) ||
        m.roleKeys.some((r) => r.toLowerCase().includes(search))
      );
    });
  }, [members, statusFilter, globalFilter]);

  const columns = useMemo<ColumnDef<TeamMember>[]>(
    () => [
      {
        accessorKey: "displayName",
        size: 220,
        header: "User & Identity",
        cell: ({ row }) => {
          const m = row.original;
          return (
            <button
              type="button"
              onClick={() => setAuditTarget(m)}
              className="flex min-h-11 items-center gap-3 text-left group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-background font-heading font-bold text-body-sm text-brand-navy border border-border group-hover:bg-brand-navy group-hover:text-white transition-colors">
                {m.displayName.substring(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-heading text-body-sm font-bold text-heading group-hover:text-brand-navy transition-colors">
                  <span>{m.displayName}</span>
                  <ChevronRight className="h-3 w-3 text-text-secondary opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <span className="font-mono text-body-sm font-semibold text-text-secondary">
                  {m.employeeId}
                </span>
              </div>
            </button>
          );
        },
      },
      {
        accessorKey: "email",
        size: 220,
        header: "Work Email",
        cell: ({ row }) => (
          <span className="font-body text-body-sm text-text-secondary">
            {row.original.email || <span className="text-text-secondary">—</span>}
          </span>
        ),
      },
      {
        id: "roles",
        size: 235,
        header: "Assigned Dynamic Roles",
        cell: ({ row }) => {
          const userRoles = row.original.roleKeys;
          return (
            <div className="flex flex-wrap gap-1.5">
              {userRoles.map((r) => (
                <span
                  key={r}
                  className="rounded-lg bg-background px-2 py-0.5 font-label text-body-sm font-bold text-text-primary uppercase tracking-wide border border-border/60"
                >
                  {roleLabel(r)}
                </span>
              ))}
            </div>
          );
        },
      },
      {
        id: "session",
        size: 245,
        header: "Active Device / Session",
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  m.sessionStatus === "connected" ? "bg-success" : "bg-border"
                }`}
              />
              <div>
                <span className="font-mono text-body-sm font-bold text-text-primary block">
                  {m.sessionUuid}
                </span>
                <span className="font-body text-body-sm text-text-secondary block">
                  {m.activeDevice}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        size: 140,
        header: "Account Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} size="sm" />,
      },
      {
        id: "actions",
        size: 190,
        header: "Actions",
        cell: ({ row }) => {
          const member = row.original;
          return (
            <div className="flex items-center justify-end gap-2">
              {canManageAccess ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setAccessTarget(member)}
                >
                  Manage access
                </Button>
              ) : null}
              <details className="relative">
                <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-border px-3 font-label text-body-sm font-semibold text-text-primary hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  More
                </summary>
                <div className="mt-1 flex min-w-40 flex-col rounded-xl border border-border bg-surface p-1.5 shadow-elevation-1">
                  <Button type="button" variant="ghost" size="sm" className="justify-start" onClick={() => setAuditTarget(member)}>
                    Audit log
                  </Button>
                  {canManageAccess && member.status === "invited" ? (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`resend-invite-${member.id}`}
                        disabled={resendingId === member.id}
                        onClick={() => handleResendInvite(member)}
                        className="justify-start"
                      >
                        {resendingId === member.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Mail className="h-3 w-3" aria-hidden="true" />
                        )}
                        {resendingId === member.id ? "Sending…" : "Resend invite"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`cancel-invite-${member.id}`}
                        onClick={() => setCancelTarget(member)}
                        className="justify-start text-error hover:bg-error/10"
                      >
                        <UserX className="h-3 w-3" aria-hidden="true" />
                        Cancel invite
                      </Button>
                    </>
                  ) : null}
                  {canManageAccess && member.status === "active" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`suspend-${member.id}`}
                      onClick={() => setSuspendTarget(member)}
                      className="justify-start text-error hover:bg-error/10"
                    >
                      Suspend
                    </Button>
                  ) : null}
                  {canManageAccess && member.status === "inactive" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`reactivate-${member.id}`}
                      onClick={() => handleReactivate(member)}
                      className="justify-start text-primary hover:bg-primary/10"
                    >
                      Reactivate
                    </Button>
                  ) : null}
                </div>
              </details>
            </div>
          );
        },
      },
    ],
    [resendingId, canManageAccess, handleReactivate, handleResendInvite],
  );

  return (
    <div data-user-settings-surface="office" className={`${settingsScope.scope} min-w-0 max-w-full space-y-4`}>
      {/* Page header, matching General and Security so all three tabs share
          one heading hierarchy (audit finding X2). */}
      <SettingsPageHeader
        title="Team & roles"
        description="Every account that can sign in, the roles assigned to each, and the exact permissions those roles grant."
      />

      {/* Action Notification Banner */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl p-3.5 text-body-sm font-medium border shadow-elevation-1 transition-all ${
            feedback.type === "success"
              ? "bg-success/10 text-text-primary border-success/30"
              : "bg-error/10 text-text-primary border-error/30"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-error shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Dismiss notification"
            onClick={() => setFeedback(null)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Top Header Card */}
      <section className="min-w-0 max-w-full rounded-2xl border border-border bg-surface p-4 shadow-elevation-1 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <SectionHeading as="h2">Account directory</SectionHeading>
              <span className="rounded-full bg-background px-2 py-0.5 font-mono text-body-sm font-bold text-text-primary">
                {members.length} operators
              </span>
            </div>
            <p className="mt-0.5 font-body text-body-sm text-text-secondary">
              Searchable employee accounts directory, configurable role assignment, and effective permissions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRolesModalOpen(true)}
            >
              <Sliders className="h-4 w-4 text-text-secondary" />
              {canManageAccess ? "Manage Roles" : "Role Capability Reference"}
            </Button>
            {canManageAccess && <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid="open-invite-user"
              onClick={() => setInviteOpen(true)}
            >
              <UserPlus className="h-4 w-4" />
              Invite Operator
            </Button>}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-[240px] flex-1 max-w-md">
            <AutosuggestSearchInput
              data-testid="team-search-input"
              aria-label="Search team members by name, employee ID, email, or role"
              placeholder="Search by Name, Employee ID, Email, or Role..."
              value={globalFilter}
              onSearch={setGlobalFilter}
              suggestions={members.slice(0, 20).map((member) => ({
                id: member.id,
                label: member.displayName,
                description: [member.email, member.employeeId, ...member.roleKeys.map(roleLabel)].filter(Boolean).join(" · "),
              }))}
              inputClassName="h-10 min-h-10 w-full rounded-lg border border-border bg-surface pl-10 pr-10 font-body text-body-sm text-heading shadow-elevation-1 outline-hidden transition-colors hover:border-action-hover-border hover:bg-background focus:border-brand-navy"
            />
          </div>

          <SearchableSelect
            data-testid="team-status-filter"
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-lg border border-border bg-surface px-3 font-body text-body-sm text-heading shadow-elevation-1 outline-hidden transition-colors hover:border-action-hover-border hover:bg-background focus:border-brand-navy"
          >
            {/* Labels, not raw enum values (audit finding T2). */}
            <option value="all">All account statuses</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="inactive">Suspended / inactive</option>
          </SearchableSelect>
        </div>

        <DataTable
          columns={columns}
          data={filteredMembers}
          showHeader={false}
          enableGlobalSearch={false}
          initialPageSize={8}
          stickyColumnIds={["displayName"]}
          emptyMessage="No team members match your search."
          renderMobileCard={({ row }) => {
            const member = row.original;
            const actionsCell = row.getVisibleCells().find((cell) => cell.column.id === "actions");
            return (
              <article className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-elevation-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setAuditTarget(member)}
                      className="min-h-11 text-left font-heading text-body-md font-bold text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {member.displayName}
                    </button>
                    <p className="font-mono text-body-sm text-text-secondary">{member.employeeId}</p>
                    <p className="break-words font-body text-body-sm text-text-secondary">{member.email || "Not available"}</p>
                  </div>
                  <StatusBadge status={member.status} size="sm" />
                </div>
                <div role="group" className="flex flex-wrap gap-1.5" aria-label="Assigned roles">
                  {member.roleKeys.map((role) => (
                    <span key={role} className="rounded-lg border border-border bg-background px-2 py-1 font-label text-label-xs font-bold text-text-primary">
                      {roleLabel(role)}
                    </span>
                  ))}
                </div>
                <div className="border-t border-border pt-3">
                  {actionsCell && flexRender(actionsCell.column.columnDef.cell, actionsCell.getContext())}
                </div>
              </article>
            );
          }}
        />
      </section>

      {/* Invite Modal */}
      {inviteOpen && (
        <InviteUserModal
          parties={parties}
          onClose={() => setInviteOpen(false)}
          onInvite={async (input) => {
            const res = await inviteUser(input);
            if (res.ok) {
              setInviteOpen(false);
              refreshData();
            }
            return res;
          }}
        />
      )}

      {/* Cancel Invite Dialog */}
      {cancelTarget && (
        <CancelInviteDialog
          displayName={cancelTarget.displayName}
          email={cancelTarget.email}
          onCancel={() => setCancelTarget(null)}
          onConfirm={async () => {
            const targetId = cancelTarget.id;
            const res = await cancelInvite(targetId);
            if (res.ok) {
              setMembers((curr) => curr.map((m) => m.id === targetId ? { ...m, status: "inactive", roleKeys: [], partyNames: [] } : m));
              setCancelTarget(null);
              setFeedback({
                type: "success",
                message: `Invitation for ${cancelTarget.displayName} cancelled. Their account remains inactive.`,
              });
              refreshData();
            }
            return res;
          }}
        />
      )}

      {/* Suspend Confirmation Dialog */}
      {suspendTarget && (
        <SuspendUserDialog
          displayName={suspendTarget.displayName}
          onCancel={() => setSuspendTarget(null)}
          onConfirm={async (reason) => {
            const targetId = suspendTarget.id;
            const res = await suspendUser({ userId: targetId, reason });
            if (res.ok) {
              setMembers((curr) =>
                curr.map((m) => (m.id === targetId ? { ...m, status: "inactive" } : m)),
              );
              setSuspendTarget(null);
              refreshData();
            }
            return res;
          }}
        />
      )}

      {/* Per-User Audit Drawer */}
      <UserAuditDrawer
        user={auditTarget}
        onClose={() => setAuditTarget(null)}
      />

      {/* Dynamic Roles & Permission Matrix Modal */}
      <RoleManagementModal
        isOpen={rolesModalOpen}
        onClose={() => setRolesModalOpen(false)}
        roles={roles}
        canManageAccess={canManageAccess}
        onSaved={refreshData}
      />
      {canManageAccess && <UserAccessModal isOpen={Boolean(accessTarget)} member={accessTarget} roles={roles} onClose={() => setAccessTarget(null)} onSaved={refreshData} />}
    </div>
  );
}
