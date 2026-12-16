"use client";

// Party create and edit form.
// Accessible, touch-target–compliant (office minimum 44px), no glassmorphism
// on any input surface.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §5
//   specs/00-steering/ui-ux-design-plan.md §2, §3, §9, §11

import { useActionState, useState, useMemo } from "react";
import Link from "next/link";
import { EnrollmentFormFeedback } from "@/components/ui/EnrollmentFormFeedback";
import { useFormDraft } from "@/lib/enrollment/use-form-draft";
import type { PartyFormState } from "../_actions";
import type { PartyDetail } from "@/lib/db/queries/parties";
import { computeNextPartyCode } from "@/lib/db/queries/parties";
import { PhoneInputField } from "@/components/global/PhoneInputField";

const PARTY_ROLES = [
  { value: "supplier", label: "Supplier", description: "Trading inbound source / procurement relationship" },
  { value: "customer", label: "Customer", description: "Direct commercial buyer (VMI or Trading)" },
  { value: "end_customer", label: "End Customer", description: "Outbound delivery recipient" },
  { value: "internal_supplies", label: "Internal Supplies", description: "Internal warehouse use" },
] as const;

const FLOW_RELATIONSHIPS = [
  { value: "vmi_customer", label: "VMI Customer", description: "Customer relationship for VMI-owned inventory" },
  { value: "trading_customer", label: "Trading Customer", description: "Direct buyer of Trading inventory" },
  { value: "trading_supplier", label: "Trading Supplier", description: "Inbound source for Trading inventory" },
] as const;

export const RBE_OPTIONS = [
  { value: "EE", label: "EE (Ecozone Enterprise)" },
  { value: "ELSE", label: "ELSE (Ecozone Logistics Services Enterprise)" },
  { value: "ETC", label: "ETC (Ecozone Tourism / IT / Other Enterprise)" },
] as const;

type PartyFormAction = (
  prevState: PartyFormState,
  formData: FormData,
) => Promise<PartyFormState>;

interface PartyFormProps {
  action: PartyFormAction;
  party?: PartyDetail;
  initialCode?: string;
  existingCodes?: string[];
  cancelHref: string;
}

