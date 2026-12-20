import type { MigrationInventoryModel, MigrationSheetRole } from "./types";

export type HistoricalRowInput = {
  profileRole: MigrationSheetRole;
  flowType: MigrationInventoryModel;
  values: Record<string, unknown>;
};

export type ExactCandidate<T> = { id: string; value: T };
export type HistoricalRowProblem = { field: string; code: "missing" | "invalid" | "not_found" | "ambiguous"; message: string };
export type HistoricalRowResolved = {
  itemId: string;
  lotId: string;
  locationId: string;
  quantity: number;
  movementDate: string;
  movementType: "inventory_reconciliation" | "receiving" | "pick";
  flowType: MigrationInventoryModel;
  ownerPartyId: string | null;
  counterpartyPartyId: string | null;
  commercialInvoiceNo: string | null;
  arReferenceNo: string | null;
};

function text(value: unknown): string { return typeof value === "string" || typeof value === "number" ? String(value).trim() : ""; }
function uniqueExact<T>(values: ExactCandidate<T>[], source: string, get: (value: T) => string): ExactCandidate<T> | null {
  const exact = values.filter((entry) => get(entry.value).toLocaleLowerCase() === source.toLocaleLowerCase());
  return exact.length === 1 ? exact[0] : null;
}

/** Resolve only unique exact matches. Caller must supply candidates already constrained by role/model. */
export function resolveHistoricalRow<TItem extends { code: string }, TLot extends { lotNumber: string; itemId: string; flowType: MigrationInventoryModel; ownerPartyId: string | null }, TLocation extends { label: string }, TParty extends { name: string; code?: string }>(input: HistoricalRowInput, candidates: { items: ExactCandidate<TItem>[]; lots: ExactCandidate<TLot>[]; locations: ExactCandidate<TLocation>[]; owners: ExactCandidate<TParty>[]; counterparties: ExactCandidate<TParty>[] }): { ok: true; value: HistoricalRowResolved } | { ok: false; problems: HistoricalRowProblem[] } {
  const issues: HistoricalRowProblem[] = [];
  const values = input.values;
  const itemCode = text(values.item_code);
  const lotNumber = text(values.lot_number);
  const locationLabel = text(values.location);
  const rawQty = values.quantity;
  const quantity = typeof rawQty === "number" ? rawQty : Number(text(rawQty));
  const movementDate = text(values.movement_date);
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(movementDate);
  const dateValue = dateMatch ? new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))) : null;
  const dateValid = Boolean(dateMatch && dateValue && dateValue.toISOString().slice(0, 10) === movementDate);
  const itemMatches = candidates.items.filter((x) => x.value.code.toLocaleLowerCase() === itemCode.toLocaleLowerCase());
  const item = itemMatches.length === 1 ? itemMatches[0] : null;
  if (!itemCode) issues.push({ field: "item_code", code: "missing", message: "Map an item code." });
  else if (!item) issues.push({ field: "item_code", code: itemMatches.length > 1 ? "ambiguous" : "not_found", message: "Choose one exact canonical item match." });
  if (!Number.isSafeInteger(quantity) || quantity <= 0) issues.push({ field: "quantity", code: "invalid", message: "Quantity must be a positive whole number." });
  if (!dateValid) issues.push({ field: "movement_date", code: movementDate ? "invalid" : "missing", message: "Enter a valid movement date (YYYY-MM-DD)." });
  const lotMatches = candidates.lots.filter((x) => x.value.lotNumber.toLocaleLowerCase() === lotNumber.toLocaleLowerCase() && (!item || x.value.itemId === item.id) && x.value.flowType === input.flowType);
  const lot = lotMatches.length === 1 ? lotMatches[0] : null;
  if (!lotNumber) issues.push({ field: "lot_number", code: "missing", message: "Map a lot number." });
  else if (!lot) issues.push({ field: "lot_number", code: lotMatches.length > 1 ? "ambiguous" : "not_found", message: "Choose one exact lot for this item and inventory model." });
  const location = uniqueExact(candidates.locations, locationLabel, (value) => value.label);
  if (!locationLabel) issues.push({ field: "location", code: "missing", message: "Map a location." });
  else if (!location) issues.push({ field: "location", code: candidates.locations.some((x) => x.value.label?.toLocaleLowerCase() === locationLabel.toLocaleLowerCase()) ? "ambiguous" : "not_found", message: "Choose one exact location." });
  const ownerSource = text(values.owner_party);
  const counterpartySource = text(values.counterparty);
  const commercialInvoiceNo = text(values.commercial_invoice_no);
  const arReferenceNo = text(values.ar_reference_no);
  if (commercialInvoiceNo.length > 100) issues.push({ field: "commercial_invoice_no", code: "invalid", message: "The commercial invoice reference must be 100 characters or fewer." });
  if (arReferenceNo.length > 100) issues.push({ field: "ar_reference_no", code: "invalid", message: "The accounts-receivable reference must be 100 characters or fewer." });
  let ownerPartyId: string | null = null;
  let counterpartyPartyId: string | null = null;
  if (input.flowType === "vmi") {
    const ownerMatches = candidates.owners.filter((entry) => [entry.value.name, entry.value.code ?? ""].some((candidate) => candidate.toLocaleLowerCase() === ownerSource.toLocaleLowerCase()));
    const owner = ownerMatches.length === 1 ? ownerMatches[0] : null;
    if (!ownerSource || !owner) issues.push({ field: "owner_party", code: !ownerSource ? "missing" : ownerMatches.length > 1 ? "ambiguous" : "not_found", message: "Choose one exact VMI owner party." });
    else ownerPartyId = owner.id;
    if (lot && ownerPartyId && lot.value.ownerPartyId !== ownerPartyId) issues.push({ field: "owner_party", code: "invalid", message: "The selected lot belongs to a different owner." });
  }
  if (input.profileRole === "incoming_history" || input.profileRole === "outgoing_history") {
    const counterpartyMatches = candidates.counterparties.filter((entry) => [entry.value.name, entry.value.code ?? ""].some((candidate) => candidate.toLocaleLowerCase() === counterpartySource.toLocaleLowerCase()));
    const counterparty = counterpartyMatches.length === 1 ? counterpartyMatches[0] : null;
    if (!counterpartySource || !counterparty) issues.push({ field: "counterparty", code: !counterpartySource ? "missing" : counterpartyMatches.length > 1 ? "ambiguous" : "not_found", message: "Choose one exact counterparty." });
    else counterpartyPartyId = counterparty.id;
  }
  if (input.profileRole !== "opening_snapshot" && input.profileRole !== "incoming_history" && input.profileRole !== "outgoing_history") issues.push({ field: "profile_role", code: "invalid", message: "This sheet role does not create a historical inventory transaction." });
  if (issues.length || !item || !lot || !location || !dateValid || !Number.isSafeInteger(quantity)) return { ok: false, problems: issues };
  return { ok: true, value: { itemId: item.id, lotId: lot.id, locationId: location.id, quantity, movementDate, movementType: input.profileRole === "opening_snapshot" ? "inventory_reconciliation" : input.profileRole === "incoming_history" ? "receiving" : "pick", flowType: input.flowType, ownerPartyId, counterpartyPartyId, commercialInvoiceNo: commercialInvoiceNo || null, arReferenceNo: arReferenceNo || null } };
}
