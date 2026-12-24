// Data Management — tabbed master-data hub: Organizations | Material | Locations.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §7 (list, search, pagination)
//   specs/00-steering/ui-ux-design-plan.md §3 (office tab pattern), §6
//     (office surface, Level 1 elevation)
//   lib/shell/registry.ts — id: "enrollment", surface: "office",
//     capability: "parties.read"
//   specs/00-steering/revision-log.md (2026-08-09 PO restructuring — new
//     /enrollment hub aggregates Parties / Items / Locations into one page)
//
// Surface: Office — desktop-first.
// Permission gate: parties.read — forbidden message (not notFound) if denied.
// Per-tab "New [Entity]" buttons are gated by the appropriate manage capability.
// Master Data routes:
//   /master-data/parties/new -> /master-data/parties/${party.id}
//   /master-data/items/new -> /master-data/items/${item.id}
//   /master-data/locations/new -> /master-data/locations/${loc.id}
// Office styling: bg-surface-white shadow-elevation-1

import Link from "next/link";
import { redirect } from "next/navigation";
import type { ColumnFiltersState, SortingState } from "@tanstack/react-table";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listParties, listPartyOrganizationNames } from "@/lib/db/queries/parties";
import { getItemCategories, getItemUoms, listItemOrganizations, listItems } from "@/lib/db/queries/items";
import { readTextFilterValue } from "@/lib/table-filter-values";
import { listLocationMapRows } from "@/lib/db/queries/locations";
import { getSavedWarehouseLayout, withWarehouseMapCoordinates } from "@/lib/db/queries/warehouse-layout";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import { LocationMapView } from "./_components/LocationMapView";
import {
  OrganizationsEnrollmentTable,
  ItemsEnrollmentTable,
  LocationsEnrollmentTable,
  ClearAllMasterData,
} from "@/components/tables";

const PAGE_SIZE = 25;

type TabKey = "parties" | "items" | "locations";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "parties", label: "Organizations" },
  { key: "items", label: "Material" },
  { key: "locations", label: "Locations" },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{
    tab?: string;
    search?: string;
    page?: string;
    pageSize?: string;
    sort?: string;
    direction?: string;
    filters?: string;
    view?: string;
    label?: string;
    id?: string;
  }>;
}

