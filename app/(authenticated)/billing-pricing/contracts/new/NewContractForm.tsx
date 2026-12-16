"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useState } from "react";
import Link from "next/link";
import { Save, AlertCircle, Loader2 } from "@/components/ui/icons";

interface Organization {
  id: string;
  name: string;
  code: string;
}

interface NewContractFormProps {
  partiesList: Organization[];
  onSubmitAction: (formData: FormData) => Promise<{ ok: boolean; error?: string } | void>;
}

export function NewContractForm({ partiesList, onSubmitAction }: NewContractFormProps) {
  const [contractType, setContractType] = useState<"vmi_trading" | "vmi" | "trading">("vmi_trading");
  const [billingCycle, setBillingCycle] = useState("weekly_sun_sat");
  const [loaStartDate, setLoaStartDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [loaExpirationDate, setLoaExpirationDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    d.setDate(d.getDate() - 1);
    return d.toISOString().split("T")[0];
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleLoaStartDateChange = (val: string) => {
    setLoaStartDate(val);
    if (val) {
      const d = new Date(val);
      if (!isNaN(d.getTime())) {
        d.setFullYear(d.getFullYear() + 1);
        d.setDate(d.getDate() - 1);
        setLoaExpirationDate(d.toISOString().split("T")[0]);
      }
    }
  };

  const loaDaysRemaining = loaExpirationDate
    ? Math.ceil(
        (new Date(loaExpirationDate).getTime() - new Date().setHours(0, 0, 0, 0)) /
          (1000 * 60 * 60 * 24)
      )
    : null;

  const showVmi = contractType === "vmi" || contractType === "vmi_trading";
  const showTrading = contractType === "trading" || contractType === "vmi_trading";

  // Dynamic section numbering depending on active inventory model / contract type
  const vmiSectionNumber = showVmi ? 2 : null;
  const tradingSectionNumber = showTrading ? (showVmi ? 3 : 2) : null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const formData = new FormData(e.currentTarget);
      const res = await onSubmitAction(formData);
      if (res && !res.ok) {
        setErrorMessage(res.error || "Failed to create contract. Please check all fields.");
      }
    } catch (err: unknown) {
      const errorObj = err as { digest?: string; message?: string };
      if (errorObj?.digest?.startsWith("NEXT_REDIRECT") || errorObj?.message === "NEXT_REDIRECT") {
        throw err;
      }
      setErrorMessage(errorObj?.message || "An unexpected error occurred while saving the contract.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 rounded-card bg-surface-white border border-border-light p-6 shadow-card">
      {errorMessage && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-body-sm text-red-900 shadow-xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="shrink-0 mt-0.5 text-red-600" size={18} />
            <div className="space-y-1">
              <p className="font-bold text-red-950">Contract could not be created</p>
              <p className="text-red-800 leading-relaxed">{errorMessage}</p>
            </div>
          </div>
        </div>
      )}

      {/* Basic Contract Header */}
      <div className="space-y-4">
        <h2 className="font-heading text-heading-sm font-bold text-text-dark border-b border-border-light pb-2">
          1. General Contract Header
        </h2>

        <div>
          <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
            Organization (Customer / Principal) <span className="text-red-500">*</span>
          </label>
          <SearchableSelect
            name="partyId"
            required
            onChange={(e) => {
              const selectedId = e.target.value;
              if (selectedId) {
                const party = partiesList.find((p) => p.id === selectedId);
                if (party?.code.includes("UPI") || party?.name.toLowerCase().includes("vmi")) {
                  setContractType("vmi");
                } else if (party?.name.toLowerCase().includes("trading")) {
                  setContractType("trading");
                } else {
                  setContractType("vmi_trading");
                }
              }
            }}
            className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
          >
            <option value="">Select an Organization...</option>
            {partiesList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </SearchableSelect>
          <p className="mt-1 font-body text-body-xs text-brand-navy">
            Selecting an organization inherits their business roles and default inventory model (VMI / Trading / Supplies).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">Billing Frequency</label>
            <SearchableSelect name="billingFrequency" defaultValue="monthly" className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm">
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="daily">Daily</option>
              <option value="per_ar">Per AR</option>
              <option value="per_transaction">Per Transaction</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Contract Number <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              name="contractNumber"
              required
              placeholder="e.g. DSGC-VMI-2026-001"
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
            />
          </div>

          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Contract Type
            </label>
            <SearchableSelect
              name="contractType"
              value={contractType}
              onChange={(e) => setContractType(e.target.value as "vmi_trading" | "vmi" | "trading")}
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-semibold text-brand-blue"
            >
              <option value="vmi_trading">VMI + Trading (Combined)</option>
              <option value="vmi">VMI Only</option>
              <option value="trading">Trading Only</option>
            </SearchableSelect>
          </div>

          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Billing Cycle <span className="text-red-500">*</span>
            </label>
            <SearchableSelect
              name="billingCycle"
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value)}
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-semibold text-brand-navy"
            >
              <option value="weekly_sun_sat">Weekly (Sunday – Saturday) [Standard]</option>
              <option value="monthly_calendar">Monthly (1st – End of Month)</option>
              <option value="semi_monthly">Bi-Weekly / Semi-Monthly (1st–15th &amp; 16th–End)</option>
              <option value="milestone">Milestone / Transaction-Based</option>
            </SearchableSelect>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Effective Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              name="effectiveDate"
              required
              defaultValue={new Date().toISOString().split("T")[0]}
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
            />
          </div>

          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Expiration Date (Optional)
            </label>
            <input
              type="date"
              name="expirationDate"
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Currency
            </label>
            <SearchableSelect
              name="currency"
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
            >
              <option value="USD">USD ($)</option>
              <option value="PHP">PHP (₱)</option>
            </SearchableSelect>
          </div>

          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Exchange Rate Policy
            </label>
            <SearchableSelect
              name="exchangeRatePolicy"
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
            >
              <option value="monthly_rate">Monthly Locked Rate</option>
              <option value="daily_bsp">Daily BSP Spot Rate</option>
              <option value="fixed_agreement">Fixed Agreement Rate</option>
            </SearchableSelect>
          </div>

          <div>
            <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
              Payment Terms
            </label>
            <input
              type="text"
              name="paymentTerms"
              defaultValue="Net 30"
              className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
            />
          </div>
        </div>

        <div>
          <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
            Warehouses Covered
          </label>
          <input
            type="text"
            name="warehousesCovered"
            defaultValue="Main Warehouse"
            className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
          />
        </div>
      </div>

      {/* Conditional Section A: VMI Terms & Policy Configuration */}
      {showVmi && (
        <div className="space-y-4 pt-4 border-t border-border-light bg-surface-background/30 p-4 rounded-card">
          <div className="flex items-center justify-between border-b border-border-light pb-2">
            <h2 className="font-heading text-heading-sm font-bold text-brand-blue flex items-center">
              {vmiSectionNumber}. VMI Storage Policy &amp; Rate Terms Configuration
            </h2>
            <span className="text-body-xs font-mono font-semibold px-2 py-0.5 bg-brand-blue/10 text-brand-blue rounded">
              VMI Policy Active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Inventory Ownership
              </label>
              <SearchableSelect
                name="vmiOwnership"
                defaultValue="supplier_owned"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
              >
                <option value="supplier_owned">Supplier Owned (VMI Standard)</option>
                <option value="customer_owned">Customer Owned</option>
                <option value="warehouse_owned">Warehouse Owned</option>
              </SearchableSelect>
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Billing Trigger Event
              </label>
              <SearchableSelect
                name="vmiBillingTrigger"
                defaultValue="upon_consumption"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
              >
                <option value="upon_consumption">Upon Consumption / Release</option>
                <option value="upon_receipt">Upon Receipt (WRR)</option>
                <option value="upon_dispatch">Upon Dispatch</option>
                <option value="upon_customer_confirmation">Upon Customer Confirmation</option>
                <option value="monthly_settlement">Monthly Settlement</option>
              </SearchableSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Storage Rate ($ / CBM / Day)
              </label>
              <input
                type="number"
                step="0.0001"
                name="storageRatePerCbmDay"
                defaultValue="0.0500"
                placeholder="0.05"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Handling IN Rate ($ / CBM)
              </label>
              <input
                type="number"
                step="0.0001"
                name="handlingInRatePerCbm"
                defaultValue="2.0000"
                placeholder="2.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Handling OUT Rate ($ / CBM)
              </label>
              <input
                type="number"
                step="0.0001"
                name="handlingOutRatePerCbm"
                defaultValue="2.0000"
                placeholder="2.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>
          </div>

          {/* Compliance Fee: PEZA Compliance, LOA (1-Year Validity) & Customs Surety Bond */}
          <div className="rounded-lg border border-border-medium bg-surface-white/60 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between border-b border-border-light pb-2 gap-2">
              <div>
                <h3 className="font-heading text-body-sm font-bold text-brand-navy">
                  Compliance Fee (PEZA Compliance, LOA &amp; Customs Surety Bond)
                </h3>
                <p className="font-body text-body-xs text-text-grey">
                  Bonded warehouse regulatory permits, Letter of Authority (LOA 1-year cycle), and Customs surety bond fees
                </p>
              </div>
              <div className="flex items-center gap-2">
                {loaDaysRemaining !== null && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      loaDaysRemaining > 60
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : loaDaysRemaining > 0
                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                        : "bg-red-50 text-red-700 border border-red-200"
                    }`}
                  >
                    LOA Validity: {loaDaysRemaining > 0 ? `${loaDaysRemaining} days remaining` : "Expired"}
                  </span>
                )}
                <span className="font-mono text-label-xs font-semibold px-2 py-0.5 bg-brand-navy/10 text-brand-navy rounded">
                  Regulatory Compliance
                </span>
              </div>
            </div>

            {/* LOA Information (1-Year Cycle) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                  PEZA / LOA Permit Number (Optional)
                </label>
                <input
                  type="text"
                  name="loaPermitNumber"
                  placeholder="e.g. LOA-2026-889"
                  className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
                />
              </div>

              <div>
                <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                  LOA Start Date
                </label>
                <input
                  type="date"
                  name="loaStartDate"
                  value={loaStartDate}
                  onChange={(e) => handleLoaStartDateChange(e.target.value)}
                  className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
                />
                <p className="mt-1 font-body text-[10px] text-text-grey">
                  Sets initial 1-year LOA authority term.
                </p>
              </div>

              <div>
                <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                  LOA Expiration Date (1-Year Validity)
                </label>
                <input
                  type="date"
                  name="loaExpirationDate"
                  value={loaExpirationDate}
                  onChange={(e) => setLoaExpirationDate(e.target.value)}
                  className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
                />
                <p className="mt-1 font-body text-[10px] text-text-grey">
                  Auto-calculated 1-year validity (strictly 12 months).
                </p>
              </div>
            </div>

            {/* Fee Rates */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-border-light">
              <div>
                <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                  Monthly LOA Rate ($ / Month)
                </label>
                <input
                  type="number"
                  step="0.01"
                  name="loaMonthlyRate"
                  defaultValue="150.00"
                  placeholder="150.00"
                  className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
                />
              </div>

              <div>
                <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                  Customs Surety Bond ($ / Month)
                </label>
                <input
                  type="number"
                  step="0.01"
                  name="suretyBondMonthlyFee"
                  defaultValue="100.00"
                  placeholder="100.00"
                  className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
                />
              </div>

              <div>
                <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                  Other Compliance Fee ($ / Month)
                </label>
                <input
                  type="number"
                  step="0.01"
                  name="otherComplianceFee"
                  defaultValue="0.00"
                  placeholder="0.00"
                  className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
                />
              </div>
            </div>

            <div className="pt-1">
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Other Compliance Fee Description (Optional)
              </label>
              <input
                type="text"
                name="otherComplianceLabel"
                placeholder="e.g. Special PEZA Environmental &amp; Safety Compliance"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Trucking Admin Fee ($ / Mo)
              </label>
              <input
                type="number"
                step="0.01"
                name="truckingAdminFee"
                defaultValue="50.00"
                placeholder="50.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Manpower Rate (₱ / Hour)
              </label>
              <input
                type="number"
                step="0.01"
                name="manpowerRatePerHour"
                defaultValue="120.00"
                placeholder="120.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Min Stock Level
              </label>
              <input
                type="number"
                name="minStock"
                defaultValue="100"
                placeholder="100"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Max Stock Level
              </label>
              <input
                type="number"
                name="maxStock"
                defaultValue="1000"
                placeholder="1000"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Reorder Point
              </label>
              <input
                type="number"
                name="reorderPoint"
                defaultValue="250"
                placeholder="250"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {/* Conditional Section B: Trading Pricing Policies */}
      {showTrading && (
        <div className="space-y-4 pt-4 border-t border-border-light bg-surface-background/30 p-4 rounded-card">
          <div className="flex items-center justify-between border-b border-border-light pb-2">
            <h2 className="font-heading text-heading-sm font-bold text-brand-blue flex items-center">
              {tradingSectionNumber}. Trading Pricing &amp; Margin Policy Configuration
            </h2>
            <span className="text-body-xs font-mono font-semibold px-2 py-0.5 bg-green-100 text-green-800 rounded">
              Trading Policy Active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Default Supplier Cost ($)
              </label>
              <input
                type="number"
                step="0.01"
                name="supplierCost"
                defaultValue="10.00"
                placeholder="10.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Default Selling Price ($)
              </label>
              <input
                type="number"
                step="0.01"
                name="sellingPrice"
                defaultValue="14.00"
                placeholder="14.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Markup Type
              </label>
              <SearchableSelect
                name="markupType"
                defaultValue="percentage"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
              >
                <option value="percentage">Percentage Markup (%)</option>
                <option value="fixed_amount">Fixed Amount per Unit ($)</option>
                <option value="fixed_selling_price">Fixed Selling Price ($)</option>
              </SearchableSelect>
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Markup Value
              </label>
              <input
                type="number"
                step="0.01"
                name="markupValue"
                defaultValue="15.00"
                placeholder="15.00"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>

            <div>
              <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
                Min Order Quantity (MOQ)
              </label>
              <input
                type="number"
                step="1"
                name="minOrderQuantity"
                defaultValue="50"
                placeholder="50"
                className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {/* Notes & Actions */}
      <div>
        <label className="block font-body text-body-xs font-semibold text-text-grey mb-1">
          Notes / Commercial Terms
        </label>
        <textarea
          name="notes"
          rows={3}
          placeholder="Additional commercial contract notes..."
          className="w-full rounded-btn border border-border-medium bg-surface-white px-3 py-2 font-body text-body-sm"
        />
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <Link
          href="/billing-pricing?section=configuration&subtab=contracts"
          className="rounded-btn border border-border-medium px-4 py-2 font-body text-body-sm font-semibold text-text-grey hover:bg-surface-background"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center rounded-btn bg-brand-blue px-6 py-2 font-body text-body-sm font-semibold text-white shadow-card hover:bg-brand-blue-dark transition-colors disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 size={16} className="mr-2 animate-spin" /> Saving Contract...
            </>
          ) : (
            <>
              <Save size={16} className="mr-2" /> Save &amp; Configure Rate Cards
            </>
          )}
        </button>
      </div>
    </form>
  );
}
