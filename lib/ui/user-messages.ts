export function enrollmentSaveFailure(record: "organization" | "material" | "location"): string {
  return `The ${record} could not be saved. Check your connection and try again.`;
}

export function enrollmentResultMessage(message: string, record: "organization" | "material" | "location"): string {
  if (message === "Forbidden") return `You do not have access to change this ${record}. Return to Data Management.`;
  if (message === "Not found") return `This ${record} is no longer available. Return to Data Management and refresh the list.`;
  if (message === "Conflict") return `This ${record} changed after you opened it. Reload and review the latest details before saving.`;
  return userFacingError(message, `The ${record} could not be saved. Review its details and try again.`);
}

export type SettingsArea = "general settings" | "security settings";

export function settingsSaveFailure(area: SettingsArea): string {
  const label = area === "general settings" ? "General settings" : "Security settings";
  return `${label} were not saved. Try again. If the problem continues, contact an administrator.`;
}

export function settingsValidationFailure(area: SettingsArea): string {
  const label = area === "general settings" ? "General settings" : "Security settings";
  return `${label} could not be saved. Review your entries and try again.`;
}

export function settingsAccessDenied(action: "view" | "change", area: SettingsArea): string {
  return `You do not have access to ${action} ${area}. Ask an administrator for access.`;
}

const VALIDATION_COPY: Record<string, string> = {
  party_id_required: "Select an Organization.",
  item_id_required: "Select an Item.",
  storage_rate_per_cbm_day_required: "Enter a storage rate per CBM per day.",
  handling_in_rate_per_cbm_required: "Enter an inbound handling rate per CBM.",
  handling_out_rate_per_cbm_required: "Enter an outbound handling rate per CBM.",
  documentation_default_rate_usd_required: "Enter the default documentation rate.",
  cbm_threshold_required: "Enter the CBM threshold.",
  over_threshold_rate_required: "Enter the rate for storage above the threshold.",
  invalid_billing_timing: "Choose a valid billing timing.",
  invalid_cbm_threshold_type: "Choose a valid CBM threshold type.",
  invalid_billing_currency: "Choose USD or PHP as the billing currency.",
  effective_date_invalid: "Enter a valid effective date.",
  permit_number_required: "Enter a permit number.",
  permit_number_too_long: "Keep the permit number to 100 characters or fewer.",
  permit_number_invalid: "Enter a permit number of 100 characters or fewer.",
  item_scope_required: "Enter which Items the permit covers.",
  item_scope_too_long: "Keep the Item scope to 2,000 characters or fewer.",
  item_scope_invalid: "Enter an Item scope of 2,000 characters or fewer.",
  valid_from_required: "Enter the permit start date.",
  valid_to_required: "Enter the permit end date.",
  valid_from_invalid: "Enter a valid permit start date.",
  valid_to_invalid: "Enter a valid permit end date.",
  validity_range_invalid: "The permit end date must be on or after the start date.",
  monthly_fee_usd_required: "Enter the monthly permit fee.",
  monthly_fee_usd_invalid: "Enter a valid monthly permit fee.",
  buy_cost_required: "Enter the buy cost.",
  buy_cost_invalid: "Enter a valid buy cost greater than zero.",
  margin_value_required: "Enter the margin value.",
  margin_value_invalid: "Enter a valid margin value.",
  sell_price_required: "Enter the sell price.",
  sell_price_invalid: "Enter a valid sell price greater than zero.",
  invalid_margin_type: "Choose a valid margin type.",
  buy_currency_invalid: "Choose a valid buy currency.",
  sell_currency_invalid: "Choose a valid sell currency.",
  fx_source_required: "Enter the exchange rate source.",
  fx_source_invalid: "Enter a valid exchange rate source.",
  fx_source_too_long: "Keep the exchange rate source to 50 characters or fewer.",
  margin_type_invalid: "Choose a valid margin type.",
  invalid_override: "Choose a valid sell price override setting.",
  override_sell_price_required: "Enter the override sell price.",
  pick_list_item_id_required: "Select a Pick List item.",
  qty_required: "Enter a quantity greater than zero.",
  amount_must_be_positive: "Enter an amount greater than zero.",
  payment_date_invalid: "Enter a valid payment date.",
  payment_type_invalid: "Choose a valid payment type.",
  notes_too_long: "Keep the notes to 4,000 characters or fewer.",
  period_id_required: "Select a billing period.",
  recorded_by_user_id_required: "Your account could not be verified. Sign in again and retry.",
  acknowledgement_receipt_id_required: "Select an acknowledgement receipt.",
  charge_date_required: "Enter the charge date.",
  invalid_charge_type: "Choose a valid charge type.",
  charge_line_id_required: "Select a charge line.",
};