export default async function EnrollmentPage({ searchParams }: PageProps) {
  const {
    tab: tabParam,
    search,
    page: pageParam,
    pageSize: pageSizeParam,
    sort: sortParam,
    direction: directionParam,
    filters: filtersParam,
    view: viewParam,
    label: selectedLabel,
    id: selectedLocationId,
  } = await searchParams;

  const activeTab: TabKey =
    tabParam === "items" ? "items" :
    tabParam === "locations" ? "locations" :
    "parties";

  const resolver = await createPageResolver();
  if (tabParam === "migration") redirect("/migration");

  // Gate: parties.read required — show forbidden message (not 404) so the
  // route existence isn't hidden from users who simply lack the capability.
  const readCapability = activeTab === "items" ? "items.read" : activeTab === "locations" ? "locations.read" : "parties.read";
  const readResult = await requirePermission(resolver, readCapability);
  if (readResult.kind !== "authorized") {
    return (
      <div className="mx-auto max-w-container px-4 py-12 text-center">
        <p className="font-body text-body-md text-text-grey">
          You do not have permission to access this Data Management section.
        </p>
        <Link href="/" className="mt-3 inline-flex min-h-11 items-center text-primary underline">Return to Dashboard</Link>
      </div>
    );
  }

  const parsedPage = Number(pageParam ?? 1);
  const currentPage = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const parsedPageSize = Number(pageSizeParam ?? PAGE_SIZE);
  const pageSize = [10, 25, 50, 100].includes(parsedPageSize) ? parsedPageSize : PAGE_SIZE;
  const offset = (currentPage - 1) * pageSize;
  return (
    <div className="mx-auto max-w-container space-y-5">
      {/* Page header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
            Data Management
          </h1>
          <p className="mt-1 font-body text-body-md text-text-grey">
            Configure, manage, and export core system data.
          </p>
        </div>
        <Link
          href={`/api/enrollment/export?tab=${activeTab}`}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-4 font-label text-label text-on-surface transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
        >
          Export current data
        </Link>
      </div>

      {/* Tab switcher — office pattern per ui-ux-design-plan.md §3 */}
      <nav
        aria-label="Data Management sections"
        className={tabListClassName}
      >
        {TABS.map((tab) => {
          const isActive = tab.key === activeTab;
          const params = new URLSearchParams();
          if (tab.key !== "parties") params.set("tab", tab.key);
          const query = params.toString();
          const href = query ? `/enrollment?${query}` : "/enrollment";
          return (
            <Link
              key={tab.key}
              href={href}
              aria-current={isActive ? "page" : undefined}
              className={tabTriggerClassName(isActive, "uppercase tracking-wider")}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {activeTab === "parties" ? (
        <PartiesTab
          resolver={resolver}
          search={search}
          filtersParam={filtersParam}
          currentPage={currentPage}
          pageSize={pageSize}
          offset={offset}
        />
      ) : activeTab === "items" ? (
        <ItemsTab
          resolver={resolver}
          search={search}
          pageParam={pageParam}
          pageSizeParam={pageSizeParam}
          sortParam={sortParam}
          directionParam={directionParam}
          filtersParam={filtersParam}
        />
      ) : (
        <LocationsTab
          resolver={resolver}
          search={search}
          view={viewParam}
          selectedLabel={selectedLabel}
          selectedLocationId={selectedLocationId}
        />
      )}
    </div>
  );
}

// ─── Parties tab ──────────────────────────────────────────────────────────────
async function PartiesTab({
  resolver,
  search,
  filtersParam,
  currentPage,
  pageSize,
  offset,
}: {
  resolver: Awaited<ReturnType<typeof createPageResolver>>;
  search?: string;
  filtersParam?: string;
  currentPage: number;
  pageSize: number;
  offset: number;
}) {
  const filters = parsePartyFilters(filtersParam);
  const [canManage, { rows, total }] = await Promise.all([
    requirePermission(resolver, "parties.manage").then(
      (r) => r.kind === "authorized",
    ),
    listParties(db, { search, limit: pageSize, offset, filters }),
  ]);

  return (
    <div className="mt-4">
      {canManage && <div className="mb-4"><ClearAllMasterData target="organization" /></div>}
      <OrganizationsEnrollmentTable
        data={rows}
        canManage={canManage}
        search={search}
        pageIndex={currentPage - 1}
        pageSize={pageSize}
        total={total}
        filters={filters}
      />
    </div>
  );
}

function parsePartyFilters(raw?: string): ColumnFiltersState {
  if (!raw || raw.length > 8_000) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(["code", "name", "roles", "email", "isActive", "createdAt"]);
    return parsed.flatMap((entry): ColumnFiltersState => {
      if (!entry || typeof entry !== "object" || !("id" in entry) || !("value" in entry) || typeof entry.id !== "string" || !validIds.has(entry.id)) return [];
      const value = entry.value;
      if (["code", "name", "email"].includes(entry.id)) {
        if (typeof value === "string") return value ? [{ id: entry.id, value }] : [];
        if (value && typeof value === "object" && "query" in value && "mode" in value && typeof value.query === "string" && value.query && ["contains", "startsWith", "equals"].includes(String(value.mode))) return [{ id: entry.id, value }];
        return [];
      }
      if (entry.id === "roles" && Array.isArray(value) && value.every((item) => typeof item === "string")) return [{ id: entry.id, value }];
      if (entry.id === "isActive" && typeof value === "boolean") return [{ id: entry.id, value }];
      if (entry.id === "createdAt" && Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "string" && (!item || /^\d{4}-\d{2}-\d{2}$/.test(item)))) return [{ id: entry.id, value }];
      return [];
    });
  } catch {
    return [];
  }
}

// ─── Items tab ────────────────────────────────────────────────────────────────
async function ItemsTab({
  resolver,
  search,
  pageParam,
  pageSizeParam,
  sortParam,
  directionParam,
  filtersParam,
}: {
  resolver: Awaited<ReturnType<typeof createPageResolver>>;
  search?: string;
  pageParam?: string;
  pageSizeParam?: string;
  sortParam?: string;
  directionParam?: string;
  filtersParam?: string;
}) {
  const [canManage, itemsReadResult] = await Promise.all([
    requirePermission(resolver, "items.manage").then(
      (r) => r.kind === "authorized",
    ),
    requirePermission(resolver, "items.read"),
  ]);

  if (itemsReadResult.kind !== "authorized") {
    return (
      <div className="mt-6 rounded-xl bg-surface-white shadow-elevation-1 px-6 py-12 text-center">
        <p className="font-body text-body-md text-text-grey">
          You do not have permission to view items.
        </p>
      </div>
    );
  }

  const requestedPage = Number(pageParam ?? 1);
  const currentPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100_000) : 1;
  const requestedPageSize = Number(pageSizeParam ?? PAGE_SIZE);
  const pageSize = [10, 25, 50, 100].includes(requestedPageSize) ? requestedPageSize : PAGE_SIZE;
  const validSortColumns = new Set(["code", "categoryName", "name", "uom", "organizationId", "isActive", "createdAt"]);
  const sortId = sortParam && validSortColumns.has(sortParam) ? sortParam : "createdAt";
  const sorting: SortingState = [{ id: sortId, desc: directionParam !== "asc" }];
  const filters = parseItemFilters(filtersParam);
  const offset = (currentPage - 1) * pageSize;
  const [{ rows, total }, categories, uoms, organizations] = await Promise.all([
    listItems(db, { search, limit: pageSize, offset, filters, sorting: sorting[0] }),
    getItemCategories(db),
    getItemUoms(db),
    listItemOrganizations(db),
  ]);

  return (
    <div className="mt-4">
      {canManage && <div className="mb-4"><ClearAllMasterData target="material" /></div>}
      <ItemsEnrollmentTable
        data={rows}
        canManage={canManage}
        search={search}
        pageIndex={currentPage - 1}
        pageSize={pageSize}
        total={total}
        sorting={sorting}
        filters={filters}
        categories={categories}
        uoms={uoms}
        organizations={organizations}
      />
    </div>
  );
}

function parseItemFilters(raw?: string): ColumnFiltersState {
  if (!raw || raw.length > 8_000) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(["code", "categoryName", "name", "uom", "organizationId", "isActive", "createdAt"]);
    return parsed.flatMap((entry): ColumnFiltersState => {
      if (!entry || typeof entry !== "object" || !("id" in entry) || !("value" in entry) || typeof entry.id !== "string" || !validIds.has(entry.id)) return [];
      const value = entry.value;
      if (entry.id === "isActive" && typeof value !== "boolean") return [];
      if (["categoryName", "uom", "organizationId"].includes(entry.id) && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) return [];
      if (entry.id === "organizationId" && (value as string[]).some((id) => id !== "__unassigned__" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) return [];
      if (["code", "name"].includes(entry.id) && !readTextFilterValue(value)) return [];
      if (entry.id === "createdAt" && (!Array.isArray(value) || value.length !== 2 || value.some((item) => typeof item !== "string"))) return [];
      return [{ id: entry.id, value }];
    });
  } catch {
    return [];
  }
}

// ─── Locations tab ────────────────────────────────────────────────────────────
async function LocationsTab({
  resolver,
  search,
  view,
  selectedLabel,
  selectedLocationId,
}: {
  resolver: Awaited<ReturnType<typeof createPageResolver>>;
  search?: string;
  view?: string;
  selectedLabel?: string;
  selectedLocationId?: string;
}) {
  const [canManage, canCreateCount, canClearStock, locReadResult] = await Promise.all([
    requirePermission(resolver, "locations.manage").then(
      (r) => r.kind === "authorized",
    ),
    requirePermission(resolver, "cycle_count.create").then((r) => r.kind === "authorized"),
    requirePermission(resolver, "inventory.manage").then((r) => r.kind === "authorized"),
    requirePermission(resolver, "locations.read"),
  ]);

  if (locReadResult.kind !== "authorized") {
    return (
      <div className="mt-6 rounded-xl bg-surface-white shadow-elevation-1 px-6 py-12 text-center">
        <p className="font-body text-body-md text-text-grey">
          You do not have permission to view locations.
        </p>
      </div>
    );
  }

  const isMapView = view === "map";

  if (isMapView) {
    const savedLayout = await getSavedWarehouseLayout(db);
    const [rawMapRows, organizationNames] = await Promise.all([
      listLocationMapRows(db, savedLayout.version === 0 ? undefined : new Set(savedLayout.cells.map((cell) => cell.locationId).filter((id): id is string => Boolean(id)))),
      requirePermission(resolver, "parties.read").then((result) =>
        result.kind === "authorized" ? listPartyOrganizationNames(db) : [],
      ),
    ]);
    const mapRows = withWarehouseMapCoordinates(rawMapRows, savedLayout);
    return (
      <div className="mt-4">
        <div className="mb-4 flex flex-wrap gap-3">
          {canManage && <ClearAllMasterData target="location" />}
          {canClearStock && <ClearAllMasterData target="stock" />}
        </div>
        <LocationViewSwitcher view="map" search={search} selectedLabel={selectedLabel} selectedLocationId={selectedLocationId} canManage={canManage} />
        <div className="mt-4">
          <LocationMapView
            rows={mapRows}
            layout={savedLayout}
            canManage={canManage}
            organizationOptions={organizationNames}
            initialSelectedLabel={selectedLabel}
            initialSelectedLocationId={selectedLocationId}
            initialSearch={search}
          />
        </div>
      </div>
    );
  }

  // Table View includes every canonical location, including RCV/Hold tracking
  // rows that intentionally have no rack-map cell.
  const savedLayout = await getSavedWarehouseLayout(db);
  const rawMapRows = await listLocationMapRows(db, savedLayout.version === 0 ? undefined : new Set(savedLayout.cells.map((cell) => cell.locationId).filter((id): id is string => Boolean(id))));
  const mapRows = withWarehouseMapCoordinates(rawMapRows, savedLayout);
  const rows = mapRows.filter((row) => matchesLocationSearch(row, search));

  return (
    <div className="mt-4">
      <div className="mb-4 flex flex-wrap gap-3">
        {canManage && <ClearAllMasterData target="location" />}
        {canClearStock && <ClearAllMasterData target="stock" />}
      </div>
      <LocationViewSwitcher view="table" search={search} selectedLocationId={selectedLocationId} canManage={canManage} />
      <div className="mt-4">
        <LocationsEnrollmentTable data={rows} canManage={canManage} canCreateCount={canCreateCount} search={search} />
      </div>
    </div>
  );
}

function matchesLocationSearch(row: LocationMapRow, search?: string): boolean {
  const normalizedSearch = search?.trim().toLowerCase();
  if (!normalizedSearch) return true;

  return [
    row.label,
    row.zone,
    row.mapRack,
    row.mapLevel,
    row.mapPosition,
    row.rack,
    row.level,
    row.position,
    row.locationType,
    ...row.itemCodes,
    ...row.lotNumbers,
    ...row.organizationNames,
  ].join(" ").toLowerCase().includes(normalizedSearch);
}

function LocationViewSwitcher({
  view,
  search,
  selectedLabel,
  selectedLocationId,
  canManage,
}: {
  view: "table" | "map";
  search?: string;
  selectedLabel?: string;
  selectedLocationId?: string;
  canManage: boolean;
}) {
  function href(nextView: "table" | "map") {
    const params = new URLSearchParams({ tab: "locations", view: nextView });
    if (search) params.set("search", search);
    if (selectedLocationId) params.set("id", selectedLocationId);
    else if (nextView === "map" && selectedLabel) params.set("label", selectedLabel);
    return `/enrollment?${params.toString()}`;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-outline-variant bg-surface-white p-1 shadow-xs" aria-label="Location view">
          <Link href={href("table")} className={`inline-flex h-10 items-center rounded-lg px-4 font-label text-label ${view === "table" ? "bg-brand-navy text-white" : "text-text-grey hover:text-on-surface"}`} aria-current={view === "table" ? "page" : undefined}>
            Table View
          </Link>
          <Link href={href("map")} className={`inline-flex h-10 items-center rounded-lg px-4 font-label text-label ${view === "map" ? "bg-brand-navy text-white" : "text-text-grey hover:text-on-surface"}`} aria-current={view === "map" ? "page" : undefined}>
            Map View
          </Link>
        </div>
        {canManage && <Link
          href="/enrollment/locations/edit"
          title="Edit rack and storage position configuration"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-outline-variant bg-surface-white px-4 font-label text-label font-semibold text-brand-navy transition-colors hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
        >
          Edit locations
        </Link>}
      </div>
    </div>
  );
}