export function PartyForm({ action, party, initialCode, existingCodes = [], cancelHref }: PartyFormProps) {
  const [state, formAction, isPending] = useActionState(action, {});
  const draft = useFormDraft();

  const isEdit = !!party;
  const [isActive, setIsActive] = useState(party?.isActive ?? true);
  // Selected business roles state - empty by default for new organizations
  const [selectedRoles, setSelectedRoles] = useState<string[]>(() => {
    if (party && party.roles.length > 0) {
      return party.roles.map((r) => r.role);
    }
    return [];
  });
  const [selectedFlowRelationships, setSelectedFlowRelationships] = useState<string[]>(() =>
    party?.flowRelationships.filter((relationship) => relationship.isActive).map((relationship) => relationship.relationship) ?? [],
  );

  // Parse existing RBE and clean notes
  const initialRbe = useMemo(() => {
    if (party?.rbeClassifications?.length) return party.rbeClassifications;
    if (!party?.notes) return [];
    const match = party.notes.match(/^\[RBE:\s*([^\]]+)\]/i);
    if (!match) return [];
    return match[1]
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => ["EE", "ELSE", "ETC"].includes(s));
  }, [party?.notes, party?.rbeClassifications]);

  const [selectedRbe, setSelectedRbe] = useState<string[]>(initialRbe);

  const initialCleanNotes = useMemo(() => {
    if (!party?.notes) return "";
    return party.notes.replace(/^\[RBE:\s*[^\]]+\]\s*\n?/i, "").trim();
  }, [party?.notes]);

  // Dynamic suggested serialized code based on the selected roles and existing party codes
  const suggestedCode = useMemo(() => {
    return computeNextPartyCode(selectedRoles, existingCodes);
  }, [selectedRoles, existingCodes]);

  // Code input state
  const [codeValue, setCodeValue] = useState<string>(party?.code ?? initialCode ?? "");

  const handleRoleToggle = (roleVal: string, isChecked: boolean) => {
    if (!isChecked) {
      setSelectedFlowRelationships((current) => current.filter((relationship) =>
        roleVal === "customer" ? !["vmi_customer", "trading_customer"].includes(relationship) :
          roleVal === "supplier" ? relationship !== "trading_supplier" : true));
    }
    if (roleVal === "customer" && !isChecked) {
      setSelectedRbe([]);
    }
    setSelectedRoles((prev) => {
      if (isChecked) {
        return prev.includes(roleVal) ? prev : [...prev, roleVal];
      } else {
        return prev.filter((r) => r !== roleVal);
      }
    });
  };

  const fieldError = (name: string) =>
    state.fieldErrors?.[name] ? (
      <p
        id={`${name}-error`}
        role="alert"
        className="mt-1 font-body text-xs text-brand-red"
      >
        {state.fieldErrors[name]}
      </p>
    ) : null;

  const inputClass = (name: string) =>
    `mt-1 block min-h-11 w-full rounded-xl border ${
      state.fieldErrors?.[name]
        ? "border-brand-red"
        : "border-outline-variant/30"
    } bg-surface-white px-3.5 font-body text-sm leading-5 text-on-surface placeholder:text-status-neutral focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20`;

  const ariaProps = (name: string) =>
    state.fieldErrors?.[name]
      ? { "aria-invalid": true as const, "aria-describedby": `${name}-error` }
      : {};

  return (
    <form action={formAction} noValidate>
      {/* Hidden fields for edit mode */}
      {isEdit && (
        <>
          <input type="hidden" name="id" value={party.id} />
          <input
            type="hidden"
            name="updatedAt"
            value={party.updatedAt.toISOString()}
          />
        </>
      )}

      {/* Global error / conflict message */}
      <EnrollmentFormFeedback error={state.error} fieldErrors={state.fieldErrors} pending={isPending} />

      <div className="grid gap-5 md:grid-cols-2">
        {/* Business roles (available in both create and edit mode) */}
        <div className="md:col-span-2">
          <fieldset>
            <legend className="font-body text-sm font-semibold text-on-surface">
              Business Roles
            </legend>
            <div className="mt-2 flex flex-wrap gap-4">
              {PARTY_ROLES.map(({ value, label, description }) => (
                <label
                  key={value}
                  className="flex min-h-11 cursor-pointer items-center gap-2 font-body text-sm text-on-surface"
                >
                  <input
                    type="checkbox"
                    name="roles"
                    value={value}
                    checked={selectedRoles.includes(value)}
                    onChange={(e) => handleRoleToggle(value, e.target.checked)}
                    className="h-4 w-4 rounded border-outline-variant/30 text-brand-navy focus:ring-2 focus:ring-brand-navy"
                  />
                  <span>
                    <span className="block">{label}</span>
                    <span className="block text-xs font-normal text-on-surface-variant">{description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="md:col-span-2 rounded-xl border border-outline-variant/30 bg-surface-light-grey/30 p-4">
          <fieldset>
            <legend className="font-body text-sm font-semibold text-on-surface">
              Operational Relationships
            </legend>
            <p className="mt-1 font-body text-xs text-text-grey">
              These relationships control the labels and eligible workflow dropdowns. One organization may have more than one.
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              {FLOW_RELATIONSHIPS.map(({ value, label, description }) => {
                const requiresCustomer = value === "vmi_customer" || value === "trading_customer";
                const enabled = selectedRoles.includes(requiresCustomer ? "customer" : "supplier");
                return (
                  <label key={value} className={`flex gap-2 rounded-lg border p-3 font-body text-sm ${enabled ? "cursor-pointer border-outline-variant/40 bg-white" : "cursor-not-allowed border-outline-variant/20 bg-slate-50 text-slate-400"}`}>
                    <input
                      type="checkbox"
                      name="flowRelationships"
                      value={value}
                      checked={selectedFlowRelationships.includes(value)}
                      disabled={!enabled}
                      onChange={(event) => setSelectedFlowRelationships((current) => event.target.checked ? [...current, value] : current.filter((item) => item !== value))}
                      className="mt-0.5 h-4 w-4 rounded border-outline-variant/30 text-brand-navy focus:ring-2 focus:ring-brand-navy"
                    />
                    <span>
                      <span className="block font-semibold">{label}</span>
                      <span className="block text-xs text-text-grey">{description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>

        {/* Customer RBE (Registered Business Enterprise) Classification */}
        {selectedRoles.includes("customer") && (
          <div className="md:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
            <fieldset id="rbe" aria-describedby={state.fieldErrors?.rbe ? "rbe-error" : undefined}>
              <legend className="font-label text-label font-bold text-emerald-900 flex items-center gap-2">
                <span>Customer PEZA / RBE Classification</span>
                <span className="text-xs font-normal text-emerald-700">(Select applicable — max 3)</span>
              </legend>
              <div className="mt-2.5 flex flex-wrap gap-4">
                {RBE_OPTIONS.map(({ value, label }) => (
                  <label
                    key={value}
                    className="flex min-h-11 cursor-pointer items-center gap-2 font-body text-body-sm text-emerald-950 font-medium"
                  >
                    <input
                      type="checkbox"
                      name="rbe"
                      value={value}
                      checked={selectedRbe.includes(value)}
                      disabled={!selectedRbe.includes(value) && selectedRbe.length >= 3}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSelectedRbe((prev) =>
                          checked
                            ? prev.includes(value)
                              ? prev
                              : [...prev, value]
                            : prev.filter((v) => v !== value)
                        );
                      }}
                      className="h-4 w-4 rounded border-emerald-300 text-brand-navy focus:ring-2 focus:ring-brand-navy"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              {fieldError("rbe")}
            </fieldset>
          </div>
        )}

        {/* Code */}
        <div>
          <label
            htmlFor="code"
            className="block font-label text-label text-on-surface"
          >
            Organization Code{" "}
            <span aria-hidden="true" className="text-brand-red">
              *
            </span>
          </label>
          <input
            id="code"
            name="code"
            type="text"
            required
            maxLength={50}
            value={codeValue}
            onChange={(e) => setCodeValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab" && !e.shiftKey && !codeValue.trim() && suggestedCode) {
                setCodeValue(suggestedCode);
              }
            }}
            placeholder={isEdit ? "e.g. SUPPLIER-001" : suggestedCode ? `e.g. ${suggestedCode}` : "e.g. ORG-001"}
            className={inputClass("code")}
            {...ariaProps("code")}
          />
          {fieldError("code")}
        </div>

        {/* Name */}
        <div>
          <label
            htmlFor="name"
            className="block font-label text-label text-on-surface"
          >
            Organization Name{" "}
            <span aria-hidden="true" className="text-brand-red">
              *
            </span>
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            maxLength={255}
            {...draft.bind("name", party?.name ?? "")}
            placeholder="e.g. Acme Supplies Ltd."
            className={inputClass("name")}
            {...ariaProps("name")}
          />
          {fieldError("name")}
        </div>

        {/* Contact Person */}
        <div>
          <label
            htmlFor="contactPerson"
            className="block font-label text-label text-on-surface"
          >
            Contact Person
          </label>
          <input
            id="contactPerson"
            name="contactPerson"
            type="text"
            maxLength={255}
            {...draft.bind("contactPerson", party?.contactPerson ?? "")}
            className={inputClass("contactPerson")}
            {...ariaProps("contactPerson")}
          />
          {fieldError("contactPerson")}
        </div>

        {/* Email */}
        <div>
          <label
            htmlFor="email"
            className="block font-label text-label text-on-surface"
          >
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            maxLength={255}
            {...draft.bind("email", party?.email ?? "")}
            placeholder="contact@example.com"
            className={inputClass("email")}
            {...ariaProps("email")}
          />
          {fieldError("email")}
        </div>

        {/* Phone */}
        <div>
          <label
            htmlFor="phone"
            className="block font-label text-label text-on-surface mb-1"
          >
            Contact Phone Number
          </label>
          <PhoneInputField
            id="phone"
            name="phone"
            defaultValue={party?.phone ?? ""}
            placeholder="e.g. 917 123 4567"
          />
        </div>

        {/* Tax ID */}
        <div>
          <label
            htmlFor="taxId"
            className="block font-label text-label text-on-surface"
          >
            Tax ID / TIN
          </label>
          <input
            id="taxId"
            name="taxId"
            type="text"
            maxLength={50}
            {...draft.bind("taxId", party?.taxId ?? "")}
            className={inputClass("taxId")}
            {...ariaProps("taxId")}
          />
          {fieldError("taxId")}
        </div>

        {/* Address */}
        <div className="md:col-span-2">
          <label
            htmlFor="address1"
            className="block font-label text-label text-on-surface"
          >
            Address Line 1
          </label>
          <textarea
            id="address1"
            name="address1"
            rows={2}
            {...draft.bind("address1", party?.address1 ?? "")}
            className={inputClass("address1")}
            {...ariaProps("address1")}
          />
          {fieldError("address1")}
        </div>

        <div className="md:col-span-2">
          <label
            htmlFor="address2"
            className="block font-label text-label text-on-surface"
          >
            Address Line 2
          </label>
          <textarea
            id="address2"
            name="address2"
            rows={2}
            {...draft.bind("address2", party?.address2 ?? "")}
            className={inputClass("address2")}
            {...ariaProps("address2")}
          />
          {fieldError("address2")}
        </div>

        <div>
          <label
            htmlFor="paymentTerms"
            className="block font-label text-label text-on-surface"
          >
            Payment Terms
          </label>
          <input
            id="paymentTerms"
            name="paymentTerms"
            type="text"
            maxLength={100}
            {...draft.bind("paymentTerms", party?.paymentTerms ?? "")}
            placeholder="e.g. Net 30"
            className={inputClass("paymentTerms")}
            {...ariaProps("paymentTerms")}
          />
          {fieldError("paymentTerms")}
        </div>

        {/* Notes */}
        <div className="md:col-span-2">
          <label
            htmlFor="notes"
            className="block font-label text-label text-on-surface"
          >
            Notes
          </label>
          <textarea
            id="notes"
            name="notes"
            rows={3}
            {...draft.bind("notes", initialCleanNotes)}
            className={inputClass("notes")}
          />
        </div>

        {/* Active status */}
        <div className="flex items-center gap-3">
          <input
            id="isActive"

            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            className="h-5 w-5 rounded-md border-slate-300 text-brand-navy focus:ring-2 focus:ring-brand-navy/20"
          />
          <label
            htmlFor="isActive"
            className="font-body text-sm font-semibold text-on-surface"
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

      {/* Form actions */}
      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <Link
          href={cancelHref}
          className="flex min-h-11 items-center justify-center rounded-xl bg-brand-navy px-5 font-body text-sm font-semibold text-surface-white hover:opacity-90 active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-red"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isPending}
          className="flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 font-body text-sm font-semibold text-surface-white hover:bg-primary-hover active:scale-[0.97] focus:outline-hidden focus:ring-2 focus:ring-brand-navy disabled:opacity-50"
        >
          {isPending
            ? "Saving…"
            : isEdit
              ? "Save Changes"
              : "Create Organization"}
        </button>
      </div>
    </form>
  );
}
