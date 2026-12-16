"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch as SharedSwitch, type SwitchProps } from "@/components/ui/Switch";
import { Alert } from "@/components/ui/Alert";
import { ChevronDown } from "@/components/ui/icons";
import { ConfirmDialog } from "@/components/settings/ConfirmDialog";
import { SettingsFieldTooltip } from "@/components/settings/SettingsLayoutPrimitives";
import { useShellAuthorizationContext } from "@/components/global/AuthenticatedShellBoundary";
import { filterVisibleRoutes, selectRoutesForPresentation } from "@/lib/shell/navigation";
import { resolveSessionPresentationTier } from "@/lib/shell/surface";
import { PERSONAL_PAGE_SIZES, PERSONAL_TABLES } from "@/lib/user-settings/table-preferences";
import { personalizationSchema } from "@/lib/user-settings/personalization-schema";
import {
  DEFAULT_PREFERENCES, parsePreferences, PREFERENCES_STORAGE_KEY,
  useUserPreferences, type UserPreferences,
} from "@/lib/user-settings/preferences";

type Section = keyof UserPreferences;
type Option = { value: string; label: string };
const options = (values: readonly string[]): Option[] => values.map((value) => ({
  value, label: value.charAt(0).toUpperCase() + value.slice(1).replaceAll("-", " "),
}));
const readable = (id: string) => id === "root" ? "Dashboard" : id.replaceAll("-", " ").replace(/\b\w/g, (s) => s.toUpperCase());
const inherit: Option = { value: "", label: "Use organization default" };
const optionalCategories = [
  { id: "low_stock", label: "Low stock" },
];

function Switch(props: SwitchProps) {
  return <SharedSwitch {...props} align="end" className="min-h-14 w-full items-center rounded-lg border border-border p-3" />;
}

function PreferenceSection({
  title, description, children, onReset, disabled,
}: {
  title: string; description: string; children: ReactNode; onReset: () => void; disabled: boolean;
}) {
  return (
    <details className="group rounded-xl border border-border bg-surface">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 font-heading text-group-title text-heading">{title}</span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-text-secondary transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <fieldset disabled={disabled} aria-label={title} className="space-y-4 border-t border-border p-4 sm:p-6">
        <legend className="sr-only">{title}</legend>
        <p className="font-body text-body-md text-text-secondary">{description}</p>
        <div className="grid gap-4">{children}</div>
        <Button type="button" variant="outline" size="lg" surface="office" onClick={onReset} disabled={disabled}>
          Reset {title.toLowerCase()}
        </Button>
      </fieldset>
    </details>
  );
}

