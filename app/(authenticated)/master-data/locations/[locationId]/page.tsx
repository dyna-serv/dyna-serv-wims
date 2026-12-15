// Location detail page + Movement Ledger.
//
// Traceability: specs/06-party-and-item-enrollment/design.md §6a, §6a Movement Ledger

import Link from "next/link";
import { MapPinned } from "@/components/ui/icons";
import { notFound } from "next/navigation";
import { db } from "@/lib/db/client";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getLocation, getLocationInventory } from "@/lib/db/queries/locations";
import { getLocationCapacitySummary } from "@/lib/location-map/status";
import { getLocationTransactionLedger } from "@/lib/db/queries/ledgers";
import { listLocationHandlingUnits } from "@/lib/db/queries/pallet-monitoring";
import { DeactivateLocationSection } from "../_components/location-deactivate";
import { UrlTablePagination } from "@/components/ui/UrlTablePagination";
import { LocationInventoryDataTable, LocationMovementLedgerTable } from "@/components/tables/MasterDataDetailTables";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { DetailCard, DetailPageHeader, DetailSectionHeading } from "@/components/global/DetailPage";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDate, formatDateTime } from "@/lib/user-settings/format";

const LEDGER_PAGE_SIZE = 20;

interface PageProps {
  params: Promise<{ locationId: string }>;
  searchParams: Promise<{ ledgerPage?: string; view?: string }>;
}

