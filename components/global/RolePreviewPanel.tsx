"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "@/components/ui/icons";
import {
  filterVisibleRoutes,
  groupRoutesForSidebar,
  selectRoutesForPresentation,
} from "@/lib/shell/navigation";
import { ROUTE_REGISTRY } from "@/lib/shell/registry";
import { roleDisplayLabel, resolveSessionPresentationTier } from "@/lib/shell/surface";
import type { Grant } from "@/lib/rbac/session";
import { getRolePreviewGrants, type PreviewRoleKey } from "@/app/(authenticated)/role-preview/actions";

type RoleChoice = "supervisor" | PreviewRoleKey;

const ROLE_CHOICES: Array<{ key: RoleChoice; label: string }> = [
  { key: "supervisor", label: "Supervisor (My View)" },
  { key: "warehouse_staff", label: "Warehouse Personnel" },
  { key: "administrator", label: "Administrator" },
];

export function RolePreviewPanel({
  myViewGrants,
  onClose,
}: {
  myViewGrants: Grant[];
  onClose: () => void;
}) {
  const [role, setRole] = useState<RoleChoice>("supervisor");
  const [grants, setGrants] = useState<Grant[]>(myViewGrants);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const roleSelectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    roleSelectRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const tier = resolveSessionPresentationTier([role], { grants, partyScopes: [] });
  const allSurfaceRoutes = selectRoutesForPresentation(
    ROUTE_REGISTRY.filter((route) => route.launchStatus === "launch" && !route.path.includes("[")),
    tier,
  );
  const visibleRoutes = useMemo(
    () => filterVisibleRoutes({ grants }).filter((route) =>
      route.launchStatus === "launch" && !route.path.includes("[") &&
      allSurfaceRoutes.some((candidate) => candidate.id === route.id),
    ),
    [allSurfaceRoutes, grants],
  );
  const sections = groupRoutesForSidebar(visibleRoutes);
  const selectedRoute = visibleRoutes.find((route) => route.id === selectedRouteId) ?? visibleRoutes[0] ?? null;
  const unavailableRoutes = allSurfaceRoutes.filter((route) =>
    !visibleRoutes.some((visible) => visible.id === route.id),
  );
  const roleLabel = role === "supervisor" ? "Supervisor (My View)" : ROLE_CHOICES.find((choice) => choice.key === role)?.label ?? roleDisplayLabel([role]);

  const changeRole = async (nextRole: RoleChoice) => {
    setRole(nextRole);
    setSelectedRouteId(null);
    setError(false);
    if (nextRole === "supervisor") {
      setGrants(myViewGrants);
      return;
    }
    setLoading(true);
    try {
      const result = await getRolePreviewGrants(nextRole);
      if (!result.ok) {
        setGrants([]);
        setError(true);
        return;
      }
      setGrants(result.grants);
    } catch {
      setGrants([]);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label="View as Role preview"
      className="fixed inset-0 z-[100] flex min-h-0 flex-col bg-background text-text-primary"
      data-testid="role-preview-panel"
    >
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-3 shadow-elevation-1 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="font-heading text-body-md font-bold text-text-primary">Preview Mode — Read Only</p>
          <p className="text-body-sm text-text-secondary">Navigation and page structure only. Protected data and write actions are not loaded.</p>
        </div>
        <label className="flex min-w-0 flex-col gap-1 text-body-sm font-semibold sm:min-w-56">
          View as role
          <select
            ref={roleSelectRef}
            aria-label="View as role"
            value={role}
            onChange={(event) => void changeRole(event.target.value as RoleChoice)}
            className="min-h-11 rounded-control border border-border bg-surface px-3 text-body-sm text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
          >
            {ROLE_CHOICES.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-control border border-border bg-surface px-3 font-label text-body-sm font-semibold text-text-primary hover:bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X size={16} aria-hidden="true" />Return to My View
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <div role="alert" className="m-4 rounded-xl border border-status-held/30 bg-status-held/10 p-4 text-body-sm text-text-primary sm:m-6">
            This role preview is unavailable. Return to My View and try again.
          </div>
        ) : loading ? (
          <p role="status" className="p-6 text-body-sm text-text-secondary">Loading role preview…</p>
        ) : (
          <div className="mx-auto grid min-w-0 max-w-screen-2xl gap-4 p-4 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
            <aside className="min-w-0 rounded-xl border border-border bg-surface p-3 shadow-elevation-1">
              <p className="mb-2 px-2 text-label font-bold text-text-secondary">{roleLabel} pages</p>
              {sections.length ? sections.map((section) => (
                <section key={section.group} className="mb-3 last:mb-0" aria-label={section.group}>
                  <h2 className="px-2 pb-1 pt-2 font-label text-body-sm font-bold text-text-secondary">{section.group}</h2>
                  <div className="grid gap-1">
                    {section.entries.map((route) => (
                      <button
                        type="button"
                        key={route.id}
                        aria-current={selectedRoute?.id === route.id ? "page" : undefined}
                        onClick={() => setSelectedRouteId(route.id)}
                        className={`min-h-11 rounded-lg px-3 text-left font-label text-body-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${selectedRoute?.id === route.id ? "bg-primary/10 text-text-primary" : "text-text-secondary hover:bg-background"}`}
                      >
                        {route.id === "root" ? "Dashboard" : route.id === "reports" ? "Reports & Analytics" : route.id === "enrollment" ? "Data Management" : route.id.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ")}
                      </button>
                    ))}
                  </div>
                </section>
              )) : <p className="px-2 py-3 text-body-sm text-text-secondary">No launched pages are available for this role.</p>}
            </aside>

            <main className="min-w-0 space-y-4">
              <section className="rounded-xl border border-border bg-surface p-4 shadow-elevation-1 sm:p-5">
                <p className="text-body-sm font-semibold text-text-secondary">Role interface preview</p>
                <h1 className="mt-1 font-heading text-headline-sm font-bold text-text-primary">{selectedRoute ? (selectedRoute.id === "root" ? "Dashboard" : selectedRoute.id === "reports" ? "Reports & Analytics" : selectedRoute.id === "enrollment" ? "Data Management" : selectedRoute.id.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ")) : roleLabel}</h1>
                <p className="mt-2 max-w-3xl text-body-sm leading-6 text-text-secondary">
                  This structural preview uses the selected role’s current permissions. The actual page, records, server actions, and forms are not loaded.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {[
                    ["Navigation", `${visibleRoutes.length} launched page${visibleRoutes.length === 1 ? "" : "s"}`],
                    ["Page surface", selectedRoute?.surface ?? "No page selected"],
                    ["Access requirement", selectedRoute?.capability ?? "None"],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0 rounded-lg border border-border bg-background p-3">
                      <p className="font-label text-body-sm font-bold text-text-secondary">{label}</p>
                      <p className="mt-1 break-words text-body-sm text-text-primary">{value}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2" aria-label="Read-only interface elements">
                  <span className="rounded-control border border-border px-3 py-2 text-body-sm text-text-secondary">Page header</span>
                  <span className="rounded-control border border-border px-3 py-2 text-body-sm text-text-secondary">Navigation</span>
                  <span className="rounded-control border border-border px-3 py-2 text-body-sm text-text-secondary">Content area</span>
                  <span className="rounded-control border border-border px-3 py-2 text-body-sm text-text-secondary">Actions disabled</span>
                </div>
              </section>

              <section className="rounded-xl border border-border bg-surface p-4 shadow-elevation-1 sm:p-5">
                <h2 className="font-heading text-body-md font-bold text-text-primary">Access summary</h2>
                <p className="mt-1 text-body-sm text-text-secondary">{visibleRoutes.length} page entries appear in this role’s navigation. Previewing never grants access to these routes or their data.</p>
                {unavailableRoutes.length > 0 && (
                  <details className="mt-3 rounded-lg border border-border bg-background p-3">
                    <summary className="min-h-11 cursor-pointer py-2 font-label text-body-sm font-semibold text-text-primary">Pages not shown in this role’s navigation ({unavailableRoutes.length})</summary>
                    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                      {unavailableRoutes.map((route) => <li key={route.id} className="break-words text-body-sm text-text-secondary">{route.path} · {route.capability}</li>)}
                    </ul>
                  </details>
                )}
              </section>
            </main>
          </div>
        )}
      </div>
    </section>
  );
}
