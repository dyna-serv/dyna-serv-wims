"use client";

// Location create/edit form with client-side label preview.
// The label is always server-computed (never trusted from the client),
// but we show a preview to confirm before submit.
//
// Format: Rack + Level + "-" + Position (e.g. "A1-01")
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §6a
//   lib/enrollment/location-schema.ts — generateLocationLabel, parseLocationInput

import { useActionState, useState } from "react";
import Link from "next/link";
import { EnrollmentFormFeedback } from "@/components/ui/EnrollmentFormFeedback";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { locationEditVersion } from "@/lib/enrollment/location-version";
import type { LocationFormState } from "../_actions";
import type { LocationDetail } from "@/lib/db/queries/locations";

const LOCATION_TYPES = [
  { value: "receiving_bay", label: "Receiving Bay" },
  { value: "inspection", label: "Inspection" },
  { value: "storage", label: "Storage" },
  { value: "picking", label: "Picking" },
  { value: "dispatch", label: "Dispatch" },
] as const;

const ZONES = [
  { value: "storage", label: "Storage" },
  { value: "rcv", label: "RCV" },
  { value: "hold", label: "Hold" },
] as const;

const RACKS = ["A", "B", "C", "D", "E", "F", "G", "H", "I"] as const;
const LEVELS = ["1", "2", "3", "4"] as const;

type LocationFormAction = (
  prevState: LocationFormState,
  formData: FormData,
) => Promise<LocationFormState>;

interface LocationFormProps {
  action: LocationFormAction;
  location?: LocationDetail;
  cancelHref: string;
  capacityManagedByLayout?: boolean;
}

function previewLabel(rack: string, level: string, position: string): string {
  if (!rack || !level || !position) return "";
  return `${rack.trim()}${level.trim()}-${position.trim()}`;
}

function positionOptions(rack: string): string[] {
  const max = rack === "A" ? 30 : 15;
  return Array.from({ length: max }, (_, index) => String(index + 1).padStart(2, "0"));
}

function initialZone(location?: LocationDetail): "storage" | "rcv" | "hold" {
  if (location?.zone === "rcv" || location?.zone === "hold") return location.zone;
  return "storage";
}

