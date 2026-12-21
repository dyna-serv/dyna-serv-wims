"use client";

import { useMemo, useState } from "react";
import type { PutawayCandidate } from "@/lib/db/queries/locations";
import { LocationCombobox } from "./LocationCombobox";
import { evaluateExpiry, expiryReviewKey, type ExpiryReviewLine } from "@/lib/inventory/expiry-policy";

interface PutawayLocationSelectorProps {
  candidates: PutawayCandidate[];
  inspectionCandidates?: Array<{ id: string; label: string }>;
  quantity: number;
  scannedQuantity?: number;
  unitCbm: number;
  spq?: number;
  uom?: string;
  lotNumber?: string | null;
  expiryReview?: { itemId: string; wrrItemId: string; expiryDate: string | null; expiryPolicy?: "block_release" | "allow_with_acknowledgement"; expiryPolicyVersion: number; isPerishable?: boolean };
}

type LotGroupDraft = { lotNumber: string; cartonCount: string; locationId: string };

// An empty slot means "not assigned yet". This sentinel is only used inside
// the client component; the form still submits an empty location id for an
// explicitly Missing carton, while lotGroups carries the Missing destination.
const MISSING_LOCATION_ID = "__missing__";

function maxBoxesFor(candidate: PutawayCandidate | undefined, unitCbm: number, quantity: number): number {
  if (!candidate) return 0;
  const safeUnitCbm = Number(unitCbm) || 0;
  const safeRemaining = Number(candidate.remainingCbm) || 0;
  const safeQuantity = Math.max(0, Math.floor(Number(quantity) || 0));
  if (safeUnitCbm <= 0) return safeQuantity;
  return Math.max(0, Math.floor(safeRemaining / safeUnitCbm));
}

