// `/settings/security` — network gating, authentication policy, BYOD session
// control, and the system audit ledger.
//
// Rebuilt against specs/00-steering/settings-page-audit-2026-12-11.md:
//   A — the dead `shiftQrLoginEnabled` control is gone (no login path ever
//       read it); `passwordExpiryDays` is now enforced via migration 0083 and
//       surfaced on /profile, so the control here means something.
//   C — components/ui primitives, one heading scale, neutral section accents.
//   D — per-session disconnect (S4); the kill switch reports its failures and
//       no longer uses a native confirm() (S5); the audit export writes the
//       rows it promises via a Blob rather than a data: URI (S6, S7).

"use client";

import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";

import { SearchableSelect } from "@/components/ui/SearchableSelect";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Wifi,
  KeyRound,
  Smartphone,
  History,
  Download,
  Eye,
  Flame,
  X,
  Loader2,
} from "@/components/ui/icons";
import type {
  ActiveSessionItem,
  SystemAuditEvent,
} from "@/app/(authenticated)/settings/security/actions";
import {
  getSystemAuditEvents,
  listActiveSessions,
  saveSecuritySettings,
  terminateAllMobileSessions,
  terminateSession,
} from "@/app/(authenticated)/settings/security/actions";
import type { SecuritySettingsData } from "@/lib/user-settings/defaults";
import { DEFAULT_SECURITY_SETTINGS } from "@/lib/user-settings/defaults";
import { securitySettingsSchema } from "@/lib/user-settings/settings-schemas";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { AuditDiffModal } from "./AuditDiffModal";
import { ConfirmDialog } from "./ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";
import { Text } from "@/components/ui/Typography";
import {
  SettingsPageHeader,
  SettingsSection,
  SettingsGroup,
  SettingsFieldGrid,
} from "./SettingsLayoutPrimitives";
import { SettingsSaveBar } from "./SettingsSaveBar";
import { useSettingsForm } from "./useSettingsForm";
import { DataTable } from "@/components/tables/DataTable";
import { Tooltip } from "@/components/ui/Tooltip";
import settingsScope from "./UserSettingsScope.module.css";

const EXPIRY_OPTIONS = [
  { value: 30, label: "Every 30 days" },
  { value: 60, label: "Every 60 days" },
  { value: 90, label: "Every 90 days (recommended)" },
  { value: 180, label: "Every 180 days" },
  { value: 0, label: "Never expire" },
];

const MFA_OPTIONS = [
  { value: "role_gated", label: "Required for administrators & supervisors" },
  { value: "enforced", label: "Required for everyone" },
  { value: "optional", label: "Optional / self-service" },
];

const MOBILE_IDLE_OPTIONS = [
  { value: 10, label: "10 minutes" },
  { value: 15, label: "15 minutes (recommended for floor)" },
  { value: 30, label: "30 minutes" },
  { value: 60, label: "60 minutes" },
];

const DESKTOP_IDLE_OPTIONS = [
  { value: 30, label: "30 minutes" },
  { value: 60, label: "60 minutes (standard office)" },
  { value: 120, label: "120 minutes" },
  { value: 240, label: "240 minutes" },
];

const AUDIT_MODULES = [
  { value: "floor_stock", label: "Floor & Stock" },
  { value: "financial_billing", label: "Financial & Billing" },
  { value: "rbac_admin", label: "RBAC & Admin" },
  { value: "security_byod", label: "Security & BYOD" },
  { value: "system_config", label: "System Configuration" },
  { value: "unclassified", label: "Unclassified" },
] as const;