/** Convert internal validator codes into user-facing correction instructions. */
export function validationMessages(errors: readonly string[], fallback: string): string {
  const messages = errors.map((error) => {
    const known = VALIDATION_COPY[error];
    if (known) return known;
    // Unknown codes must never leak field paths, enum values, or raw internals.
    return null;
  }).filter((message): message is string => message !== null);
  return messages.length > 0 ? messages.join(" ") : fallback;
}

export function receivingValidationMessages(errors: readonly string[]): string {
  const copy = errors.map((error) => {
    if (error.includes("vendorPartyId")) return "Select the source Organization.";
    if (error.includes("flowType")) return "Choose an Inventory Model.";
    if (error.includes("commercialInvoiceNo")) return "Enter a valid commercial invoice number.";
    if (error.includes("lines must")) return "Add at least one Item line.";
    const line = error.match(/^Line\[(\d+)\]:\s*(.*)$/);
    if (line) {
      const number = Number(line[1]) + 1;
      const detail = line[2];
      if (detail.includes("lotNumber")) return `Line ${number}: Enter a valid lot number.`;
      if (detail.includes("expectedQty")) return `Line ${number}: Enter a whole expected quantity greater than zero.`;
      if (detail.includes("expectedCartonCount")) return `Line ${number}: Enter a whole carton count greater than zero.`;
      if (detail.includes("uom")) return `Line ${number}: Enter a unit of measure.`;
      if (detail.includes("unitCbm")) return `Line ${number}: Enter a CBM value greater than zero.`;
      if (detail.includes("disposition")) return `Line ${number}: Choose Store or Inspect.`;
      if (detail.includes("manufactureDate")) return `Line ${number}: Enter a valid manufacture date.`;
      if (detail.includes("expiryDate")) return `Line ${number}: Enter a valid expiry date.`;
      if (detail.includes("remarks")) return `Line ${number}: Enter text for remarks.`;
      return `Review the details on line ${number} and correct the highlighted field.`;
    }
    if (error.includes("id, when provided")) return "Refresh the form and try again.";
    return error.startsWith("The imported CIPL file reference is invalid.") ? error : null;
  }).filter((message): message is string => message !== null);
  return copy.length ? copy.join(" ") : "Review the WRR details, correct any highlighted fields, and try again.";
}