export function PutawayLocationSelector({
  candidates = [],
  inspectionCandidates = [],
  quantity = 0,
  scannedQuantity = quantity,
  unitCbm = 0,
  spq = 1,
  uom = "PCS",
  lotNumber,
  expiryReview,
}: PutawayLocationSelectorProps) {
  const safeQuantity = Math.max(0, Math.floor(Number(quantity) || 0));
  const safeScannedQuantity = Math.min(
    safeQuantity,
    Math.max(0, Math.floor(Number(scannedQuantity) || 0)),
  );
  const safeUnitCbm = Number(unitCbm) || 0;
  const safeSpq = Math.max(1, Number(spq) || 1);
  const safeUom = (!uom || uom.toLowerCase() === "pallet" || uom.toLowerCase() === "plt") ? "PCS" : uom.toUpperCase();

  const [attested, setAttested] = useState(true);
  const [lotGroups, setLotGroups] = useState<LotGroupDraft[]>([
    { lotNumber: lotNumber ?? "", cartonCount: String(safeQuantity), locationId: "" },
  ]);

  // Combined options: storage candidates (with capacity) + inspection candidates.
  // The selected destination type is authoritative for each carton.
  const allLocationOptions = useMemo(() => {
    const storageOpts = [...candidates]
      .sort((a, b) =>
        (a.label ?? "").localeCompare(b.label ?? "", undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      )
      .map((c) => ({
        id: c.id,
        label: `${c.label} (Storage)`,
        locationType: "storage",
        raw: c,
        capacity: {
          occupied: Number(c.occupiedCbm) || 0,
          maximum: Number(c.maxCbmCapacity) || 0,
        },
      }));

    const inspectOpts = [...inspectionCandidates]
      .sort((a, b) =>
        (a.label ?? "").localeCompare(b.label ?? "", undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      )
      .map((c) => ({
        id: c.id,
        label: `${c.label} (Inspection)`,
        locationType: "inspection",
        raw: undefined,
        capacity: undefined,
      }));

    return [...storageOpts, ...inspectOpts];
  }, [candidates, inspectionCandidates]);

  const lotGroupsTotal = lotGroups.reduce((sum, group) => sum + Math.max(0, Math.floor(Number(group.cartonCount) || 0)), 0);
  const lotGroupsReady = lotGroupsTotal === safeQuantity && lotGroups.every((group) => group.lotNumber.trim() !== "");
  const lotGroupsRemaining = Math.max(0, safeQuantity - lotGroupsTotal);
  const canAddLotGroup = lotGroups.some((group) => Math.max(0, Math.floor(Number(group.cartonCount) || 0)) > 1) || lotGroupsRemaining > 0;
  const lotGroupDestinations = lotGroups.map((_, groupIndex) => {
    const locationId = lotGroups[groupIndex]?.locationId ?? "";
    if (!locationId) return null;
    if (locationId === MISSING_LOCATION_ID) return "missing" as const;
    return allLocationOptions.find((option) => option.id === locationId)?.locationType as "storage" | "inspection" | undefined ?? null;
  });
  const lotGroupsPlacementReady = lotGroupsReady && lotGroupDestinations.every(Boolean);

  const allocations = useMemo(() => {
    const counts: Record<string, number> = {};
    lotGroups.forEach((group) => {
      const locationId = group.locationId;
      if (locationId && locationId !== MISSING_LOCATION_ID) {
        counts[locationId] = (counts[locationId] ?? 0) + Math.max(0, Math.floor(Number(group.cartonCount) || 0));
      }
    });
    return Object.entries(counts).map(([locationId, qty]) => ({
      locationId,
      qty,
    }));
  }, [lotGroups]);

  const assignedBoxesCount = allocations.reduce((sum, a) => sum + a.qty, 0);
  const missingBoxesCount = lotGroups.reduce((sum, group) =>
    sum + (group.locationId === MISSING_LOCATION_ID ? Math.max(0, Math.floor(Number(group.cartonCount) || 0)) : 0), 0);
  const unassignedBoxesCount = lotGroups.reduce((sum, group) =>
    sum + (!group.locationId ? Math.max(0, Math.floor(Number(group.cartonCount) || 0)) : 0), 0);
  const readyToCommit = attested && lotGroupsPlacementReady && unassignedBoxesCount === 0;

  const selectedIds = allocations.map((allocation) => allocation.locationId);
  const singleLocationId = selectedIds.length === 1 && allocations[0]?.qty === safeQuantity ? selectedIds[0] : "";

  function assignAll(locationId: string) {
    if (!locationId) return;
    setLotGroups((current) => current.map((group) => ({ ...group, locationId })));
  }

  function updateLotGroupCartonCount(groupIndex: number, value: string) {
    setLotGroups((current) => {
      const otherCartons = current.reduce((sum, group, index) => {
        if (index === groupIndex) return sum;
        return sum + Math.max(0, Math.floor(Number(group.cartonCount) || 0));
      }, 0);
      const remainingCapacity = Math.max(0, safeQuantity - otherCartons);
      if (value.trim() === "") {
        return current.map((group, index) => index === groupIndex ? { ...group, cartonCount: "" } : group);
      }
      const requested = Math.max(0, Math.floor(Number(value) || 0));
      const capped = Math.min(requested, remainingCapacity);
      return current.map((group, index) => index === groupIndex ? { ...group, cartonCount: String(capped) } : group);
    });
  }

  function addLotGroup() {
    setLotGroups((current) => {
      const total = current.reduce((sum, group) => sum + Math.max(0, Math.floor(Number(group.cartonCount) || 0)), 0);
      const remaining = Math.max(0, safeQuantity - total);
      if (remaining > 0) {
        return [...current, { lotNumber: "", cartonCount: String(remaining), locationId: "" }];
      }

      // Keep the control total at the line's declared carton count when a
      // new group is added to a full line. Move one carton from the first
      // group that has room instead of temporarily creating an overage.
      const donorIndex = current.findIndex((group) => Math.max(0, Math.floor(Number(group.cartonCount) || 0)) > 1);
      if (donorIndex < 0) return current;
      return [
        ...current.map((group, index) => index === donorIndex
          ? { ...group, cartonCount: String(Math.max(0, Math.floor(Number(group.cartonCount) || 0) - 1)) }
          : group),
        { lotNumber: "", cartonCount: "1", locationId: "" },
      ];
    });
  }

  function removeLotGroup(groupIndex: number) {
    setLotGroups((current) => current.filter((_, index) => index !== groupIndex));
  }

  const expandedUnitLocationIds = lotGroups.flatMap((group) => {
    const count = Math.max(0, Math.floor(Number(group.cartonCount) || 0));
    const locationId = group.locationId;
    return Array.from({ length: count }, () => locationId === MISSING_LOCATION_ID ? "" : locationId);
  });
  const expiryState = expiryReview ? evaluateExpiry({
    expiryDate: expiryReview.expiryDate, expiryPolicy: expiryReview.expiryPolicy,
    isPerishable: expiryReview.isPerishable,
  }) : null;
  const expiryLines: ExpiryReviewLine[] = expiryState?.requiresAcknowledgement
    ? allocations.filter((allocation) => allLocationOptions.find((option) => option.id === allocation.locationId)?.locationType === "storage")
    .map((allocation) => ({ itemId: expiryReview!.itemId, lotId: expiryReview!.wrrItemId,
        lotNumber: lotNumber ?? undefined, locationId: allocation.locationId, qty: allocation.qty * safeSpq,
        expiryDate: expiryReview!.expiryDate, expiryPolicy: expiryReview!.expiryPolicy!,
        expiryPolicyVersion: expiryReview!.expiryPolicyVersion }))
    : [];
  const reviewKey = expiryLines.length ? expiryReviewKey(expiryLines) : "";

  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="allocations" value={JSON.stringify(allocations)} />
      <input type="hidden" name="unitLocationIds" value={JSON.stringify(expandedUnitLocationIds)} />
      <input type="hidden" name="lotGroups" value={JSON.stringify(lotGroups.map((group, index) => ({
        lotNumber: group.lotNumber.trim(),
        cartonCount: Math.max(0, Math.floor(Number(group.cartonCount) || 0)),
        quantity: Math.max(0, Math.floor(Number(group.cartonCount) || 0)) * safeSpq,
        destination: lotGroupDestinations[index] ?? "unassigned",
      })))} />
      {expiryLines.length > 0 && <section role="group" aria-label="Past expiry receiving review" className="rounded-xl border border-status-held/40 bg-status-held/5 p-4">
        <h2 className="font-label text-body-md font-bold text-on-surface">Past expiry — acknowledgement required</h2>
        <p className="mt-1 font-body text-body-md text-on-surface">Storage placement is allowed by this item’s policy after review. Inspection placements remain quarantined.</p>
        <ul className="mt-2 space-y-1 font-body text-body-md text-on-surface">{expiryLines.map((line) => <li key={`${line.locationId}:${line.qty}`}>Lot {line.lotNumber}: {line.qty.toLocaleString()} units to {allLocationOptions.find((option) => option.id === line.locationId)?.label}; expiry {line.expiryDate}, {expiryState?.daysPastExpiry} days past expiry.</li>)}</ul>
        <input type="hidden" name="expiryReviewKey" value={reviewKey} />
        <label className="mt-3 flex min-h-14 items-center gap-3 font-body text-body-md text-on-surface"><input type="checkbox" name="expiryAcknowledged" value="yes" required className="h-5 w-5" />I acknowledge the Storage placements listed above.</label>
        <label className="mt-2 block font-body text-body-md text-on-surface">Reason for accepting past-expiry material<textarea name="expiryReason" required maxLength={1000} rows={2} className="mt-1 block w-full rounded-lg border border-outline-variant bg-surface-white p-3" /></label>
      </section>}

      <section className="rounded-2xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-label text-label font-bold uppercase tracking-widest text-primary">Carton placement</p>
            <label htmlFor="all-boxes-location" className="mt-1 block font-heading text-title-md font-bold text-on-surface">
              Put all {safeQuantity} declared boxes in
            </label>
            <p className="mt-0.5 font-body text-body-md text-text-grey">
              One valid QR scan identified this line. Assign each lot group to Storage, Inspection, or Missing{safeSpq > 1 ? ` (${(safeQuantity * safeSpq).toLocaleString()} ${safeUom})` : ""}. Scan confirmations: <strong>{safeScannedQuantity}</strong>.
            </p>
          </div>
          <span className="rounded-full bg-[#EEF3FF] px-3 py-1 font-mono text-mono-sm font-bold text-brand-navy">
            {safeQuantity} boxes{safeSpq > 1 ? ` (${(safeQuantity * safeSpq).toLocaleString()} ${safeUom})` : ""}
          </span>
        </div>
        <div className="mt-4 rounded-xl border border-primary/20 bg-[#F7F9FF] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-label text-label font-bold uppercase tracking-widest text-primary">Step 1 · Lot groups</p>
              <p className="mt-1 font-body text-body-md text-on-surface">Enter the lot number for each carton group before choosing its location. A line may contain multiple lots; the same lot may also appear on another line. The item code/barcode shown above is not the lot number.</p>
            </div>
            <span className="font-mono text-mono-sm text-text-grey">{lotGroupsTotal} / {safeQuantity} cartons grouped</span>
          </div>
          <div className="mt-3 space-y-3">
            {lotGroups.map((group, index) => (
              <div key={index} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end">
                <label className="block font-label text-label font-bold text-on-surface">Lot number {index + 1} <span className="font-normal text-text-grey">(not item code/barcode)</span>
                  <input aria-label={`Lot number ${index + 1}`} value={group.lotNumber} onChange={(event) => setLotGroups((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, lotNumber: event.target.value } : item))} placeholder="e.g. LOT-2026-001" className="mt-1 h-14 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-mono text-mono-md text-on-surface focus:outline-hidden focus:ring-4 focus:ring-brand-navy" />
                </label>
                <label className="block font-label text-label font-bold text-on-surface">Cartons
                  <input type="number" min="1" max={Math.max(0, safeQuantity - lotGroups.reduce((sum, item, itemIndex) => itemIndex === index ? sum : sum + Math.max(0, Math.floor(Number(item.cartonCount) || 0)), 0))} step="1" value={group.cartonCount} onChange={(event) => updateLotGroupCartonCount(index, event.target.value)} className="mt-1 h-14 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-mono text-mono-md text-on-surface focus:outline-hidden focus:ring-4 focus:ring-brand-navy" />
                </label>
                {lotGroups.length > 1 && <button type="button" onClick={() => removeLotGroup(index)} className="h-14 rounded-lg border border-status-held/40 px-3 font-label text-label font-bold text-status-held">Remove</button>}
              </div>
            ))}
            <button type="button" onClick={addLotGroup} disabled={!canAddLotGroup} className="min-h-14 rounded-lg border border-primary/30 bg-surface-white px-4 font-label text-label-xs font-bold text-primary disabled:cursor-not-allowed disabled:opacity-50">+ Add another lot group</button>
          </div>
          <p aria-live="polite" className="mt-3 font-body text-body-md text-text-grey">
            {lotGroupsTotal} / {safeQuantity} cartons grouped{lotGroupsRemaining > 0 ? ` · ${lotGroupsRemaining} remaining` : ""}.
            {!lotGroups.every((group) => group.lotNumber.trim() !== "") && " Enter the lot number for each group to continue."}
          </p>
        </div>

        <div className="mt-3 rounded-xl border border-primary/20 bg-[#F7F9FF] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-label text-label font-bold uppercase tracking-widest text-primary">Step 2 · Location</p>
              <p className="mt-1 font-body text-body-md text-on-surface">Choose one destination per lot group. Each group can contain multiple cartons.</p>
            </div>
            <span className="font-mono text-mono-sm text-text-grey">{lotGroups.length} group{lotGroups.length === 1 ? "" : "s"}</span>
          </div>
          <div className="mt-3 rounded-lg border border-primary/10 bg-surface-white p-3">
            <p className="mb-2 font-label text-label font-bold text-on-surface">Apply one destination to all groups</p>
            <LocationCombobox
              id="all-boxes-location"
              ariaLabel="Apply one destination to all groups"
              options={[{ id: MISSING_LOCATION_ID, label: "— Missing / Shortage —" }, ...allLocationOptions].map((opt) => ({
                id: opt.id,
                label: opt.label,
                disabled: "raw" in opt && opt.raw ? maxBoxesFor(opt.raw, safeUnitCbm, safeQuantity) < safeQuantity : false,
                capacity: "capacity" in opt ? opt.capacity : undefined,
              }))}
              value={singleLocationId}
              onChange={assignAll}
              placeholder="Search or choose a destination"
            />
          </div>
          <div className="mt-3 grid gap-3">
            {lotGroups.map((group, groupIndex) => {
              const groupCartons = Math.max(0, Math.floor(Number(group.cartonCount) || 0));
              const assignedElsewhere = lotGroups.reduce((sum, candidate, candidateIndex) =>
                candidateIndex === groupIndex || candidate.locationId !== group.locationId
                  ? sum
                  : sum + Math.max(0, Math.floor(Number(candidate.cartonCount) || 0)), 0);
              return (
                <div key={groupIndex} className="grid gap-2 rounded-lg bg-surface-light-grey p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
                  <div>
                    <p className="font-label text-label font-bold text-on-surface">Lot group {groupIndex + 1}</p>
                    <p className="font-mono text-body-md text-text-grey">{group.lotNumber.trim() || "Lot number required"} · {groupCartons} carton{groupCartons === 1 ? "" : "s"}</p>
                  </div>
                  <LocationCombobox
                    id={`lot-group-location-${groupIndex}`}
                    ariaLabel={`Destination for lot group ${groupIndex + 1}`}
                    options={[
                      { id: MISSING_LOCATION_ID, label: "— Missing / Shortage —" },
                      ...allLocationOptions.map((opt) => ({
                        id: opt.id,
                        label: opt.label,
                        disabled: opt.raw ? assignedElsewhere * safeUnitCbm + groupCartons * safeUnitCbm > (Number(opt.raw.maxCbmCapacity) || 0) - (Number(opt.raw.occupiedCbm) || 0) : false,
                        capacity: opt.capacity
                          ? { occupied: (opt.capacity.occupied || 0) + assignedElsewhere * safeUnitCbm, maximum: opt.capacity.maximum || 0 }
                          : undefined,
                      })),
                    ]}
                    value={group.locationId}
                    onChange={(nextValue) => setLotGroups((current) => current.map((item, index) => index === groupIndex ? { ...item, locationId: nextValue } : item))}
                    placeholder="Choose Storage, Inspection, or Missing"
                  />
                </div>
              );
            })}
          </div>
          <p className="mt-3 font-body text-body-md text-text-grey">
            {assignedBoxesCount} assigned · {missingBoxesCount} Missing · {unassignedBoxesCount} awaiting a group destination.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-primary/10 bg-[#EEF3FF] p-3 sm:p-4" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-label text-label font-bold uppercase tracking-widest text-primary">Step 3 · Review</p>
            <p className="mt-1 font-heading text-title-sm font-bold text-on-surface">Placement summary</p>
          </div>
          <span className="font-mono text-mono-sm font-bold text-brand-navy">
            {assignedBoxesCount}/{safeQuantity} Boxes Assigned{safeSpq > 1 ? ` (${(assignedBoxesCount * safeSpq).toLocaleString()}/${(safeQuantity * safeSpq).toLocaleString()} ${safeUom})` : ""}
          </span>
        </div>

        {missingBoxesCount > 0 && (
          <div className="mt-2 rounded-lg border border-status-pending/40 bg-[#FFF9EB] p-2.5">
            <p className="font-label text-body-md font-bold text-amber-900">
              OS&amp;D shortage: {missingBoxesCount} declared box{missingBoxesCount === 1 ? "" : "es"} marked Missing{safeSpq > 1 ? ` (${(missingBoxesCount * safeSpq).toLocaleString()} ${safeUom})` : ""}
            </p>
            <p className="mt-0.5 font-body text-body-md text-amber-800">
              Only the {assignedBoxesCount} assigned boxes will be posted to inventory.
            </p>
          </div>
        )}

        {unassignedBoxesCount > 0 ? (
          <div className="mt-2 rounded-lg border border-dashed border-outline-variant/60 bg-surface-white p-3 text-center">
            <p className="font-body text-body-md text-text-grey">
              {assignedBoxesCount === 0 && missingBoxesCount === 0
                ? "No destination selected yet. Choose Storage or Inspection, or select Missing / Shortage for boxes that did not arrive."
                : `${unassignedBoxesCount} box${unassignedBoxesCount === 1 ? " still needs" : "es still need"} a destination. Choose Storage, Inspection, or Missing / Shortage.`}
            </p>
          </div>
        ) : assignedBoxesCount === 0 ? (
          <div className="mt-2 rounded-lg border border-status-pending/40 bg-[#FFF9EB] p-3 text-center">
            <p className="font-body text-body-md text-amber-900">
              All declared boxes are marked Missing. Confirm to record the OS&amp;D shortage.
            </p>
          </div>
        ) : (
          <div className="mt-2 space-y-2">
            {allocations.map((allocation) => {
              const opt = allLocationOptions.find((o) => o.id === allocation.locationId);
              if (!opt) return null;
              const location = candidates.find((c) => c.id === allocation.locationId);
              const isInspection = opt.locationType === "inspection";

              return (
                <details key={allocation.locationId} className="rounded-lg border border-outline-variant/20 bg-surface-white px-3 py-2">
                  <summary className="cursor-pointer font-body text-body-md text-on-surface">
                    <span className="font-label font-bold">{opt.label}</span>
                    {" · "}{allocation.qty} box{allocation.qty === 1 ? "" : "es"}{safeSpq > 1 ? ` (${(allocation.qty * safeSpq).toLocaleString()} ${safeUom})` : ""}
                    {isInspection && (
                      <span className="ml-2 rounded bg-status-pending/10 px-1.5 py-0.5 font-label text-label-xs font-bold uppercase text-status-pending">
                        Quarantine / Inspection
                      </span>
                    )}
                  </summary>
                  <div className="mt-1 border-t border-outline-variant/30 pt-1">
                    {location ? (
                      <p className="font-body text-body-md text-text-grey">
                        This receiving: {allocation.qty} box{allocation.qty === 1 ? "" : "es"} assigned to this location.
                      </p>
                    ) : (
                      <p className="font-body text-body-md text-text-grey">This receiving: {allocation.qty} box{allocation.qty === 1 ? "" : "es"} will be quarantined for QA review.</p>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>

      <label className={`flex items-start gap-2 rounded-xl border-2 p-3 font-body text-body-md text-on-surface cursor-pointer transition-colors ${unassignedBoxesCount === 0 ? (attested ? "border-status-available/40 bg-[#F0FDF8]" : "border-amber-400 bg-amber-50/50") : "border-outline-variant/40 bg-surface-light-grey/40 opacity-70"}`}>
        <input
          type="checkbox"
          name="presenceAttested"
          value="true"
          disabled={unassignedBoxesCount > 0}
          checked={attested && unassignedBoxesCount === 0}
          onChange={(event) => setAttested(event.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer disabled:cursor-not-allowed accent-primary"
        />
        <span>
          <span className="block font-label text-label font-bold uppercase tracking-widest text-status-available">
            Step 3 · Confirm
          </span>
          <span className="mt-1 block">
          {unassignedBoxesCount === 0 ? (
              <>
                I confirm that the carton destinations above are accurate.
                {missingBoxesCount > 0 && ` ${missingBoxesCount} declared box${missingBoxesCount === 1 ? " is" : "es are"} not present; OS&D will record the shortage.`}
              </>
            ) : (
                <span className="text-text-grey">
                Assign a carton to Storage or Inspection, or mark it Missing, before confirming placement.
              </span>
            )}
          </span>
        </span>
      </label>

      {!readyToCommit && (
        <p role="alert" className="rounded-lg border border-status-pending/40 bg-[#FFF9EB] px-3 py-2 font-body text-body-md text-amber-900">
          {unassignedBoxesCount > 0
            ? "Assign each carton to Storage or Inspection, or explicitly mark it Missing."
            : missingBoxesCount > 0
              ? `${missingBoxesCount} declared carton${missingBoxesCount === 1 ? " is" : "s are"} marked Missing. Only the ${assignedBoxesCount} assigned carton${assignedBoxesCount === 1 ? " will" : "s will"} be posted.`
              : "Confirm the carton destinations before saving placement."}
        </p>
      )}
    </div>
  );
}