export function LocationForm({
  action,
  location,
  cancelHref,
  capacityManagedByLayout = false,
}: LocationFormProps) {
  const [state, formAction, isPending] = useActionState(action, {});
  const isEdit = !!location;
  const [isActive, setIsActive] = useState(location?.isActive ?? true);

  const [zone, setZone] = useState(initialZone(location));
  const [rack, setRack] = useState(location?.rack ?? "");
  const [level, setLevel] = useState(location?.level ?? "");
  const [position, setPosition] = useState(location?.position ?? "");
  const [maxCbmCapacity, setMaxCbmCapacity] = useState(location?.maxCbmCapacity ?? "");
  const [locationType, setLocationType] = useState(location?.locationType ?? "storage");
  const isStorage = zone === "storage";
  const positions = positionOptions(rack);

  const labelPreview = previewLabel(rack, level, position);

  const fieldError = (name: string) =>
    state.fieldErrors?.[name] ? (
      <p
        id={`${name}-error`}
        role="alert"
        className="mt-1 font-body text-body-sm text-brand-red"
      >
        {state.fieldErrors[name]}
      </p>
    ) : null;

  const inputClass = (name: string) =>
    `mt-1 block w-full rounded border ${
      state.fieldErrors?.[name]
        ? "border-brand-red"
        : "border-outline-variant/30"
    } ${isStorage ? "bg-surface-white" : "cursor-not-allowed bg-slate-100"} px-3 py-2 font-body text-body-md text-on-surface placeholder:text-status-neutral disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-navy`;

  const ariaProps = (name: string) =>
    state.fieldErrors?.[name]
      ? { "aria-invalid": true as const, "aria-describedby": `${name}-error` }
      : {};

  return (
    <form action={formAction} noValidate onReset={(event) => event.preventDefault()}>
      {isEdit && (
        <>
          <input type="hidden" name="id" value={location.id} />
          {/* Locations use the editable fields as their version token. */}
          <input
            type="hidden"
            name="updatedAt"
            value={locationEditVersion(location)}
          />
        </>
      )}

      <EnrollmentFormFeedback error={state.error} fieldErrors={state.fieldErrors} pending={isPending} />

      <div className="grid gap-4 md:grid-cols-2">
        {/* Zone */}
        <div>
          <label
            htmlFor="zone"
            className="block font-label text-label text-on-surface"
          >
            Zone{" "}
            <span aria-hidden="true" className="text-brand-red">*</span>
          </label>
          <SearchableSelect
            id="zone"
            name="zone"
            required
            value={zone}
            onChange={(event) => {
              const nextZone = event.target.value as "storage" | "rcv" | "hold";
              setZone(nextZone);
              if (nextZone !== "storage") {
                setRack(""); setLevel(""); setPosition(""); setMaxCbmCapacity("");
                if (locationType === "storage") setLocationType(nextZone === "rcv" ? "receiving_bay" : "inspection");
              }
            }}
            className={inputClass("zone")}
            {...ariaProps("zone")}
          >
            {ZONES.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </SearchableSelect>
          {fieldError("zone")}
        </div>

        {/* Location Type */}
        <div>
          <label
            htmlFor="locationType"
            className="block font-label text-label text-on-surface"
          >
            Location Type{" "}
            <span aria-hidden="true" className="text-brand-red">*</span>
          </label>
          <SearchableSelect
            id="locationType"
            name="locationType"
            value={locationType}
            onChange={(event) => {
              setLocationType(event.target.value);
            }}
            className="mt-1 block min-h-11 w-full rounded border border-outline-variant/30 bg-surface-white px-3 py-2 font-body text-body-md text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
            {...ariaProps("locationType")}
          >
            {LOCATION_TYPES.map(({ value, label }) => (
              <option key={value} value={value} disabled={!isStorage && value === "storage"}>
                {label}
              </option>
            ))}
          </SearchableSelect>
          {fieldError("locationType")}
        </div>

        {/* Rack */}
        <div>
          <label
            htmlFor="rack"
            className="block font-label text-label text-on-surface"
          >
            Rack{" "}
            {isStorage && <span aria-hidden="true" className="text-brand-red">*</span>}
          </label>
          <SearchableSelect
            id="rack"
            name="rack"
            required={isStorage}
            disabled={!isStorage}
            value={rack}
            onChange={(e) => {
              const nextRack = e.target.value;
              setRack(nextRack);
              if (Number(position) > (nextRack === "A" ? 30 : 15)) setPosition("");
            }}
            className={inputClass("rack")}
            {...ariaProps("rack")}
          >
            <option value="">Select rack</option>
            {RACKS.map((value) => <option key={value} value={value}>Rack {value}</option>)}
          </SearchableSelect>
          {fieldError("rack")}
        </div>

        {/* Level */}
        <div>
          <label
            htmlFor="level"
            className="block font-label text-label text-on-surface"
          >
            Level{" "}
            {isStorage && <span aria-hidden="true" className="text-brand-red">*</span>}
          </label>
          <SearchableSelect
            id="level"
            name="level"
            required={isStorage}
            disabled={!isStorage}
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className={inputClass("level")}
            {...ariaProps("level")}
          >
            <option value="">Select level</option>
            {LEVELS.map((value) => <option key={value} value={value}>Level {value}</option>)}
          </SearchableSelect>
          {fieldError("level")}
        </div>

        {/* Position */}
        <div>
          <label
            htmlFor="position"
            className="block font-label text-label text-on-surface"
          >
            Position{" "}
            {isStorage && <span aria-hidden="true" className="text-brand-red">*</span>}
          </label>
          <SearchableSelect
            id="position"
            name="position"
            required={isStorage}
            disabled={!isStorage}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            className={inputClass("position")}
            {...ariaProps("position")}
          >
            <option value="">Select position</option>
            {positions.map((value) => <option key={value} value={value}>Position {value}</option>)}
          </SearchableSelect>
          {fieldError("position")}
        </div>

        {/* Storage capacity for existing positions is edited through the shared
            Map View capacity editor so Receiving and Dispatch use its guarded
            canonical update path. */}
        {capacityManagedByLayout && isStorage && location?.zone === "storage" ? (
          <input type="hidden" name="maxCbmCapacity" value={maxCbmCapacity} />
        ) : <div>
          <label
            htmlFor="maxCbmCapacity"
            className="block font-label text-label text-on-surface"
          >
            Max CBM Capacity{" "}
            {isStorage && <span aria-hidden="true" className="text-brand-red">*</span>}
          </label>
          <input
            id="maxCbmCapacity"
            name="maxCbmCapacity"
            type="number"
            min="0.0001"
            step="0.0001"
            required={isStorage}
            disabled={!isStorage}
            value={maxCbmCapacity}
            onChange={(event) => setMaxCbmCapacity(event.target.value)}
            placeholder="e.g. 10.0000"
            className={inputClass("maxCbmCapacity")}
            {...ariaProps("maxCbmCapacity")}
          />
          {fieldError("maxCbmCapacity")}
        </div>}

        {/* Active */}
        <div className="flex items-center gap-3">
          <input
            id="isActive"

            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            className="h-5 w-5 rounded border-outline-variant/30 text-brand-navy focus:ring-2 focus:ring-brand-navy"
          />
          <label
            htmlFor="isActive"
            className="font-label text-label text-on-surface"
          >
            Active
          </label>
          <input
            type="hidden"
            name="isActive"
            value={isActive ? "true" : "false"}
          />
        </div>
      </div>

      {/* Label preview */}
      <div className="mt-6 rounded border border-outline-variant/30 bg-surface-light-grey px-4 py-3">
        <p className="font-label text-label text-text-grey">
          Generated Location Label{" "}
          <span className="font-body text-body-sm text-text-grey">
            (server-computed, shown for confirmation)
          </span>
        </p>
        {!isStorage ? (
          <p className="mt-1 font-body text-body-md text-status-neutral">
            {zone === "rcv" ? "RCV" : "Hold"} is a tracking-only zone. Rack, level, position, and max CBM are not required.
          </p>
        ) : labelPreview ? (
          <p className="mt-1 font-mono text-mono-md font-bold text-brand-navy">
            {labelPreview}
          </p>
        ) : (
          <p className="mt-1 font-body text-body-md text-status-neutral">
            Enter rack, level, and position above to see the label preview.
          </p>
        )}
        {state.fieldErrors?.label && (
          <p role="alert" className="mt-1 font-body text-body-sm text-brand-red">
            {state.fieldErrors.label}
          </p>
        )}
        {isStorage && (
          <p className="mt-2 font-body text-body-sm text-text-grey">
            Format: Rack + Level + &quot;-&quot; + Position (e.g. rack A, level 1,
            position 01 → <span className="font-mono">A1-01</span>). The server
            always re-computes and re-validates this value at write time.
          </p>
        )}
      </div>

      {/* Form actions */}
      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <Link
          href={cancelHref}
          className="flex h-11 items-center justify-center rounded bg-brand-navy px-6 font-label text-label text-surface-white hover:opacity-90 active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-red"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isPending}
          className="flex h-11 items-center justify-center rounded bg-primary px-6 font-label text-label text-surface-white hover:bg-primary-hover active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-navy disabled:opacity-50"
        >
          {isPending
            ? "Saving…"
            : isEdit
              ? "Save Changes"
              : "Create Location"}
        </button>
      </div>
    </form>
  );
}