export function withdrawalValidationMessages(errors: readonly string[]): string {
  const messages = errors.map((error) => {
    if (error === "reservation_request_conflict") return "A different reservation already used this draft. Check the Pick List queue, then start a new draft if needed.";
    if (error === "fifo_override_required") return "The selected allocation skips eligible stock. Use the recommended source or request supervisor approval.";
    if (error === "override_single_pallet_required") return "Select one alternate pallet and location per approval request. Keep the recommended sources for the remaining quantity.";
    if (error === "expiry_acknowledgement_required") return "Review the expiry warning and confirm the affected lots before generating the Pick List.";
    if (error === "no_rate_configured") return "This material has no active Trading price for the selected organization. Ask an administrator to configure its rate card.";
    if (error === "fx_rate_required") return "This Trading Pick List needs a current exchange rate. Ask an administrator to publish the rate and try again.";
    if (error === "price_invalid") return "The configured Trading price is invalid. Ask an administrator to correct the rate card and try again.";
    if (error === "no_available_stock") return "No available stock matches this item and Inventory Model. Receive or locate stock first, then refresh the Pick List.";
    if (error === "insufficient_stock") return "Available stock changed or is too low for this request. Refresh inventory and adjust the requested quantity before retrying.";
    if (error === "pick_list_schema_outdated") return "The Pick List could not be created because the database needs the latest Pick List update. No stock was reserved. Ask an administrator to apply the update, then try again.";
    if (error === "unable_to_reserve_stock") return "The stock reservation could not be confirmed. Refresh inventory and check the Pick Lists queue before trying again.";
    if (error === "invalid_pick_quantity" || error === "quantity_must_match_spq") return "The requested quantity does not match a valid whole-box quantity for this Item. Review the box quantity and try again.";
    if (error === "pallet_traceability_incomplete") return "The available stock is missing pallet source records. Complete its pallet inventory record before creating the Pick List.";
    if (error === "pallet_traceability_conflict") return "Pallet availability changed before the Pick List was saved. Refresh inventory and retry.";
    if (error === "pallet_spq_mismatch") return "The pallet records do not match this Item’s current box size. Ask an administrator to review the pallet inventory before creating the Pick List.";
    if (error === "provisional_item_code") return "This item needs its enrolled supplier or DSGC item code before a Pick List can be created.";
    if (error === "forbidden") return "You do not have permission to create this Pick List. Ask an administrator for access.";
    if (error.includes("partyId") || error.includes("customerPartyId")) return "Select a valid customer Organization.";
    if (error.includes("flowType")) return "Choose a valid Inventory Model.";
    if (error.includes("lines must")) return "Add at least one Item to the Pick List.";
    const line = error.match(/^lines\[(\d+)\]:\s*(.*)$/);
    if (line) {
      const number = Number(line[1]) + 1;
      const detail = line[2];
      if (detail.includes("itemId")) return `Line ${number}: Select an Item.`;
      if (detail.includes("lotId")) return `Line ${number}: Select a lot.`;
      if (detail.includes("locationId")) return `Line ${number}: Select a location.`;
      if (detail.includes("qty")) return `Line ${number}: Enter a whole quantity greater than zero.`;
      if (detail.includes("customerItemCode")) return `Line ${number}: Keep the customer Item code to 100 characters or fewer.`;
    }
    return null;
  }).filter((message): message is string => message !== null);
  return messages.length ? messages.join(" ") : "The Pick List could not be saved. Review the entries and try again.";
}

export function workflowValidationSummary(workflow: "transfer" | "receiving" | "inspection", errors: readonly string[]): string {
  const fallback = {
    transfer: "The transfer could not be saved. Review the highlighted details and try again.",
    receiving: "The receiving update could not be saved. Review the highlighted details and try again.",
    inspection: "The inspection could not be saved. Review the highlighted details and try again.",
  }[workflow];
  const safe = errors.flatMap((error): string[] => {
    const normalized = error.toLowerCase();
    if (/quantity|qty/.test(normalized)) return ["Enter a whole quantity greater than zero."];
    if (/location/.test(normalized)) return ["Choose an active location."];
    if (/reason/.test(normalized)) return ["Enter a reason to continue."];
    if (/disposition/.test(normalized)) return ["Choose an available disposition."];
    if (/status|state|transition/.test(normalized)) return ["Refresh the record and review its current status."];
    return [];
  });
  return safe.length ? safe.join(" ") : fallback;
}

const MIGRATION_NEXT_ACTION = /\b(enter|select|choose|correct|review|check|refresh|reload|retry|try again|scan|upload|remove|reconnect|return|contact|ask|open|close|reopen|use|wait|save|sign in|sign out|resend|update|replace|pick)\b/i;
const MIGRATION_INTERNAL_DETAIL = /(?:\b(?:sql|uuid|rls|stack trace|exception|constraint|database query|provider response|capability code)\b|\b[a-z][a-z0-9]*_[a-z0-9_]+\b|\b[a-z]+\.[a-z]+\b|\[[^\]]+\])/i;

/** Keep server-returned feedback readable and add a recovery step when absent. */
export function userFacingError(message: unknown, fallback: string): string {
  if (typeof message !== "string" || !message.trim() || MIGRATION_INTERNAL_DETAIL.test(message)) return fallback;
  const clean = message.trim();
  if (/^(forbidden|unauthorized|not found|unknown error|failed|error)$/i.test(clean)) return fallback;
  return MIGRATION_NEXT_ACTION.test(clean) ? clean : `${clean} Review the highlighted details and try again.`;
}