export function SecuritySettingsView({
  initialSettings,
  initialSessions,
  initialEvents,
  initialEventTotal = 0,
  canManageSecurity = true,
}: {
  initialSettings: SecuritySettingsData;
  initialSessions: ActiveSessionItem[];
  initialEvents: SystemAuditEvent[];
  initialEventTotal?: number;
  canManageSecurity?: boolean;
}) {
  const form = useSettingsForm<SecuritySettingsData>({
    initial: initialSettings,
    defaults: DEFAULT_SECURITY_SETTINGS,
    schema: securitySettingsSchema as never,
    save: saveSecuritySettings,
    settingsArea: "security settings",
    successMessage: "Security policy saved. It applies to the next protected request from every device.",
  });
  const { draft, update, errorFor } = form;
  const hasFieldError = (...prefixes: string[]) =>
    Object.keys(form.fieldErrors).some((path) => prefixes.some((prefix) => path.startsWith(prefix)));
  const { formatDateKey, formatDateTime } = useFormatSettings();

  const [sessions, setSessions] = useState(initialSessions);
  const [events, setEvents] = useState(initialEvents);
  const [eventTotal, setEventTotal] = useState(initialEventTotal);
  const [newIpInput, setNewIpInput] = useState("");
  const [ipError, setIpError] = useState<string | null>(null);
  const [diffModalEvent, setDiffModalEvent] = useState<SystemAuditEvent | null>(null);
  const [sessionNotice, setSessionNotice] = useState<{ variant: "success" | "error"; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmKillSwitch, setConfirmKillSwitch] = useState(false);
  const [confirmSession, setConfirmSession] = useState<ActiveSessionItem | null>(null);

  const [auditSearch, setAuditSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [auditError, setAuditError] = useState<string | null>(null);

  const sessionColumns = useMemo<ColumnDef<ActiveSessionItem, unknown>[]>(() => [
    {
      accessorKey: "userName",
      header: "Operator",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="min-w-32">
          <Text size="sm" weight="semibold" className="block">{row.original.userName}</Text>
          <Text size="sm" variant="secondary" className="block font-mono">{row.original.employeeId}</Text>
        </div>
      ),
    },
    {
      accessorKey: "deviceAlias",
      header: "Device",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="min-w-40">
          <Text size="sm" className="block">{row.original.deviceAlias}</Text>
          <Tooltip content={row.original.browserUserAgent}>
            <Text tabIndex={0} size="sm" variant="secondary" className="block max-w-52 whitespace-normal break-words font-mono focus-visible:outline-hidden">
              {row.original.browserUserAgent}
            </Text>
          </Tooltip>
        </div>
      ),
    },
    {
      accessorKey: "ipAddress",
      header: "Network",
      enableSorting: false,
      cell: ({ row }) => (
        <div>
          <Text size="sm" className="block font-mono">{row.original.ipAddress}</Text>
          <Text size="sm" variant="secondary" className="block">{row.original.connectedZone}</Text>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      enableSorting: false,
      cell: ({ getValue }) => {
        const active = getValue() === "active";
        return (
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-label text-body-sm font-semibold ${active ? "border-success/30 bg-success/10 text-success" : "border-border bg-background text-text-secondary"}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${active ? "bg-success" : "bg-text-secondary"}`} />
            {active ? "Active" : "Idle"}
          </span>
        );
      },
    },
    {
      id: "actions",
      header: "Action",
      enableSorting: false,
      meta: { align: "right" },
      cell: ({ row }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          onClick={() => setConfirmSession(row.original)}
          disabled={busy === row.original.id}
        >
          {busy === row.original.id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : null}
          Disconnect
        </Button>
      ),
    },
  ], [busy]);

  const auditColumns = useMemo<ColumnDef<SystemAuditEvent, unknown>[]>(() => [
    {
      accessorKey: "timestamp",
      header: "When",
      enableSorting: false,
      cell: ({ getValue }) => (
        <Text size="sm" variant="secondary" className="min-w-36 whitespace-normal font-mono">
          {formatDateTime(String(getValue()))}
        </Text>
      ),
    },
    {
      accessorKey: "actor",
      header: "Actor",
      enableSorting: false,
      cell: ({ getValue }) => <Text size="sm" weight="semibold" className="min-w-36 whitespace-normal">{String(getValue())}</Text>,
    },
    {
      id: "actionTarget",
      accessorFn: (event) => `${event.action} ${event.targetEntity}`,
      header: "Action & target",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex min-w-44 flex-wrap items-center gap-1.5">
          <Text as="span" size="sm" weight="semibold">{row.original.action}</Text>
          <span className="break-all rounded border border-border bg-background px-1 font-mono text-body-sm text-text-secondary">
            {row.original.targetEntity}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "module",
      header: "Module",
      enableSorting: false,
      cell: ({ row }) => (
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 font-label text-body-sm font-semibold ${
          row.original.severity === "critical"
            ? "border-error/30 bg-error/10 text-error"
            : row.original.severity === "warning"
              ? "border-warning/30 bg-warning/10 text-warning"
              : "border-border bg-background text-text-secondary"
        }`}>
          {row.original.module}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Detail",
      enableSorting: false,
      meta: { align: "center" },
      cell: ({ row }) => (
        <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setDiffModalEvent(row.original)}>
          <Eye className="h-3 w-3" aria-hidden="true" />
          View
        </Button>
      ),
    },
  ], [formatDateTime]);

  const refreshSessions = useCallback(async () => {
    setBusy("refresh");
    const result = await listActiveSessions();
    setBusy(null);
    if (result.ok) {
      setSessions(result.data);
      setSessionNotice(null);
    } else {
      setSessionNotice({ variant: "error", message: result.error });
    }
  }, []);

  function handleAddIpRange() {
    const candidate = newIpInput.trim();
    if (!candidate) return;
    if (draft.network.allowedIpRanges.includes(candidate)) {
      setIpError("That range is already on the list.");
      return;
    }
    // Validate the single entry before it joins the array, so the error names
    // the value the administrator just typed.
    const check = securitySettingsSchema.shape.network.shape.allowedIpRanges.safeParse([candidate]);
    if (!check.success) {
      setIpError(check.error.issues[0]?.message ?? "Enter a valid IPv4 address or CIDR range.");
      return;
    }
    setIpError(null);
    update("network", { allowedIpRanges: [...draft.network.allowedIpRanges, candidate] });
    setNewIpInput("");
  }

  async function runKillSwitch() {
    setConfirmKillSwitch(false);
    setBusy("killswitch");
    const result = await terminateAllMobileSessions();
    setBusy(null);
    if (result.ok) {
      setSessionNotice({
        variant: "success",
        message: `${result.count} mobile session${result.count === 1 ? "" : "s"} disconnected.`,
      });
      await refreshSessions();
    } else {
      // Previously this branch showed nothing at all (finding S5).
      setSessionNotice({ variant: "error", message: result.error });
    }
  }

  async function runTerminateSession(session: ActiveSessionItem) {
    setConfirmSession(null);
    setBusy(session.id);
    const result = await terminateSession(session.id);
    setBusy(null);
    if (result.ok) {
      setSessions((current) => current.filter((item) => item.id !== session.id));
      setSessionNotice({ variant: "success", message: `${session.userName}'s session was disconnected.` });
    } else {
      setSessionNotice({ variant: "error", message: result.error });
    }
  }

  const loadAuditEvents = useCallback(async (limit = 100) => {
    setBusy("audit");
    const result = await getSystemAuditEvents({
      limit,
      search: auditSearch,
      module: moduleFilter as "all" | (typeof AUDIT_MODULES)[number]["value"],
      severity: severityFilter as "all" | "info" | "warning" | "critical",
    });
    setBusy(null);
    if (result.ok) {
      setEvents(result.data);
      setEventTotal(result.total);
      setAuditError(null);
    } else {
      setAuditError(result.error);
    }
  }, [auditSearch, moduleFilter, severityFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAuditEvents(), 250);
    return () => window.clearTimeout(timer);
  }, [loadAuditEvents]);

  async function loadAllEvents() {
    await loadAuditEvents(5000);
  }

  function exportAuditCsv() {
    if (events.length === 0) return;
    const headers = ["Timestamp", "Actor", "Action", "Target", "Module", "Severity", "Device context", "Details"];
    const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = events.map((event) =>
      [
        event.timestamp,
        event.actor,
        event.action,
        event.targetEntity,
        event.module,
        event.severity,
        event.deviceContext,
        event.rawDetails,
      ]
        .map((value) => escape(String(value)))
        .join(","),
    );

    // A Blob, not a data: URI — the old path ran the whole ledger through
    // encodeURI, which breaks on large logs and mangles # and % (finding S7).
    const blob = new Blob([`${headers.join(",")}\n${rows.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `system_audit_log_${formatDateKey(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div data-user-settings-surface="office" className={`${settingsScope.scope} mx-auto w-full min-w-0 max-w-5xl space-y-8`}>
      <SettingsPageHeader
        title="Security"
        description="Where floor work may be performed from, how accounts authenticate, which devices are connected, and an immutable record of everything that changed."
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit();
        }}
        className="space-y-8"
      >
        {!canManageSecurity ? (
          <Alert
            variant="info"
            title="Security settings are read-only"
            description="You can view security policy and audit history, but cannot change policy or disconnect sessions. Ask an administrator for access."
          />
        ) : null}
        <fieldset disabled={!canManageSecurity} className="contents space-y-2">
        {/* ── Network gating ───────────────────────────────────── */}
        <SettingsSection
          title="Network-gated floor access"
          forceOpen={hasFieldError("network.")}
          description="Restricts receiving, picking, and stock mutations to the warehouse network. Enforced server-side on every floor action and on offline sync."
          icon={<Wifi className="h-5 w-5" aria-hidden="true" />}
        >
          <Switch
            label="Require the warehouse network for floor operations"
            description="When on, operators connected over cellular data off-premises cannot receive intake or pick stock."
            checked={draft.network.wifiEnforcementEnabled}
            onChange={(e) => update("network", { wifiEnforcementEnabled: e.target.checked })}
          />

          <SettingsGroup
            title="Allowed subnets"
            forceOpen={hasFieldError("network.allowedIpRanges")}
            hint="IPv4 addresses or CIDR ranges. Loopback is always permitted so local development is never locked out."
          >
            <div className="flex flex-wrap gap-2">
              {draft.network.allowedIpRanges.length === 0 ? (
                <Text size="sm" variant="secondary">
                  No ranges yet. Add at least one before turning enforcement on.
                </Text>
              ) : (
                draft.network.allowedIpRanges.map((ip) => (
                  <span
                    key={ip}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1 font-mono text-body-sm text-text-primary"
                  >
                    {ip}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${ip}`}
                      onClick={() =>
                        update("network", {
                          allowedIpRanges: draft.network.allowedIpRanges.filter((item) => item !== ip),
                        })
                      }
                      className="text-text-secondary hover:text-error"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </span>
                ))
              )}
            </div>

            <div className="flex max-w-md items-start gap-2">
              <div className="flex-1">
                <Input
                  aria-label="New subnet or IP range"
                  placeholder="192.168.20.0/24"
                  value={newIpInput}
                  onChange={(e) => {
                    setNewIpInput(e.target.value);
                    setIpError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddIpRange();
                    }
                  }}
                  error={ipError ?? errorFor("network.allowedIpRanges")}
                  className="font-mono"
                />
              </div>
              <Button type="button" variant="secondary" onClick={handleAddIpRange}>
                Add
              </Button>
            </div>
          </SettingsGroup>
        </SettingsSection>

        {/* ── Authentication ───────────────────────────────────── */}
        <SettingsSection
          title="Authentication policy"
          forceOpen={hasFieldError("authRules.")}
          description="Password rules are applied when anyone sets a password, and two-factor policy decides who must enrol."
          icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
        >
          <SettingsFieldGrid>
            <Input
              label="Minimum password length"
              type="number"
              min={8}
              max={64}
              value={draft.authRules.passwordMinLength}
              onChange={(e) =>
                update("authRules", { passwordMinLength: Number.parseInt(e.target.value, 10) || 8 })
              }
              error={errorFor("authRules.passwordMinLength")}
              className="font-mono"
            />
            <Select
              label="Password expiry"
              helperText="People are prompted on their profile once a password reaches this age."
              value={draft.authRules.passwordExpiryDays}
              onChange={(e) =>
                update("authRules", { passwordExpiryDays: Number.parseInt(e.target.value, 10) })
              }
              error={errorFor("authRules.passwordExpiryDays")}
              options={EXPIRY_OPTIONS}
            />
            <div className="sm:col-span-2">
              <Select
                label="Two-factor authentication"
                value={draft.authRules.mfaPolicy}
                onChange={(e) =>
                  update("authRules", {
                    mfaPolicy: e.target.value as SecuritySettingsData["authRules"]["mfaPolicy"],
                  })
                }
                error={errorFor("authRules.mfaPolicy")}
                options={MFA_OPTIONS}
              />
            </div>
          </SettingsFieldGrid>

          <Switch
            label="Require a special character"
            description="Applies to password changes and to invitation acceptance."
            checked={draft.authRules.requireSpecialChars}
            onChange={(e) => update("authRules", { requireSpecialChars: e.target.checked })}
          />
        </SettingsSection>

        {/* ── Sessions ─────────────────────────────────────────── */}
        <SettingsSection
          title="Device sessions"
          forceOpen={hasFieldError("sessionConfig.")}
          description="Idle limits sign people out automatically. The list below is live from the authentication store."
          icon={<Smartphone className="h-5 w-5" aria-hidden="true" />}
          actions={
            <>
              <Button type="button" variant="secondary" onClick={() => void refreshSessions()} disabled={busy === "refresh"}>
                {busy === "refresh" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Refresh
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => setConfirmKillSwitch(true)}
                disabled={busy === "killswitch"}
              >
                <Flame className="h-4 w-4" aria-hidden="true" />
                Disconnect all mobile
              </Button>
            </>
          }
        >
          <SettingsFieldGrid>
            <Select
              label="Mobile idle timeout"
              value={draft.sessionConfig.mobileIdleTimeoutMinutes}
              onChange={(e) =>
                update("sessionConfig", { mobileIdleTimeoutMinutes: Number.parseInt(e.target.value, 10) })
              }
              error={errorFor("sessionConfig.mobileIdleTimeoutMinutes")}
              options={MOBILE_IDLE_OPTIONS}
            />
            <Select
              label="Desktop idle timeout"
              value={draft.sessionConfig.desktopIdleTimeoutMinutes}
              onChange={(e) =>
                update("sessionConfig", { desktopIdleTimeoutMinutes: Number.parseInt(e.target.value, 10) })
              }
              error={errorFor("sessionConfig.desktopIdleTimeoutMinutes")}
              options={DESKTOP_IDLE_OPTIONS}
            />
          </SettingsFieldGrid>

          {sessionNotice ? (
            <Alert
              variant={sessionNotice.variant === "success" ? "success" : "error"}
              title={sessionNotice.variant === "success" ? "Sessions updated" : "That did not work"}
              description={sessionNotice.message}
              onDismiss={() => setSessionNotice(null)}
            />
          ) : null}

          <SettingsGroup title={`Connected devices (${sessions.length})`}>
            <DataTable
              columns={sessionColumns}
              data={sessions}
              showHeader={false}
              enableGlobalSearch={false}
              enablePagination
              initialPageSize={5}
              pageSizeOptions={[5, 10, 20]}
              renderMobileCard={({ row }) => (
                <article data-stacked-row className="min-w-0 rounded-xl border border-border bg-surface p-4 shadow-elevation-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="break-words font-label text-body-md font-semibold text-text-primary">{row.original.userName}</h4>
                      <p className="font-mono text-body-sm text-text-secondary">{row.original.employeeId}</p>
                    </div>
                    <span className={row.original.status === "active" ? "inline-flex min-h-8 items-center rounded-full border border-success/30 bg-success/10 px-2.5 font-label text-body-sm font-semibold text-success" : "inline-flex min-h-8 items-center rounded-full border border-border bg-background px-2.5 font-label text-body-sm font-semibold text-text-secondary"}>
                      {row.original.status === "active" ? "Active" : "Idle"}
                    </span>
                  </div>
                  <p className="mt-3 font-body text-body-md text-text-primary">{row.original.deviceAlias}</p>
                  <details className="mt-2 rounded-lg border border-border">
                    <summary className="flex min-h-11 cursor-pointer items-center px-3 font-label text-body-sm font-semibold text-text-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary">Device, browser and network details</summary>
                    <dl className="space-y-2 border-t border-border p-3 font-body text-body-sm">
                      <div><dt className="font-semibold text-text-primary">Browser</dt><dd className="break-all text-text-secondary">{row.original.browserUserAgent}</dd></div>
                      <div><dt className="font-semibold text-text-primary">Network</dt><dd className="break-all text-text-secondary">{row.original.ipAddress} · {row.original.connectedZone}</dd></div>
                      <div><dt className="font-semibold text-text-primary">Last active</dt><dd className="text-text-secondary">{formatDateTime(row.original.lastActiveTime)}</dd></div>
                    </dl>
                  </details>
                  <div className="mt-3 flex justify-end">
                    <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setConfirmSession(row.original)} disabled={busy === row.original.id}>
                      {busy === row.original.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}Disconnect
                    </Button>
                  </div>
                </article>
              )}
              emptyMessage="No devices are connected right now."
            />
          </SettingsGroup>
        </SettingsSection>

        {canManageSecurity ? <SettingsSaveBar
          status={form.status}
          isDirty={form.isDirty}
          isDefault={form.isDefault}
          onSave={() => void form.submit()}
          onDiscard={form.discard}
          onResetDefaults={form.resetToDefaults}
          saveLabel="Save security policy"
        /> : null}
        </fieldset>
      </form>

      {/* ── Audit ledger ───────────────────────────────────────── */}
      <SettingsSection
        title="System audit ledger"
        description="Every floor mutation, financial event, access change, and security action, retained permanently."
        icon={<History className="h-5 w-5" aria-hidden="true" />}
        actions={
          <>
            {eventTotal > events.length ? (
              <Button type="button" variant="secondary" onClick={() => void loadAllEvents()} disabled={busy === "audit"}>
                {busy === "audit" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Load all {eventTotal.toLocaleString()}
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={exportAuditCsv} disabled={events.length === 0}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export {events.length.toLocaleString()} rows (CSV)
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <AutosuggestSearchInput
              aria-label="Search the audit ledger"
              placeholder="Search by actor, action, target, or device"
              value={auditSearch}
              onSearch={setAuditSearch}
              suggestions={events.slice(0, 20).map((event) => ({
                id: event.id,
                label: `${event.actor} · ${event.action}`,
                description: [event.targetEntity, event.targetId, event.deviceContext].filter(Boolean).join(" · "),
              }))}
              inputClassName="min-h-11 w-full rounded-xl border border-border bg-surface pl-10 pr-10 font-body text-body-md text-text-primary placeholder:text-text-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
          <Select
            aria-label="Filter by module"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            options={[
              { value: "all", label: "All modules" },
                ...AUDIT_MODULES.map((module) => ({ value: module.value, label: module.label })),
            ]}
          />
          <Select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            options={[
              { value: "all", label: "All severities" },
              { value: "info", label: "Info" },
              { value: "warning", label: "Warning" },
              { value: "critical", label: "Critical" },
            ]}
          />
        </div>

        {auditError ? (
          <Alert variant="error" title="Audit search needs attention" description={auditError} />
        ) : null}

        <Text size="sm" variant="secondary">
          Showing {events.length.toLocaleString()} of {eventTotal.toLocaleString()} recorded events.
        </Text>

        <DataTable
          columns={auditColumns}
          data={events}
          showHeader={false}
          enableGlobalSearch={false}
          enablePagination={false}
          stickyColumnIds={["timestamp"]}
          emptyMessage="No audit events match these filters."
        />
      </SettingsSection>

      <AuditDiffModal event={diffModalEvent} onClose={() => setDiffModalEvent(null)} />

      {confirmKillSwitch ? (
        <ConfirmDialog
          title="Disconnect every mobile session?"
          description="All operators on handheld devices are signed out immediately and must sign in again. Work already committed is unaffected."
          confirmLabel="Disconnect all mobile sessions"
          destructive
          onConfirm={() => void runKillSwitch()}
          onCancel={() => setConfirmKillSwitch(false)}
        />
      ) : null}

      {confirmSession ? (
        <ConfirmDialog
          title={`Disconnect ${confirmSession.userName}?`}
          description={`${confirmSession.deviceAlias} is signed out immediately and must sign in again. Work already committed is unaffected.`}
          confirmLabel="Disconnect session"
          destructive
          onConfirm={() => void runTerminateSession(confirmSession)}
          onCancel={() => setConfirmSession(null)}
        />
      ) : null}
    </div>
  );
}
