"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import {
  getOpeningPalletPlan,
  saveOpeningPalletPlan,
  verifyOpeningPalletScan,
} from "@/lib/actions/opening-stock-palletization";
import type {
  OpeningPlanPallet,
  OpeningPlanRow,
} from "@/lib/actions/opening-stock-palletization";
import QRCode from "react-qr-code";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";
import { userFacingError } from "@/lib/ui/user-messages";

type Props = {
  batchId: string;
  onContinue: (physicalContentsConfirmed?: boolean) => void;
  onBack: () => void;
  onMessage: (message: string) => void;
  mode?: "counts" | "builder";
  externalPending?: boolean;
};

export function MigrationPalletizeStep({
  batchId,
  onContinue,
  onBack,
  onMessage,
  mode = "builder",
  externalPending = false,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [rows, setRows] = useState<OpeningPlanRow[]>([]);
  const [pallets, setPallets] = useState<OpeningPlanPallet[]>([]);
  const [locations, setLocations] = useState<
    Array<{
      id: string;
      label: string;
      zone: string;
      maxCbmCapacity: number | null;
    }>
  >([]);
  const [unresolved, setUnresolved] = useState<
    Array<{
      sourceRowId: string;
      sheetName: string;
      sourceRowNumber: number;
      reason: string;
    }>
  >([]);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [varianceNotes, setVarianceNotes] = useState<Record<string, string>>(
    {},
  );
  const [countAttested, setCountAttested] = useState(false);
  const [physicalContentsConfirmed, setPhysicalContentsConfirmed] = useState(false);
  const [newLocation, setNewLocation] = useState("");
  const [itemSearch, setItemSearch] = useState("");
  const [scanPallet, setScanPallet] = useState<Record<string, string>>({});
  const [scanLocation, setScanLocation] = useState<Record<string, string>>({});
  const [scanningFor, setScanningFor] = useState<
    Record<string, "pallet" | "location" | null>
  >({});
  const [saved, setSaved] = useState(false);
  const [localError, setLocalError] = useState("");
  const [printClientKey, setPrintClientKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getOpeningPalletPlan(batchId);
    if (!result.ok) {
      onMessage(userFacingError(result.error, "Opening pallet details could not be loaded. Refresh and try again."));
      return;
    }
    setRows(result.rows);
    setPallets(result.pallets);
    setLocations(result.storageLocations);
    setUnresolved(result.unresolved);
    setCounts(
      Object.fromEntries(
        result.rows.map((row) => [
          row.sourceRowId,
          row.countedQuantity === null ? "" : String(row.countedQuantity),
        ]),
      ),
    );
    setCountAttested(
      result.rows.length > 0 && result.rows.every((row) => row.countAttested),
    );
    setVarianceNotes(
      Object.fromEntries(
        result.rows.map((row) => [
          row.sourceRowId,
          row.varianceResolutionNote ?? "",
        ]),
      ),
    );
    setSaved(mode === "counts"
      ? result.rows.length > 0 && result.rows.every((row) => row.countAttested)
      : result.pallets.length > 0);
  }, [batchId, mode, onMessage]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!printClientKey) return;
    const afterPrint = () => setPrintClientKey(null);
    window.addEventListener("afterprint", afterPrint, { once: true });
    const timer = window.setTimeout(() => window.print(), 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, [printClientKey]);

  const assignedBySource = useMemo(() => {
    const totals = new Map<string, number>();
    for (const pallet of pallets)
      for (const content of pallet.contents)
        totals.set(
          content.sourceRowId,
          (totals.get(content.sourceRowId) ?? 0) + content.quantity,
        );
    return totals;
  }, [pallets]);
  const countComplete =
    countAttested &&
    rows.length > 0 &&
    rows.every((row) => {
      const count = Number(counts[row.sourceRowId]);
      return (
        Number.isSafeInteger(count) &&
        (count === row.bookQuantity ||
          Boolean(varianceNotes[row.sourceRowId]?.trim()))
      );
    });
  const complete = mode === "counts"
    ? countComplete && unresolved.length === 0
      : countComplete && unresolved.length === 0 && pallets.length > 0 && rows.every((row) => {
        const assigned = assignedBySource.get(row.sourceRowId) ?? 0;
        return assigned === 0 || assigned === Number(counts[row.sourceRowId]);
      }) && pallets.every((pallet) => pallet.locationVerified && pallet.contents.length > 0) && physicalContentsConfirmed;

  function addPallet() {
    if (!newLocation) {
      setLocalError(
        "Choose one active storage location for this physical pallet.",
      );
      return;
    }
    setPallets((current) => [
      ...current,
      {
        clientKey: crypto.randomUUID(),
        issuedPalletId: "Pending ID",
        locationId: newLocation,
        contents: [],
        status: "staged",
        locationVerified: false,
      },
    ]);
    setPhysicalContentsConfirmed(false);
    setNewLocation("");
    setSaved(false);
    setPhysicalContentsConfirmed(false);
    setLocalError("");
  }
  function removePallet(clientKey: string) {
    setPallets((current) =>
      current.filter((pallet) => pallet.clientKey !== clientKey),
    );
    setSaved(false);
    setPhysicalContentsConfirmed(false);
  }
  function setPalletLocation(clientKey: string, locationId: string) {
    setPallets((current) =>
      current.map((pallet) =>
        pallet.clientKey === clientKey
          ? { ...pallet, locationId, locationVerified: false }
          : pallet,
      ),
    );
    setSaved(false);
    setPhysicalContentsConfirmed(false);
  }
  function addAllocation(
    clientKey: string,
    sourceRowId: string,
    quantity: number,
  ) {
    const row = rows.find((candidate) => candidate.sourceRowId === sourceRowId);
    if (!row || !Number.isSafeInteger(quantity) || quantity <= 0) {
      setLocalError(
        "Enter a positive whole-unit quantity. The manifest records full cartons and loose units separately using saved SPQ.",
      );
      return;
    }
    setPallets((current) =>
      current.map((pallet) => {
        if (pallet.clientKey !== clientKey) return pallet;
        const existing = pallet.contents.find(
          (content) => content.sourceRowId === sourceRowId,
        );
        const contents = existing
          ? pallet.contents.map((content) =>
              content.sourceRowId === sourceRowId
                ? { ...content, quantity: content.quantity + quantity }
                : content,
            )
          : [...pallet.contents, { sourceRowId, quantity }];
        return { ...pallet, contents, locationVerified: false };
      }),
    );
    setSaved(false);
    setPhysicalContentsConfirmed(false);
    setLocalError("");
  }
  function savePlan() {
    const parsedCounts = rows.map((row) => ({
      sourceRowId: row.sourceRowId,
      countedQuantity: Number(counts[row.sourceRowId]),
      varianceResolutionNote: varianceNotes[row.sourceRowId]?.trim() ?? "",
    }));
    if (
      rows.some(
        (row) =>
          counts[row.sourceRowId] === "" ||
          counts[row.sourceRowId] === undefined,
      ) ||
      parsedCounts.some(
        (count) =>
          !Number.isSafeInteger(count.countedQuantity) ||
          count.countedQuantity < 0,
      )
    ) {
      setLocalError(
        "Enter a non-negative whole physical count for every resolved opening balance.",
      );
      return;
    }
    if (!countAttested) {
      setLocalError(
        "Confirm that the counts are physical counts of the stock present at the selected locations.",
      );
      return;
    }
    startTransition(async () => {
      const result = await saveOpeningPalletPlan({
        batchId,
        counts: parsedCounts,
        pallets: mode === "counts" ? [] : pallets.map(({ clientKey, locationId, contents }) => ({
          clientKey,
          locationId,
          contents,
        })),
      });
      if (!result.ok) {
      setLocalError(userFacingError(result.error, "The pallet plan could not be saved. Review the entries and try again."));
        return;
      }
      setPallets(result.pallets);
      setSaved(true);
      setLocalError("");
      await load();
      setSaved(true);
    });
  }
  function verify(clientKey: string) {
    startTransition(async () => {
      const result = await verifyOpeningPalletScan(
        batchId,
        clientKey,
        scanPallet[clientKey] ?? "",
        scanLocation[clientKey] ?? "",
      );
      if (!result.ok) {
      setLocalError(userFacingError(result.error, "Pallet verification did not complete. Scan the pallet again or try another label."));
        return;
      }
      setPallets((current) =>
        current.map((pallet) =>
          pallet.clientKey === clientKey
            ? { ...pallet, locationVerified: true }
            : pallet,
        ),
      );
      setLocalError("");
    });
  }
  function addFromRow(clientKey: string, sourceRowId: string) {
    const input = document.getElementById(
      `allocation-${clientKey}-${sourceRowId}`,
    ) as HTMLInputElement | null;
    addAllocation(clientKey, sourceRowId, Number(input?.value ?? ""));
  }

  return (
    <section
      className="space-y-4 rounded-xl border border-outline-variant/50 bg-surface-white p-4 sm:p-6"
      aria-labelledby="palletize-title"
    >
      <header>
        <h2
          id="palletize-title"
          className="font-heading text-title-md font-semibold"
        >
          {mode === "counts" ? "Confirm opening counts" : "Build pallets"}
        </h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          {mode === "counts"
            ? "Confirm the stock physically present at each mapped location. Pallets can be built after migration."
            : "Choose an exact storage position, add its item and lot quantities, then verify the generated Pallet ID and location."}
        </p>
      </header>
      {localError && (
        <p
          role="alert"
          className="rounded-lg border border-error/40 p-3 font-body text-body-sm"
        >
          {localError}
        </p>
      )}
      {unresolved.length > 0 && (
        <section className="rounded-lg border border-warning/40 p-3">
          <h3 className="font-heading text-title-sm font-semibold">
            Opening rows needing review
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {unresolved.map((row) => (
              <li key={row.sourceRowId} className="font-body text-body-sm">
                {row.sheetName} · row {row.sourceRowNumber}: {row.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
      {rows.length > 0 ? (
        <div className="space-y-2">
          <h3 className="font-heading text-title-sm font-semibold">
            {mode === "counts" ? "Opening stock counts" : "Items at this position"}
          </h3>
          <p className="font-body text-body-sm text-text-grey">
            One count attestation covers every listed item, lot, and source
            location. {mode === "counts" ? "The count and its mapped position are saved with migration." : "Search the rows below and assign quantities to a physical pallet."}
          </p>
          {rows.map((row) => {
            const assigned = assignedBySource.get(row.sourceRowId) ?? 0;
            return (
              <details
                key={row.sourceRowId}
                className="rounded-lg border border-outline-variant p-3"
              >
                <summary className="cursor-pointer font-label text-label font-semibold">
                  {row.itemCode} · lot {row.lotNumber} ·{" "}
                  {row.sourceLocationLabel} · source row {row.sourceRowNumber}
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <p className="font-body text-body-sm">
                    {row.organizationName} · {row.flowType.toUpperCase()} ·{" "}
                    {row.itemName}
                    <br />
                    Book: {row.bookQuantity} {row.uom} · SPQ {row.spqSnapshot} ·
                    cutoff {row.cutoffDate}
                  </p>
                  {mode === "counts" ? <label className="font-label text-label">
                    Physical count ({row.uom})
                    <input
                      inputMode="numeric"
                      type="number"
                      min="0"
                      step="1"
                      aria-label={`Physical count for ${row.itemCode}, lot ${row.lotNumber}, source row ${row.sourceRowNumber}`}
                      value={counts[row.sourceRowId] ?? ""}
                      onChange={(event) => {
                        setCounts((current) => ({
                          ...current,
                          [row.sourceRowId]: event.target.value,
                        }));
                        setVarianceNotes((current) => ({
                          ...current,
                          [row.sourceRowId]: "",
                        }));
                        setCountAttested(false);
                        setSaved(false);
                      }}
                      className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
                    />
                  </label> : <p className="font-body text-body-sm">Confirmed physical count: <strong>{row.countedQuantity ?? "Not recorded"} {row.uom}</strong></p>}
                  {mode === "counts" && counts[row.sourceRowId] !== "" &&
                    Number(counts[row.sourceRowId]) !== row.bookQuantity && (
                      <label className="font-label text-label sm:col-span-2">
                        Variance reason (required before approval)
                        <textarea
                          aria-label={`Reason for count variance on ${row.itemCode} lot ${row.lotNumber}, source row ${row.sourceRowNumber}`}
                          value={varianceNotes[row.sourceRowId] ?? ""}
                          onChange={(event) => {
                            setVarianceNotes((current) => ({
                              ...current,
                              [row.sourceRowId]: event.target.value,
                            }));
                            setSaved(false);
                          }}
                          maxLength={1200}
                          rows={2}
                          className="mt-1 w-full rounded-lg border border-outline px-3 py-2"
                        />
                      </label>
                    )}
                </div>
                <p className="mt-2 font-body text-body-sm" aria-live="polite">
            {mode === "builder" && <>Assigned to manifests: {assigned}; unassigned physical quantity: {Math.max(0, Number(counts[row.sourceRowId] || 0) - assigned)}.</>}
                </p>
              </details>
            );
          })}
        </div>
      ) : (
        <p className="rounded-lg border border-outline-variant p-3 font-body text-body-sm">
          {mode === "builder"
            ? "No opening quantities remain pending at this position."
            : "No opening rows are ready to count. Resolve the item, lot, owner, and storage location facts in the source mapping."}
        </p>
      )}
      {mode === "counts" && rows.length > 0 && (
        <label className="flex min-h-11 items-center gap-3 font-body text-body-sm">
          <input
            type="checkbox"
            checked={countAttested}
            onChange={(event) => {
              setCountAttested(event.target.checked);
              setSaved(false);
            }}
            className="h-5 w-5"
          />
          I confirm all listed item, lot, and location counts are physical
          counts.
        </label>
      )}
      {mode === "builder" && pallets.length > 0 && (
        <label className="flex min-h-12 items-start gap-3 rounded-lg border border-outline-variant p-3 font-body text-body-sm">
          <input
            type="checkbox"
            checked={physicalContentsConfirmed}
            onChange={(event) => setPhysicalContentsConfirmed(event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0"
          />
          <span>I confirm the listed item and lot quantities are physically on these pallets at the selected positions.</span>
        </label>
      )}
      {mode === "builder" && <section className="space-y-2 rounded-lg border border-outline-variant p-3">
        <h3 className="font-heading text-title-sm font-semibold">
          Physical pallet manifests
        </h3>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="flex-1 font-label text-label">
            Storage location
            <select
              aria-label="Storage location for new physical pallet"
              value={newLocation}
              onChange={(event) => setNewLocation(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
            >
              <option value="">Choose active storage location</option>
              {locations
                .filter(
                  (location) =>
                    !pallets.some((other) => other.locationId === location.id) &&
                    rows.some((row) => row.sourceLocationId === location.id),
                )
                .map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.zone} · {location.label}
                    {location.maxCbmCapacity
                      ? ` · ${location.maxCbmCapacity} CBM`
                      : ""}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            onClick={addPallet}
            className="min-h-11 self-end rounded-lg border border-outline px-4 font-label text-label font-semibold"
          >
            Add physical pallet
          </button>
        </div>
        {pallets.map((pallet, index) => (
          <article
            key={pallet.clientKey}
            className="space-y-3 rounded-lg border border-outline-variant p-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-label text-label font-semibold">
                  Pallet {index + 1} · {pallet.issuedPalletId}
                </h4>
                <p className="font-body text-body-sm">
                  Source-linked manifest · {pallet.status} ·{" "}
                  {pallet.locationVerified
                    ? "location verified"
                    : "verification required"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removePallet(pallet.clientKey)}
                className="min-h-11 rounded-lg border border-outline px-3 font-label text-label font-semibold"
              >
                Remove pallet
              </button>
            </div>
            <label className="font-label text-label">
              Pallet location
              <select
                aria-label={`Pallet ${index + 1} location`}
                value={pallet.locationId}
                onChange={(event) =>
                  setPalletLocation(pallet.clientKey, event.target.value)
                }
                className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
              >
                <option value="">Choose active storage location</option>
                {locations
                  .filter(
                    (location) =>
                      !pallets.some(
                        (other) =>
                          other.clientKey !== pallet.clientKey &&
                          other.locationId === location.id,
                      ),
                  )
                  .map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.zone} · {location.label}
                    </option>
                  ))}
              </select>
            </label>
            {saved && pallet.issuedPalletId !== "Pending ID" && (
              <div
                className="migration-print-label inline-flex flex-col items-center gap-2 rounded-lg border border-outline-variant bg-white p-3"
                data-print-target={
                  printClientKey === pallet.clientKey ? "true" : undefined
                }
              >
                <QRCode
                  value={pallet.issuedPalletId}
                  size={144}
                  aria-label={`ID-only QR code for Pallet ${pallet.issuedPalletId}`}
                />
                <p className="font-mono text-body-sm font-semibold">
                  {pallet.issuedPalletId}
                </p>
                <button
                  type="button"
                  onClick={() => setPrintClientKey(pallet.clientKey)}
                  className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold print-hide"
                >
                  Print pallet QR
                </button>
              </div>
            )}
            <label className="block font-label text-label">
              Search items at {locations.find((location) => location.id === pallet.locationId)?.label ?? "this position"}
              <input
                type="search"
                value={itemSearch}
                onChange={(event) => setItemSearch(event.target.value)}
                placeholder="Item code or lot number"
                className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-surface-white px-3"
              />
            </label>
            <div className="space-y-2">
              {rows.filter((row) => row.sourceLocationId === pallet.locationId && `${row.itemCode} ${row.itemName} ${row.lotNumber}`.toLowerCase().includes(itemSearch.trim().toLowerCase())).map((row) => (
                <div
                  key={row.sourceRowId}
                  className="grid gap-2 rounded-md bg-surface-grey p-2 sm:grid-cols-[1fr_8rem_auto]"
                >
                  <label className="font-label text-label">
                    {row.itemCode} · {row.lotNumber}
                    <input
                      id={`allocation-${pallet.clientKey}-${row.sourceRowId}`}
                      type="number"
                      min={1}
                      step={1}
                      aria-label={`Quantity of ${row.itemCode} lot ${row.lotNumber} on pallet ${index + 1}; whole units, SPQ ${row.spqSnapshot}`}
                      className="mt-1 min-h-11 w-full rounded-lg border border-outline bg-surface-white px-3"
                    />
                  </label>
                  <p className="self-center font-body text-body-sm">
                    SPQ {row.spqSnapshot} units/carton
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      addFromRow(pallet.clientKey, row.sourceRowId)
                    }
                    className="min-h-11 self-end rounded-lg border border-outline px-3 font-label text-label font-semibold"
                  >
                    Add to pallet
                  </button>
                </div>
              ))}
            </div>
            {pallet.contents.length > 0 && (
              <ul className="space-y-1">
                {pallet.contents.map((content, contentIndex) => {
                  const row = rows.find(
                    (candidate) =>
                      candidate.sourceRowId === content.sourceRowId,
                  );
                  return (
                    <li
                      key={`${content.sourceRowId}-${contentIndex}`}
                      className="flex items-center justify-between gap-2 font-body text-body-sm"
                    >
                      {row?.itemCode} · {row?.lotNumber}: {content.quantity}{" "}
                      {row?.uom} (
                      {Math.floor(content.quantity / (row?.spqSnapshot ?? 1))}{" "}
                      full cartons +{" "}
                      {content.quantity % (row?.spqSnapshot ?? 1)} loose units)
                      <button
                        type="button"
                        onClick={() => {
                          setPhysicalContentsConfirmed(false);
                          setPallets((current) =>
                            current.map((value) =>
                              value.clientKey === pallet.clientKey
                                ? {
                                    ...value,
                                    contents: value.contents.filter(
                                      (_, i) => i !== contentIndex,
                                    ),
                                    locationVerified: false,
                                  }
                                : value,
                            ),
                          );
                          setSaved(false);
                        }}
                        className="min-h-11 px-2 font-label text-label text-brand-blue"
                      >
                        Remove allocation
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="font-label text-label">
                Scan or enter Pallet ID
                <input
                  aria-label={`Scan or enter Pallet ID for pallet ${index + 1}`}
                  value={scanPallet[pallet.clientKey] ?? ""}
                  onChange={(event) =>
                    setScanPallet((current) => ({
                      ...current,
                      [pallet.clientKey]: event.target.value,
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
                />
              </label>
              <label className="font-label text-label">
                Scan or enter location
                <input
                  aria-label={`Scan or enter location for pallet ${index + 1}`}
                  value={scanLocation[pallet.clientKey] ?? ""}
                  onChange={(event) =>
                    setScanLocation((current) => ({
                      ...current,
                      [pallet.clientKey]: event.target.value,
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-lg border border-outline px-3"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setScanningFor((current) => ({
                    ...current,
                    [pallet.clientKey]:
                      current[pallet.clientKey] === "pallet" ? null : "pallet",
                  }))
                }
                className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold"
              >
                Scan Pallet ID
              </button>
              <button
                type="button"
                onClick={() =>
                  setScanningFor((current) => ({
                    ...current,
                    [pallet.clientKey]:
                      current[pallet.clientKey] === "location"
                        ? null
                        : "location",
                  }))
                }
                className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold"
              >
                Scan location
              </button>
              {scanningFor[pallet.clientKey] && (
                <div className="w-full rounded-lg border border-outline-variant p-2">
                  <p className="mb-2 font-body text-body-sm">
                    Scan the{" "}
                    {scanningFor[pallet.clientKey] === "pallet"
                      ? "ID-only pallet label"
                      : "location label"}
                    .
                  </p>
                  <MobileQRScanner
                    onScan={(payload) => {
                      const target = scanningFor[pallet.clientKey];
                      if (target === "pallet")
                        setScanPallet((current) => ({
                          ...current,
                          [pallet.clientKey]: payload,
                        }));
                      if (target === "location")
                        setScanLocation((current) => ({
                          ...current,
                          [pallet.clientKey]: payload,
                        }));
                      setScanningFor((current) => ({
                        ...current,
                        [pallet.clientKey]: null,
                      }));
                    }}
                  />
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => verify(pallet.clientKey)}
              disabled={
                pending ||
                !saved ||
                !pallet.issuedPalletId ||
                pallet.issuedPalletId === "Pending ID"
              }
              className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold disabled:opacity-50"
            >
              Verify Pallet ID and location
            </button>
          </article>
        ))}
      </section>}
      {mode === "builder" && <section
        className="rounded-lg border border-outline-variant p-3"
        aria-live="polite"
      >
        <h3 className="font-heading text-title-sm font-semibold">
          Reconciliation
        </h3>
        {rows.map((row) => {
          const counted =
            counts[row.sourceRowId] === "" ||
            counts[row.sourceRowId] === undefined
              ? null
              : Number(counts[row.sourceRowId]);
          const assigned = assignedBySource.get(row.sourceRowId) ?? 0;
          return (
            <p key={row.sourceRowId} className="mt-1 font-body text-body-sm">
              {row.itemCode} · {row.lotNumber}: book {row.bookQuantity};
              physical {counted ?? "not counted"}; palletized {assigned};
              difference{" "}
              {counted === null ? "not counted" : counted - row.bookQuantity};{" "}
              {counted === assigned
                ? "allocation complete"
                : "allocation incomplete"}
              .
            </p>
          );
        })}
        {unresolved.length > 0 && (
          <p className="mt-2 font-body text-body-sm">
            {unresolved.length} unresolved source row(s) block approval.
          </p>
        )}
        {pallets.some((pallet) => !pallet.locationVerified) && (
          <p className="mt-2 font-body text-body-sm">
            Every pallet requires a matching Pallet ID and location
            verification.
          </p>
        )}
      </section>}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold"
        >
          {mode === "counts" ? "Back to setup" : "Back to migration"}
        </button>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={savePlan}
            disabled={pending || rows.length === 0}
            className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold disabled:opacity-50"
          >
            {pending ? "Saving…" : mode === "counts" ? "Save physical counts" : "Save pallet plan"}
          </button>
          <button
            type="button"
            onClick={() => onContinue(mode === "builder" ? physicalContentsConfirmed : undefined)}
            disabled={!saved || !complete || pending || externalPending}
            className="min-h-12 rounded-lg bg-brand-blue px-5 font-label text-label font-semibold text-white disabled:opacity-50"
          >
            {mode === "counts" ? "Continue to confirmation" : "Build confirmed pallets"}
          </button>
        </div>
      </div>
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .migration-print-label[data-print-target="true"],
          .migration-print-label[data-print-target="true"] * {
            visibility: visible !important;
          }
          .migration-print-label[data-print-target="true"] {
            position: fixed !important;
            inset: 24px auto auto 24px !important;
            display: inline-flex !important;
            border: 0 !important;
            padding: 0 !important;
          }
        }
      `}</style>
    </section>
  );
}