export function PreferencesTab() {
  const { preferences, savePreferences, reloadPreferences, loadError, saving } = useUserPreferences();
  const context = useShellAuthorizationContext();
  const [draft, setDraft] = useState<UserPreferences>(preferences);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string; conflict?: boolean } | null>(null);
  const [confirmation, setConfirmation] = useState<"reset" | "reload" | null>(null);
  const [legacy, setLegacy] = useState<Partial<UserPreferences> | null>(null);
  const [checkedLegacy, setCheckedLegacy] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const routes = useMemo(() => {
    if (!context) return [];
    const tier = resolveSessionPresentationTier(context.activeRoleKeys, context);
    return selectRoutesForPresentation(filterVisibleRoutes(context), tier)
      .filter((route) => route.launchStatus === "launch" && !route.path.includes("["));
  }, [context]);
  const update = <K extends Section>(key: K, value: UserPreferences[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setNotice(null);
    setValidationError(null);
  };
  const section = (title: string, description: string, keys: Section[], children: ReactNode) => (
    <PreferenceSection title={title} description={description} disabled={saving}
      onReset={() => {
        setDraft((previous) => {
          const next = { ...previous };
          for (const key of keys) Object.assign(next, { [key]: DEFAULT_PREFERENCES[key] });
          return next;
        });
        setNotice(null);
        setValidationError(null);
      }}>{children}</PreferenceSection>
  );
  const save = async () => {
    const parsed = personalizationSchema.safeParse(draft);
    if (!parsed.success) {
      const timezone = parsed.error.issues.some((issue) => issue.path.join(".") === "region.timezone");
      setValidationError(timezone ? "Enter a recognized IANA timezone such as Asia/Manila, or leave it blank." : "Check the preference fields and try again.");
      setNotice(null);
      return;
    }
    setValidationError(null);
    const result = await savePreferences(draft);
    if (result.ok) {
      setDraft(result.preferences);
      setNotice({ kind: "success", text: "Your preferences were saved." });
    } else {
      setNotice({ kind: "error", text: result.error, conflict: result.conflict });
    }
  };
  const reload = async () => {
    setConfirmation(null);
    const result = await reloadPreferences();
    if (result.ok) {
      setDraft(result.preferences);
      setNotice({ kind: "success", text: "Your saved preferences were loaded." });
    } else setNotice({ kind: "error", text: result.error });
  };
  const checkLegacy = () => {
    try {
      setLegacy(parsePreferences(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)));
    } catch {
      setLegacy(null);
    }
    setCheckedLegacy(true);
  };
  return (
    <div className="space-y-5" data-testid="personalization-editor">
      {loadError ? (
        <Alert variant="error" title="Preferences could not be loaded" description={loadError} />
      ) : null}
      {loadError ? (
        <Button type="button" variant="outline" size="lg" surface="office" onClick={() => void reload()}>Retry loading preferences</Button>
      ) : (
        <>
          {section("Appearance", "Choose how the application looks and feels on your account.", ["theme", "density", "textScale", "reducedMotion", "highContrast"], <>
            <Select label="Color theme" surface="office" value={draft.theme}
              options={options(["system", "light", "dark"])}
              onChange={(event) => update("theme", event.target.value as UserPreferences["theme"])} />
            <Select label="Table spacing" surface="office" value={draft.density}
              options={options(["standard", "compact"])}
              onChange={(event) => update("density", event.target.value as UserPreferences["density"])} />
            <Select label="Text size" surface="office" value={draft.textScale}
              options={options(["standard", "large", "extra-large"])}
              onChange={(event) => update("textScale", event.target.value as UserPreferences["textScale"])} />
            <Switch label="Reduced motion" description="Reduce interface animations." checked={draft.reducedMotion}
              onChange={(event) => update("reducedMotion", event.target.checked)} />
            <Switch label="Higher contrast" description="Increase contrast on supported surfaces." checked={draft.highContrast}
              onChange={(event) => update("highContrast", event.target.checked)} />
          </>)}
          {section("Regional display", "Override date and time formatting in your personal views. Warehouse business dates remain unchanged.", ["region"], <>
            <Input label="Display timezone" surface="office" value={draft.region.timezone ?? ""}
              placeholder="Use organization default" helperText="Enter an IANA timezone such as Asia/Manila, or leave blank."
              error={validationError?.includes("timezone") ? validationError : undefined}
              onChange={(event) => update("region", { ...draft.region, timezone: event.target.value.trim() || null })} />
            <Select label="Date format" surface="office" value={draft.region.dateFormat ?? ""}
              options={[inherit, ...["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"].map((value) => ({ value, label: value }))]}
              onChange={(event) => update("region", { ...draft.region, dateFormat: (event.target.value || null) as UserPreferences["region"]["dateFormat"] })} />
            <Select label="Clock format" surface="office" value={draft.region.timeClockFormat ?? ""}
              options={[inherit, ...options(["12h", "24h"])]}
              onChange={(event) => update("region", { ...draft.region, timeClockFormat: (event.target.value || null) as UserPreferences["region"]["timeClockFormat"] })} />
          </>)}
          {section("Navigation", "Choose an accessible landing page and favorite routes.", ["navigation"], <>
            <Select label="Default landing page" surface="office" value={draft.navigation.landingPath ?? ""}
              options={[{ value: "", label: "Application default" }, ...routes.map((route) => ({ value: route.path, label: readable(route.id) }))]}
              onChange={(event) => update("navigation", { ...draft.navigation, landingPath: event.target.value || null })} />
            <Switch label="Start with sidebar collapsed" checked={draft.navigation.sidebarCollapsed}
              onChange={(event) => update("navigation", { ...draft.navigation, sidebarCollapsed: event.target.checked })} />
            <fieldset className="space-y-2">
              <legend className="font-label text-label text-heading">Favorite routes</legend>
              {routes.map((route) => (
                <label key={route.path} className="flex min-h-14 items-center gap-3 rounded-lg border border-border px-3">
                  <input type="checkbox" className="h-5 w-5 accent-primary"
                    checked={draft.navigation.favorites.includes(route.path)}
                    onChange={(event) => update("navigation", {
                      ...draft.navigation,
                      favorites: event.target.checked
                        ? [...draft.navigation.favorites, route.path]
                        : draft.navigation.favorites.filter((path) => path !== route.path),
                    })} />
                  <span>{readable(route.id)}</span>
                </label>
              ))}
              {!routes.length && <p className="text-text-secondary">Available routes will appear when your account access is loaded.</p>}
            </fieldset>
          </>)}
          {section("Notifications", "Choose optional alerts. Mandatory security and operational messages remain available.", ["notifications"], <>
            <p className="text-body-md text-text-secondary">QC quarantine and mandatory security alerts follow organization policy.</p>
            {optionalCategories.map(({ id, label }) => (
              <Switch key={id} label={label} checked={draft.notifications.categories[id] !== false}
                onChange={(event) => update("notifications", {
                  ...draft.notifications,
                  categories: { ...draft.notifications.categories, [id]: event.target.checked },
                })} />
            ))}
            <Switch label="In-app alerts" checked={draft.notifications.channels.inApp}
              onChange={(event) => update("notifications", { ...draft.notifications, channels: { ...draft.notifications.channels, inApp: event.target.checked } })} />
            <Switch label="Email alerts" description="Delivery depends on organization policy and email configuration."
              checked={draft.notifications.channels.email}
              onChange={(event) => update("notifications", { ...draft.notifications, channels: { ...draft.notifications.channels, email: event.target.checked } })} />
            <Select label="Email digest" surface="office" value={draft.notifications.digest}
              options={options(["off", "daily", "weekly"])}
              onChange={(event) => update("notifications", { ...draft.notifications, digest: event.target.value as UserPreferences["notifications"]["digest"] })} />
            <Switch label="Quiet hours" description="Delay optional notification emails during these hours. In-app alerts remain available." checked={draft.notifications.quietHours.enabled}
              onChange={(event) => update("notifications", { ...draft.notifications, quietHours: { ...draft.notifications.quietHours, enabled: event.target.checked } })} />
            {draft.notifications.quietHours.enabled && <>
              <Input label="Quiet hours start" type="time" surface="office" value={draft.notifications.quietHours.start}
                onChange={(event) => update("notifications", { ...draft.notifications, quietHours: { ...draft.notifications.quietHours, start: event.target.value } })} />
              <Input label="Quiet hours end" type="time" surface="office" value={draft.notifications.quietHours.end}
                onChange={(event) => update("notifications", { ...draft.notifications, quietHours: { ...draft.notifications.quietHours, end: event.target.value } })} />
            </>}
          </>)}
          {section("Scanner", "Override supported device settings within warehouse policy.", ["scanner"], <>
            {([
              ["hapticFeedback", "Vibration"], ["audioAlertTone", "Audio feedback"],
              ["torchDefault", "Torch on by default"], ["tapToFocus", "Tap to focus"],
            ] as const).map(([key, label]) => (
              <Select key={key} label={label} surface="office" value={draft.scanner[key] === null ? "" : String(draft.scanner[key])}
                options={[inherit, { value: "true", label: "On" }, { value: "false", label: "Off" }]}
                onChange={(event) => update("scanner", { ...draft.scanner, [key]: event.target.value === "" ? null : event.target.value === "true" })} />
            ))}
          </>)}
          {section("Tables", "Set visible columns, column order, page size and sorting for supported tables.", ["tables"], <>
            {(Object.entries(PERSONAL_TABLES)).map(([id, table]) => {
              const config = draft.tables[id] ?? {
                columns: table.columns.map((column) => column.id), pageSize: table.defaultPageSize, sort: null,
              };
              const orderedColumns = [
                ...config.columns.flatMap((key) => table.columns.filter((column) => column.id === key)),
                ...table.columns.filter((column) => !config.columns.includes(column.id)),
              ];
              const setTable = (next: typeof config) => update("tables", { ...draft.tables, [id]: next });
              const move = (index: number, offset: number) => {
                const columns = [...config.columns];
                [columns[index], columns[index + offset]] = [columns[index + offset], columns[index]];
                setTable({ ...config, columns });
              };
              return (
                <fieldset key={id} className="space-y-3 rounded-lg border border-border p-3">
                  <legend className="px-2 font-label text-label text-heading">{table.label}</legend>
                  {orderedColumns.map((column) => {
                    const index = config.columns.indexOf(column.id);
                    return (
                      <div key={column.id} className="flex flex-wrap items-center gap-2">
                        <label className="flex min-h-14 flex-1 items-center gap-3">
                          <input type="checkbox" className="h-5 w-5 accent-primary" checked={index >= 0}
                            disabled={"required" in column && column.required}
                            onChange={(event) => setTable({
                              ...config, columns: event.target.checked
                                ? [...config.columns, column.id]
                                : config.columns.filter((key) => key !== column.id),
                            })} />
                          {column.label} {"required" in column && column.required ? "(required)" : ""}
                        </label>
                        <Button type="button" variant="outline" size="lg" surface="office" disabled={index <= 0}
                          aria-label={`Move ${column.label} earlier`} onClick={() => move(index, -1)}>↑</Button>
                        <Button type="button" variant="outline" size="lg" surface="office" disabled={index < 0 || index >= config.columns.length - 1}
                          aria-label={`Move ${column.label} later`} onClick={() => move(index, 1)}>↓</Button>
                      </div>
                    );
                  })}
                  <Select label="Rows per page" surface="office" value={String(config.pageSize)}
                    options={PERSONAL_PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
                    onChange={(event) => setTable({ ...config, pageSize: Number(event.target.value) })} />
                  <Select label="Default sort column" surface="office" value={config.sort?.field ?? ""}
                    options={[{ value: "", label: "Table default" }, ...table.columns.filter((column) => column.sortable).map((column) => ({ value: column.id, label: column.label }))]}
                    onChange={(event) => setTable({ ...config, sort: event.target.value ? { field: event.target.value, direction: config.sort?.direction ?? "asc" } : null })} />
                  {config.sort && <Select label="Sort direction" surface="office" value={config.sort.direction}
                    options={[{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }]}
                    onChange={(event) => setTable({ ...config, sort: { ...config.sort!, direction: event.target.value as "asc" | "desc" } })} />}
                </fieldset>
              );
            })}
          </>)}
          <div className="rounded-xl border border-border bg-surface p-4">
            <h3 className="font-heading text-group-title text-heading">Dashboard</h3>
            <p className="my-2 text-text-secondary">Manage widget visibility, position and filters on your office dashboard.</p>
            <Link href="/" className="inline-flex min-h-14 items-center font-label text-primary underline">Open dashboard</Link>
          </div>
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <Button type="button" variant="outline" size="lg" surface="office" onClick={checkLegacy}>Check for browser preferences</Button>
            {checkedLegacy && (legacy ? <>
              <p>Browser preferences were found. Import them only if they belong to you.</p>
              <Button type="button" variant="outline" size="lg" surface="office" onClick={() => {
                setDraft((previous) => ({ ...previous, ...legacy }));
                setLegacy(null);
                setNotice(null);
              }}>Import browser preferences</Button>
            </> : <p className="text-text-secondary">No compatible browser preferences were found.</p>)}
          </div>
          {notice && <Alert surface="office" variant={notice.kind} title={notice.kind === "success" ? "Preferences updated" : "Preferences need attention"} description={notice.text} />}
          {validationError && !validationError.includes("timezone") && <Alert surface="office" variant="error" title="Check your preferences" description={validationError} />}
          <div className="sticky bottom-0 z-10 flex flex-wrap gap-3 rounded-xl border border-border bg-surface p-4 shadow-md">
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="lg" surface="office" disabled={saving} onClick={() => setConfirmation("reset")}>Reset all</Button>
              <SettingsFieldTooltip label="Reset all preferences" content="Replace your draft with the default preferences. Save to apply them." />
            </div>
            <Button type="button" variant="outline" size="lg" surface="office" disabled={saving || !dirty}
              onClick={() => { setDraft(preferences); setNotice(null); }}>Discard changes</Button>
            {(notice?.conflict) && <Button type="button" variant="outline" size="lg" surface="office" onClick={() => setConfirmation("reload")}>Reload saved preferences</Button>}
            <Button type="button" variant="primary" size="lg" surface="office" disabled={saving || !dirty}
              onClick={() => void save()}>{saving ? "Saving preferences…" : "Save preferences"}</Button>
          </div>
        </>
      )}
      {confirmation === "reset" && <ConfirmDialog title="Reset all preferences?"
        description="This replaces your draft with the default preferences. Save to apply the changes."
        confirmLabel="Reset draft" onCancel={() => setConfirmation(null)}
        onConfirm={() => { setDraft(DEFAULT_PREFERENCES); setNotice(null); setConfirmation(null); }} />}
      {confirmation === "reload" && <ConfirmDialog title="Reload saved preferences?"
        description="Your unsaved changes will be discarded."
        confirmLabel="Reload preferences" onCancel={() => setConfirmation(null)} onConfirm={() => void reload()} />}
    </div>
  );
}