export default async function LocationDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { locationId } = await params;
  const { ledgerPage, view } = await searchParams;
  const activeView = view === "ledger" ? "ledger" : "inventory";

  const resolver = await createPageResolver();

  // Location master data is owned by locations.read. Inventory and movement
  // data are optional additions, so they must not turn a valid location detail
  // link into a 404 for a role without inventory.read.
  const [readPerm, inventoryPerm] = await Promise.all([
    requirePermission(resolver, "locations.read"),
    requirePermission(resolver, "inventory.read"),
  ]);
  if (readPerm.kind !== "authorized") {
    notFound();
  }

  const [location, canManage, inventory, handlingUnits] = await Promise.all([
    getLocation(db, locationId),
    requirePermission(resolver, "locations.manage").then(
      (r) => r.kind === "authorized",
    ),
    inventoryPerm.kind === "authorized"
      ? getLocationInventory(db, locationId)
      : Promise.resolve({ rows: [], itemCount: 0, totalUnits: 0, totalBoxes: 0, occupiedCbm: 0 }),
    inventoryPerm.kind === "authorized" ? listLocationHandlingUnits(db, locationId) : Promise.resolve([]),
  ]);
  const formatPreferences = await getFormatPreferences();

  if (!location) notFound();

  const currentLedgerPage = Math.max(1, parseInt(ledgerPage ?? "1", 10));
  const ledgerOffset = (currentLedgerPage - 1) * LEDGER_PAGE_SIZE;

  const canViewInventory = inventoryPerm.kind === "authorized";
  const ledger = canViewInventory
    ? await getLocationTransactionLedger(db, locationId, {
        limit: LEDGER_PAGE_SIZE,
        offset: ledgerOffset,
      })
    : { rows: [], total: 0 };

  const totalLedgerPages = Math.max(
    1,
    Math.ceil(ledger.total / LEDGER_PAGE_SIZE),
  );
  const capacitySummary = getLocationCapacitySummary(location.maxCbmCapacity, inventory.occupiedCbm);
  const utilization = capacitySummary.utilizationPct ?? 0;
  const capacityTone = utilization >= 90
    ? "bg-status-held"
    : utilization >= 75
      ? "bg-status-pending"
      : "bg-status-available";

  return (
    <div className="mx-auto max-w-container">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <PageBreadcrumb
            backHref="/enrollment?tab=locations"
            backLabel="Locations"
            currentLabel={location.label ?? location.zone.toUpperCase()}
          />
          {/*
            <ol className="flex items-center gap-1 font-body text-body-sm text-text-grey">
              <li>
                <Link
                  href="/enrollment?tab=locations"
                  className="inline-flex h-11 items-center rounded hover:text-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                >
                  Locations
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-on-surface">
                {location.label ?? location.zone.toUpperCase()}
              </li>
            </ol>
          </nav>*/}
          <h1 className="font-heading font-extrabold text-headline-xl text-on-surface">
            {location.label ?? location.zone.toUpperCase()}
          </h1>
          <p className="mt-1 font-body text-body-md text-text-grey capitalize">
            {location.locationType.replace(/_/g, " ")} — Zone {location.zone}
          </p>
        </div>
        {canManage && (
          <Link
            href={`/master-data/locations/${locationId}/edit`}
            className="flex h-11 items-center justify-center rounded bg-brand-navy px-4 font-label text-label text-surface-white hover:opacity-90 active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-red"
          >
            Edit
          </Link>
        )}
        <Link
          href={location.label ? `/enrollment?tab=locations&view=map&label=${encodeURIComponent(location.label)}` : "/enrollment?tab=locations"}
          className="inline-flex h-11 items-center justify-center gap-2 rounded border border-outline-variant bg-surface-white px-4 font-label text-label text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
        >
          <MapPinned size={16} aria-hidden="true" />
          View on map
        </Link>
      </div>

      <div className="mt-4">
        {location.isActive ? (
          <span className="inline-flex items-center rounded-full bg-status-available/10 px-3 py-1 font-label text-label text-status-available">
            Active
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-status-neutral/10 px-3 py-1 font-label text-label text-status-neutral">
            Inactive
          </span>
        )}
      </div>

      {/* Location details */}
      <DetailCard>
        <DetailSectionHeading title="Location Information" />
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="font-label text-label text-text-grey">Zone</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {location.zone}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Rack</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {location.rack}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Level</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {location.level}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Position</dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {location.position}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Location Type
            </dt>
            <dd className="mt-1 font-body text-body-md text-on-surface capitalize">
              {location.locationType.replace(/_/g, " ")}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Max CBM Capacity
            </dt>
            <dd className="mt-1 font-mono text-mono-md font-bold text-on-surface">
              {location.maxCbmCapacity} m³
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Enrolled</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDate(location.createdAt, formatPreferences)}
            </dd>
          </div>
        </dl>
      </DetailCard>

      {/* Location views */}
      <div className="flex flex-wrap gap-2 border-b border-outline-variant/40" role="tablist" aria-label="Location views">
        <Link
          href={`/master-data/locations/${locationId}?view=inventory`}
          role="tab"
          aria-selected={activeView === "inventory"}
          className={`inline-flex h-12 items-center gap-2 border-b-2 px-4 font-label text-body-md transition-colors ${activeView === "inventory" ? "border-brand-navy text-brand-navy" : "border-transparent text-text-grey hover:text-on-surface"}`}
        >
          Inventory View
        </Link>
        <Link
          href={`/master-data/locations/${locationId}?view=ledger&ledgerPage=1`}
          role="tab"
          aria-selected={activeView === "ledger"}
          className={`inline-flex h-12 items-center gap-2 border-b-2 px-4 font-label text-body-md transition-colors ${activeView === "ledger" ? "border-brand-navy text-brand-navy" : "border-transparent text-text-grey hover:text-on-surface"}`}
        >
          Movement Ledger
        </Link>
      </div>

      {activeView === "inventory" && (
        <section className="mt-6 space-y-4" aria-label="Stored inventory">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-outline-variant/40 bg-surface-white p-5 shadow-elevation-1">
              <p className="font-label text-label uppercase tracking-wide text-text-grey">Items stored</p>
              <p className="mt-2 font-heading text-headline-lg font-bold text-on-surface">{inventory.itemCount}</p>
              <p className="mt-1 font-body text-body-sm text-text-grey">Distinct item codes</p>
            </div>
            <div className="rounded-xl border border-outline-variant/40 bg-surface-white p-5 shadow-elevation-1">
              <p className="font-label text-label uppercase tracking-wide text-text-grey">Pieces stored</p>
              <p className="mt-2 font-heading text-headline-lg font-bold text-on-surface">{inventory.totalUnits.toLocaleString()}</p>
              <p className="mt-1 font-body text-body-sm text-text-grey">{inventory.totalBoxes.toLocaleString()} boxes across {inventory.rows.length} lot{inventory.rows.length === 1 ? "" : "s"}</p>
            </div>
            <div className="rounded-xl border border-outline-variant/40 bg-surface-white p-5 shadow-elevation-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-label text-label uppercase tracking-wide text-text-grey">Capacity used</p>
                <span className="font-mono text-body-sm font-bold text-on-surface">{capacitySummary.utilizationPct === null ? "Capacity missing" : `${utilization.toFixed(1)}%`}</span>
              </div>
              <div className="mt-4 h-3 overflow-hidden rounded-full bg-surface-light-grey" role="progressbar" aria-label="Location capacity used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(capacitySummary.fillPct)}>
                <div className={`h-full rounded-full ${capacityTone}`} style={{ width: `${capacitySummary.fillPct}%` }} />
              </div>
              <p className="mt-2 font-body text-body-sm text-text-grey">
                {capacitySummary.capacityCbm === null
                  ? `${inventory.occupiedCbm.toFixed(4)} CBM occupied · capacity is not configured`
                  : `${inventory.occupiedCbm.toFixed(4)} / ${capacitySummary.capacityCbm.toFixed(4)} CBM occupied · ${capacitySummary.availableCbm!.toFixed(4)} CBM available`}
              </p>
              {capacitySummary.excessCbm !== null && capacitySummary.excessCbm > 0 && (
                <p role="status" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 font-body text-body-sm text-red-900">
                  Over capacity by {capacitySummary.excessCbm.toFixed(4)} CBM. Existing stock stays recorded; new inbound placement must fit available capacity.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-outline-variant/40 bg-surface-white p-6 shadow-elevation-1">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-heading font-semibold text-data-display text-on-surface">Items stored here</h2>
                <p className="mt-1 font-body text-body-sm text-text-grey">Live stock grouped by item and lot.</p>
              </div>
              {capacitySummary.excessCbm !== null && capacitySummary.excessCbm > 0
                ? <span className="rounded-full bg-status-held/10 px-3 py-1 font-label text-label text-status-held">Over capacity</span>
                : utilization >= 90 && <span className="rounded-full bg-status-held/10 px-3 py-1 font-label text-label text-status-held">Nearly full</span>}
            </div>
            <div className="mt-4">
              <LocationInventoryDataTable rows={inventory.rows} />
            </div>
          </div>

          <div className="rounded-xl border border-outline-variant/40 bg-surface-white p-6 shadow-elevation-1">
            <h2 className="font-heading font-semibold text-data-display text-on-surface">Pallet references and handling units</h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">Original pallet links stay with their cartons when stock is split across locations. Open a pallet to see its remaining cartons elsewhere.</p>
            {handlingUnits.length === 0 ? (
              <p className="mt-4 font-body text-body-sm text-text-grey">No pallet-linked or handling-unit stock is recorded at this location.</p>
            ) : (
              <ul className="mt-4 divide-y divide-outline-variant/30">
                {handlingUnits.map((unit) => (
                  <li key={unit.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0">
                    <div>
                      {unit.originalPalletCode ? (
                        <p><span className="font-body text-body-sm text-text-grey">Original pallet: </span><Link href={`/inventory/pallets/${encodeURIComponent(unit.originalPalletCode)}`} className="font-mono text-body-md font-semibold text-brand-navy underline">{unit.originalPalletCode}</Link></p>
                      ) : <p className="font-body text-body-sm text-text-grey">No verified original pallet link</p>}
                      {unit.handlingUnitCode && unit.handlingUnitCode !== unit.originalPalletCode && (
                        <p className="mt-1"><span className="font-body text-body-sm text-text-grey">Current handling unit: </span><Link href={`/inventory/pallets/${encodeURIComponent(unit.handlingUnitCode)}`} className="font-mono text-body-md font-semibold text-brand-navy underline">{unit.handlingUnitCode}</Link><span className="ml-2 font-body text-body-sm capitalize text-text-grey">{unit.handlingUnitType}</span></p>
                      )}
                      <p className="mt-1 font-body text-body-sm text-text-grey">{unit.contents.map((content) => `${content.itemCode} / ${content.lotNumber}`).join(", ")}</p>
                    </div>
                    <p className="font-mono text-body-md text-on-surface">{unit.onHand} on hand · {unit.available} available · {unit.reserved} reserved</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Deactivation zone */}
      {canManage && location.isActive && (
        <div className="mt-6 rounded-xl bg-surface-white shadow-elevation-1 p-6">
          <h2 className="font-heading font-semibold text-data-display text-on-surface">
            Danger Zone
          </h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">
            Deactivating a location prevents it from being used in new put-away
            or pick operations. Existing stock assignments are not affected.
          </p>
          <div className="mt-4">
            <DeactivateLocationSection locationId={locationId} />
          </div>
        </div>
      )}

      {/* Movement Ledger — design.md §6a Movement Ledger */}
      {activeView === "ledger" && <div className="mt-6 rounded-xl bg-surface-white shadow-elevation-1 p-6">
        <h2 className="font-heading font-semibold text-data-display text-on-surface">
          Movement Ledger
        </h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          All inventory movements in or out of this location.
        </p>

        <div className="mt-4">
          {ledger.rows.length === 0 ? (
            <p className="py-8 text-center font-body text-body-md text-text-grey">
              No movements recorded yet.
            </p>
          ) : (
            <LocationMovementLedgerTable
              rows={ledger.rows.map((row) => ({ ...row, formattedCreatedAt: formatDateTime(row.createdAt, formatPreferences) }))}
              total={ledger.total}
            />
          )}
        </div>

        {totalLedgerPages > 1 && (
          <UrlTablePagination
            currentPage={currentLedgerPage}
            totalPages={totalLedgerPages}
            totalItems={ledger.total}
            pageSize={LEDGER_PAGE_SIZE}
            pageParamName="ledgerPage"
            className="mt-4 border-t border-outline-variant/30 pt-4"
          />
        )}
      </div>}
    </div>
  );
}
