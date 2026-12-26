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
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { listParties, listPartyOrganizationNames } from "@/lib/db/queries/parties";
import { getItemCategories, listItemOrganizationOptions, listItems, type ListItemsOpts } from "@/lib/db/queries/items";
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
    organization?: string;
    category?: string;
    sort?: string;
    direction?: string;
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
    organization: organizationIdParam,
    category: categoryParam,
    sort: sortParam,
    direction: directionParam,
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
  const offset = (currentPage - 1) * PAGE_SIZE;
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
        {activeTab !== "items" && <Link
          href={`/api/enrollment/export?tab=${activeTab}`}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-4 font-label text-label text-on-surface transition-colors hover:bg-surface-variant focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
        >
          Export current data
        </Link>}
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
          currentPage={currentPage}
          offset={offset}
        />
      ) : activeTab === "items" ? (
        <ItemsTab
          resolver={resolver}
          search={search}
          pageParam={pageParam}
          pageSizeParam={pageSizeParam}
          organizationIdParam={organizationIdParam}
          categoryParam={categoryParam}
          sortParam={sortParam}
          directionParam={directionParam}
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
  currentPage,
  offset,
}: {
  resolver: Awaited<ReturnType<typeof createPageResolver>>;
  search?: string;
  currentPage: number;
  offset: number;
}) {
  const [canManage, { rows, total }] = await Promise.all([
    requirePermission(resolver, "parties.manage").then(
      (r) => r.kind === "authorized",
    ),
    listParties(db, { search, limit: PAGE_SIZE, offset }),
  ]);

  return (
    <div className="mt-4">
      {canManage && <div className="mb-4"><ClearAllMasterData target="organization" /></div>}
      <OrganizationsEnrollmentTable data={rows} canManage={canManage} search={search} />
      <EnrollmentPages tab="parties" page={currentPage} total={total} search={search} />
    </div>
  );
}

// ─── Items tab ────────────────────────────────────────────────────────────────
async function ItemsTab({
  resolver,
  search,
  pageParam,
  pageSizeParam,
  organizationIdParam,
  categoryParam,
  sortParam,
  directionParam,
}: {
  resolver: Awaited<ReturnType<typeof createPageResolver>>;
  search?: string;
  pageParam?: string;
  pageSizeParam?: string;
  organizationIdParam?: string;
  categoryParam?: string;
  sortParam?: string;
  directionParam?: string;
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

  const pageSize = [10, 25, 50, 100].includes(Number(pageSizeParam)) ? Number(pageSizeParam) : 10;
  const requestedPage = Number.isSafeInteger(Number(pageParam)) && Number(pageParam) > 0 ? Number(pageParam) : 1;
  const sortBy = (["code", "organizationCode", "categoryName", "name", "uom", "isActive", "createdAt"].includes(sortParam ?? "")
    ? sortParam
    : "createdAt") as NonNullable<ListItemsOpts["sortBy"]>;
  const sortDirection = directionParam === "asc" ? "asc" : "desc";
  const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const categoryIds = categoryParam?.split(",").filter(isUuid) ?? [];
  const organizationPartyId = organizationIdParam && isUuid(organizationIdParam) ? organizationIdParam : "";
  const filters = { search, organizationPartyId: organizationPartyId || undefined, categoryIds, sortBy, sortDirection };
  const [result, organizations, categories] = await Promise.all([
    listItems(db, { ...filters, limit: pageSize, offset: (requestedPage - 1) * pageSize }),
    listItemOrganizationOptions(db),
    getItemCategories(db),
  ]);
  const currentPage = result.total > 0 && (requestedPage - 1) * pageSize >= result.total
    ? Math.ceil(result.total / pageSize)
    : requestedPage;
  const { rows, total, catalogTotal } = currentPage === requestedPage
    ? result
    : await listItems(db, { ...filters, limit: pageSize, offset: (currentPage - 1) * pageSize });

  return (
    <div className="mt-4">
      {canManage && <div className="mb-4"><ClearAllMasterData target="material" /></div>}
      <ItemsEnrollmentTable
        data={rows}
        total={total}
        catalogTotal={catalogTotal}
        canManage={canManage}
        search={search ?? ""}
        organizations={organizations}
        categories={categories}
        page={currentPage}
        pageSize={pageSize}
        organizationPartyId={organizationPartyId}
        categoryIds={categoryIds}
        sortBy={sortBy}
        sortDirection={sortDirection}
      />
    </div>
  );
}

function EnrollmentPages({ tab, page, total, search }: {
  tab: "parties" | "items"; page: number; total: number; search?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (next: number) => {
    const params = new URLSearchParams({ tab, page: String(next) });
    if (search) params.set("search", search);
    return `/enrollment?${params}`;
  };
  if (pages === 1 && page === 1) return null;
  return (
    <nav aria-label="Directory pages" className="mt-4 flex flex-wrap items-center gap-3">
      {page > 1 && <Link href={href(page - 1)} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-4 text-primary">Previous</Link>}
      <span className="text-body-sm text-text-grey">Page {page} of {pages} · {total} records</span>
      {page < pages && <Link href={href(page + 1)} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-4 text-primary">Next</Link>}
    </nav>
  );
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
