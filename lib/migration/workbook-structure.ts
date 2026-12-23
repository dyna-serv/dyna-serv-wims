import type { MigrationInventoryModel, MigrationSheetRole } from "./types";

export type MappingSuggestion = {
  columnIndex: number;
  sourceHeader: string;
  canonicalField: string | null;
  confidence: "high" | "review" | "unmapped";
  reason: string;
};

export type WorkbookSheetStructure = {
  headerRowNumber: number;
  headerCandidates: Array<{ rowNumber: number; values: string[] }>;
  headers: string[];
  rowCount: number;
  sampleRows: Array<Record<string, string>>;
  distinctSampleValues?: Record<number, string[]>;
  mappingSuggestions: MappingSuggestion[];
};

const aliases: Record<string, string[]> = {
  party_code: ["party code", "supplier code", "supplier no", "supplier number", "supplier ref", "vendor code", "vendor id", "vendor ref", "customer code", "customer id", "client code", "client ref", "account code", "account no", "account number", "trading partner id", "company code", "party id", "external party id"],
  party_name: ["party name", "supplier name", "vendor name", "customer name", "client name", "account name", "account", "company name", "organization name", "organisation name", "trading partner", "legal entity"],
  party_role: ["party role", "supplier type", "vendor type", "customer type", "party type", "partner type", "account type", "role"],
  address_1: ["address 1", "address line 1", "address1", "primary address"],
  address_2: ["address 2", "address line 2", "address2", "secondary address"],
  payment_terms: ["payment terms", "terms", "credit terms"],
  is_active: ["active", "active?", "is active"],
  notes: ["notes", "remarks", "comment"],
  customer_item_code: ["customer part number", "customer material code", "client item code", "buyer item code", "end customer item code", "end-customer item code", "end customer part number", "end-customer part number"],
  supplier_item_code: ["supplier item code", "supplier part number", "supplier part no", "supplier material code", "vendor item code", "vendor part number"],
  dsgc_item_number: ["dsgc item number", "dsgc part number", "dsgc part no", "company item number", "company part number", "internal dsgc number"],
  item_code: ["item code", "item id", "item ref", "item no", "item number", "sku", "product code", "product no", "material no", "stock code", "article number"],
  item_name: ["item name", "item description", "item desc", "product name", "product description", "product desc", "description", "material name", "material description"],
  category: ["category", "item category", "product category", "product group", "item group"],
  quantity: ["quantity", "qty", "quantity in", "qty in", "on hand", "on hand qty", "stock qty", "stock balance", "current stock", "available qty", "ending stock", "ending balance", "closing stock", "closing balance", "opening stock", "opening balance", "received qty", "quantity received", "qty received", "issued qty", "quantity issued", "qty issued", "shipped qty", "quantity shipped", "pcs", "units"],
  uom: ["uom", "unit", "unit of measure", "base unit", "stock unit", "measure"],
  volume_cbm: ["volume cbm", "item volume cbm", "cbm per unit", "cbm unit", "cbm/unit", "cbm per box", "cbm", "unit cbm", "volume per unit", "cubic metres", "cubic meters"],
  volume_cm3: ["volume", "volume cm3", "volume cm³", "gross volume cm3", "gross volume"],
  length_cm: ["length", "length cm", "length in cm"],
  width_cm: ["width", "width cm", "width in cm"],
  height_cm: ["height", "height cm", "height in cm"],
  boxes_per_pallet: ["boxes per pallet", "box per pallet", "no boxes per pallet", "number of boxes per pallet"],
  spq_meter: ["spq meter", "spq meters", "spq meter from roll", "meters per roll", "metres per roll", "roll length meter"],
  spq: ["spq", "standard pack quantity", "pack size", "units per carton", "units carton", "quantity carton", "pcs per carton", "pcs carton", "pieces per carton", "pieces carton", "pieces per box", "pcs per box", "units per box", "carton quantity"],
  movement_date: ["date", "trans date", "transaction date", "movement date", "posting date", "document date", "received date", "date received", "received on", "receipt date", "date arrived", "arrival date", "date issued", "issued on", "issue date", "date shipped", "dispatch date", "delivery date", "date in", "date out", "event date", "movement timestamp"],
  owner_party: ["owner", "owner party", "stock owner", "inventory owner", "consigned by", "stock belongs to", "supplier", "vendor", "consignor"],
  counterparty: ["counterparty", "customer", "end user", "buyer", "sold to", "ship to", "bill to", "recipient", "destination party", "supplier", "vendor", "consignor", "source party"],
  lot_number: ["lot", "lot id", "lot no", "lot number", "shipping lot", "shipping lot no", "batch", "batch no", "batch number"],
  location: ["location", "location label", "storage location", "storage bin", "rack location", "warehouse location", "warehouse", "bin", "bin location"],
  zone: ["zone", "zone code", "warehouse zone", "area"],
  rack: ["rack", "rack no", "rack number", "rack code"],
  level: ["level", "shelf", "shelf level", "rack level"],
  position: ["position", "slot", "rack position", "bin position"],
  location_type: ["location type", "storage type"],
  max_cbm_capacity: ["max cbm capacity", "capacity cbm", "max capacity cbm", "capacity"],
  commercial_invoice_no: ["commercial invoice no", "commercial invoice number", "invoice ref", "invoice reference", "invoice no", "supplier invoice ref", "supplier invoice reference", "supplier inv ref", "cipl reference", "cipl ref"],
  ar_reference_no: ["ar ref", "ar reference", "ar reference no", "ar reference number", "ack receipt", "ack receipt no", "ack receipt number", "acknowledgement receipt", "acknowledgement receipt no", "acknowledgement receipt number", "acknowledgment receipt", "acknowledgment receipt no", "acknowledgment receipt number", "delivery receipt", "delivery receipt no", "delivery receipt number", "dr ref", "dr reference", "dr reference number", "receivable reference"],
  reference: ["reference", "reference no", "document ref", "doc ref", "document no", "document number", "transaction no", "transaction number", "crf ref", "purchase order no", "po number"],
  price: ["price", "unit price", "unit cost", "selling price", "sell price", "sales rate", "rate", "unit rate"],
};

/** Resolve the one customer-code header whose meaning depends on the operator-selected model. */
export function modelAwareMappingField(header: string, model: MigrationInventoryModel): string | null {
  const normalized = header.toLocaleLowerCase().replaceAll("-", " ").replace(/[^a-z0-9]+/g, " ").trim();
  if (/\bend customer\b/.test(normalized) || /\bbuyer item code\b/.test(normalized)) return "customer_item_code";
  if (/^customer item code$/.test(normalized)) return model === "vmi" ? "item_code" : "customer_item_code";
  return null;
}

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function key(value: string): string {
  const tokenAliases: Record<string, string> = { no: "number", num: "number", nbr: "number", qty: "quantity", qnty: "quantity", qtty: "quantity", quantitiy: "quantity", quanitity: "quantity", begining: "beginning", descr: "description", desc: "description", descripton: "description", prod: "product", itm: "item", mat: "material", invt: "inventory", loc: "location", loction: "location", locaton: "location", ref: "reference", supp: "supplier", vend: "vendor", cust: "customer", trans: "transaction", mfg: "manufacture", exp: "expiry", pallets: "pallet", positions: "position", boxes: "box", cartons: "carton", units: "unit", pieces: "piece", codes: "code", customers: "customer", suppliers: "supplier", vendors: "vendor", items: "item" };
  const spaced = value.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  const normalized = spaced.toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/#/g, " number ").replace(/\bu\s*[/.-]\s*m\b/g, " uom ").replace(/[^a-z0-9]+/g, " ").trim();
  return normalized.split(/\s+/).map((token) => tokenAliases[token] ?? token).join(" ");
}

const aliasIndex = new Map<string, string>();
for (const [field, names] of Object.entries(aliases)) {
  for (const name of [field, ...names]) aliasIndex.set(key(name), field);
}

function looksLikeDate(value: string): boolean {
  if (/^\d{4,5}(?:\.\d+)?$/.test(value)) {
    const serial = Number(value);
    return serial >= 20000 && serial <= 80000;
  }
  return /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})(?:\s+\d{1,2}:\d{2})?$/.test(value);
}

function looksLikeItemCode(value: string): boolean {
  const candidate = value.trim();
  return candidate.length > 0 && !candidate.includes(" ") && /[0-9/_-]/.test(candidate) && /^[a-z0-9][a-z0-9._/-]*$/i.test(candidate);
}

function suggestField(header: string, values: string[], sheetName: string, role?: MigrationSheetRole, allHeaders: string[] = []): { field: string; confidence: "high" | "review"; reason: string } | null {
  const normalized = key(header);
  if (/^(customer|client|buyer) (item|material|part|product) (code|id|number|no)$/.test(normalized)) {
    return { field: "customer_item_code", confidence: "review", reason: "Confirm whether this is the VMI customer's WIMS code or the end-customer's code using the selected inventory model." };
  }
  const sheetKey = key(sheetName);
  const headerKeys = allHeaders.map(key);
  const partyMaster = role === "master_data" && (/party|supplier|vendor|customer|client|organization|organisation|account/.test(sheetKey) || headerKeys.some((value) => ["party role", "supplier type", "vendor type", "customer type", "party type", "role"].includes(value)));
  const itemMaster = role === "master_data" && (/item|product|material|sku/.test(sheetKey) || (headerKeys.some((value) => ["item code", "product code", "part number", "item number", "product number"].includes(value)) && headerKeys.some((value) => ["spq", "volume", "volume cbm", "cbm per box", "length cm", "width cm", "height cm"].includes(value))));
  const locationMaster = role === "master_data" && (/location|rack|warehouse|bin/.test(sheetKey) || headerKeys.some((value) => ["zone", "rack", "location type", "max cbm capacity", "capacity cbm"].includes(value)));
  if (normalized === "code" && itemMaster) return { field: "item_code", confidence: "review", reason: "This is a code column on an item master sheet." };
  if (normalized === "code" && partyMaster) return { field: "party_code", confidence: "review", reason: "This is a code column on a party master sheet." };
  if (normalized === "name" && itemMaster) return { field: "item_name", confidence: "review", reason: "This is a name column on an item master sheet." };
  if (normalized === "name" && partyMaster) return { field: "party_name", confidence: "review", reason: "This is a name column on a party master sheet." };
  if (normalized === "name" && locationMaster) return { field: "location", confidence: "review", reason: "This is a name column on a location master sheet." };
  if (role === "master_data" && ["length cm", "width cm", "height cm", "volume", "volume cm3", "volume cm³", "gross volume", "cbm", "cbm per box", "spq meter", "spq meter from roll", "no boxes per pallet", "number of boxes per pallet"].includes(normalized) && !itemMaster) return null;
  if (role === "opening_snapshot" && ["date received", "received date", "date arrived", "arrival date"].includes(normalized)) return null;
  if (role !== "master_data" && ["volume", "volume cbm", "cbm", "cbm per box", "cbm released", "cbm occupied"].includes(normalized)) return null;
  if (role === "incoming_history" && normalized === "end customer") return null;
  if (role === "incoming_history" && /(?:supplier )?(?:inv|invoice) reference$/.test(normalized)) return { field: "commercial_invoice_no", confidence: "high", reason: "This is the supplier's invoice reference for an incoming movement." };
  if (role === "incoming_history" && ["invoice ref", "invoice reference", "invoice number", "invoice no"].includes(normalized)) return { field: "commercial_invoice_no", confidence: "high", reason: "This is the commercial invoice reference for an incoming movement." };
  if (role === "outgoing_history" && /^(?:ack(?:nowledg(?:e)?ment)?|delivery) receipt(?: reference| ref| number| no)?$/.test(normalized)) return { field: "ar_reference_no", confidence: "high", reason: "This is the acknowledgement receipt or delivery receipt reference for an outgoing movement." };
  if (role === "outgoing_history" && /^(?:dr|ar)(?: reference| ref| number| no)?$/.test(normalized)) return { field: "ar_reference_no", confidence: "high", reason: "This is the acknowledgement receipt or delivery receipt reference for an outgoing movement." };
  if (role === "outgoing_history" && /^(?:invoice|customer invoice)(?: reference| ref| number| no)?$/.test(normalized)) return null;
  if (role === "incoming_history" && normalized === "customer") return { field: "counterparty", confidence: "review", reason: "This is the primary party column on an incoming history sheet; its exact supplier/customer role is checked against the selected inventory model." };
  if (["incoming_history", "outgoing_history"].includes(role ?? "") && /^(supplier|vendor|consignor)( code| id| number)?$/.test(normalized)) return { field: "counterparty", confidence: "review", reason: "This identifies the source or destination party for a movement; the canonical party role is checked during staging." };
  if (role === "outgoing_history" && normalized === "customer") return { field: "counterparty", confidence: "review", reason: "This identifies the outgoing customer." };
  if (role === "outgoing_history" && /^customer (code|id|number)$/.test(normalized)) return { field: "counterparty", confidence: "review", reason: "This identifies the outgoing customer by its source code." };
  if (role === "opening_snapshot" && ["customer", "supplier", "vendor", "owner"].includes(normalized)) return { field: "owner_party", confidence: "review", reason: "This identifies the party that owns the opening stock." };
  if (role === "opening_snapshot" && /^(supplier|vendor|owner)( name| code| id| number)?$/.test(normalized)) return { field: "owner_party", confidence: "review", reason: "This identifies the owner of opening stock." };
  if (role === "opening_snapshot" && normalized === "code") return { field: "item_code", confidence: "review", reason: "This code column identifies stock items on an opening inventory sheet." };
  if (normalized === "code" && /inventory/.test(sheetKey) && headerKeys.includes("description") && values.filter(looksLikeItemCode).length > 0) return { field: "item_code", confidence: "review", reason: "The inventory sheet's code values match item identifier patterns." };
  if (["incoming_history", "outgoing_history"].includes(role ?? "") && /^(customer|buyer|recipient|supplier|vendor|counterparty|party)( code| id| number| reference)$/.test(normalized)) {
    return { field: "counterparty", confidence: "review", reason: "This identifies the other party by its code on a movement history sheet." };
  }
  if (["incoming_history", "outgoing_history"].includes(role ?? "") && /^(customer|buyer|recipient|supplier|vendor|counterparty|party) name$/.test(normalized)) {
    return { field: "counterparty", confidence: "review", reason: "This identifies the other party on a movement history sheet." };
  }
  if (partyMaster && ["supplier", "vendor", "customer", "party", "organization", "organisation"].includes(normalized)) {
    return { field: "party_name", confidence: "review", reason: "This column identifies a party on a party master sheet." };
  }
  if (itemMaster && normalized === "volume") return { field: "volume_cm3", confidence: "review", reason: "The item master has a calculated volume column in cubic centimetres." };
  if (role === "master_data" && itemMaster && ["length", "length cm"].includes(normalized)) return { field: "length_cm", confidence: "review", reason: "Header specifies item length in centimetres." };
  if (role === "master_data" && itemMaster && ["width", "width cm"].includes(normalized)) return { field: "width_cm", confidence: "review", reason: "Header specifies item width in centimetres." };
  if (role === "master_data" && itemMaster && ["height", "height cm"].includes(normalized)) return { field: "height_cm", confidence: "review", reason: "Header specifies item height in centimetres." };
  if (role === "master_data" && itemMaster && normalized === "no boxes per pallet") return { field: "boxes_per_pallet", confidence: "review", reason: "Header specifies the number of boxes loaded on a pallet." };
  if (role === "master_data" && itemMaster && normalized === "spq meter from roll") return { field: "spq_meter", confidence: "review", reason: "Header specifies metres per roll." };
  if (role === "master_data" && normalized === "status" && values.some((value) => /^(y|yes|true|active|1|n|no|false|inactive|0)$/i.test(value))) return { field: "is_active", confidence: "review", reason: "Status values represent an active/inactive flag." };
  if (role === "master_data" && partyMaster && normalized === "no") return null;
  const exact = aliasIndex.get(normalized);
  if (exact) {
    if (["volume_cbm", "volume_cm3", "length_cm", "width_cm", "height_cm", "boxes_per_pallet", "spq_meter"].includes(exact) && !itemMaster) return null;
    if (exact === "quantity" && /\b(box|carton|pallet|cbm)\b/.test(normalized) && !/\b(piece|pcs|unit)\b/.test(normalized)) return null;
    if (exact === "item_code" && ["item code", "item id", "item number", "item no", "sku"].includes(normalized)) return { field: exact, confidence: "review", reason: "Confirm which organization supplied this code. VMI may use the customer-provided code as the WIMS item code; trading uses the company's DSGC number unless the supplier code is explicitly adopted." };
    return { field: exact, confidence: "high", reason: `Header matches ${exact.replaceAll("_", " ")}.` };
  }

  const tokens = new Set(normalized.split(" "));
  const has = (...words: string[]) => words.some((word) => tokens.has(word));
  if (itemMaster && has("spq")) return { field: "spq", confidence: "review", reason: "Header identifies standard pack quantity, with extra pack-unit detail." };
  if (has("next") && has("date", "dated")) return null;
  if (has("pallet") && has("position", "number", "quantity", "count")) return null;
  if (has("date", "dated", "postingdate", "transactiondate")) {
    return { field: "movement_date", confidence: "review", reason: "Header indicates a date field." };
  }
  if (has("manufacture", "production", "product") && has("lot", "batch")) return null;
  if (has("lot", "batch") && has("number", "id", "ref", "code")) return { field: "lot_number", confidence: "review", reason: "Header indicates a lot or batch identifier." };
  if (has("item", "sku", "part", "product", "material") && has("code", "no", "number", "id", "ref")) return { field: "item_code", confidence: "review", reason: "Header combines an item label with an identifier." };
  if (has("sku") || (has("stock") && has("code", "number", "id"))) return { field: "item_code", confidence: "review", reason: "Header indicates an inventory item identifier." };
  if (has("item", "product", "material", "part") && values.filter(looksLikeItemCode).length >= Math.ceil(values.filter(Boolean).length * 0.7) && values.filter(Boolean).length >= 2) return { field: "item_code", confidence: "review", reason: "Sample values look like item identifiers." };
  if (has("item", "sku", "part", "product", "material") && has("name", "description", "desc")) return { field: "item_name", confidence: "review", reason: "Header combines an item label with a description." };
  if (has("pack") && has("quantity", "unit", "piece", "carton", "box")) return { field: "spq", confidence: "review", reason: "Header indicates the standard quantity packed in a unit." };
  if (has("quantity") && has("pack")) return { field: "spq", confidence: "review", reason: "Header indicates the standard quantity packed in a unit." };
  if (has("pcs", "units") && has("hand", "balance")) return { field: "quantity", confidence: "review", reason: "Header indicates pieces or units currently on hand." };
  if (role === "opening_snapshot" && /^ohs(?: \d{4})?$/.test(normalized) && values.some((value) => value !== "" && Number.isFinite(Number(value)))) return { field: "quantity", confidence: "review", reason: "OHS is used here as an on-hand stock balance alongside opening inventory columns." };
  if (role === "opening_snapshot" && tokens.has("on") && tokens.has("hand") && tokens.has("stock") && values.some((value) => value !== "" && Number.isFinite(Number(value)))) return { field: "quantity", confidence: "review", reason: "Header and numeric values identify an on-hand stock quantity." };
  if (["incoming_history", "outgoing_history"].includes(role ?? "") && has("quantity")) return { field: "quantity", confidence: "review", reason: "The movement sheet's quantity field identifies units moved." };
  if (has("quantity", "stock", "balance") && !has("price", "cost", "rate", "basis", "billing", "cbm", "pallet", "box", "carton", "total")) return { field: "quantity", confidence: "review", reason: "Header indicates a stock quantity." };
  if (role === "opening_snapshot" && has("stock") && values.filter((value) => value !== "" && Number.isFinite(Number(value))).length >= 2) return { field: "quantity", confidence: "review", reason: "Numeric sample values under a stock column represent opening quantity." };
  if (has("supplier", "vendor", "consignor", "owner")) return { field: "owner_party", confidence: "review", reason: "Header indicates the stock owner or supplier." };
  if (has("customer", "buyer", "recipient", "consignee")) return { field: "counterparty", confidence: "review", reason: "Header indicates the customer or receiving party." };
  if (has("price", "rate", "cost", "amount") && has("unit", "sell", "sale", "price", "rate")) return { field: "price", confidence: "review", reason: "Header indicates a unit price or rate." };
  if (has("rack")) return { field: "rack", confidence: "review", reason: "Header identifies a warehouse rack." };
  if (has("level", "shelf")) return { field: "level", confidence: "review", reason: "Header identifies a rack or shelf level." };
  if (has("position", "slot")) return { field: "position", confidence: "review", reason: "Header identifies a rack position or slot." };
  if (has("zone", "area")) return { field: "zone", confidence: "review", reason: "Header indicates a warehouse zone." };
  if (has("bin", "location")) return { field: "location", confidence: "review", reason: "Header indicates a storage location." };

  const nonEmpty = values.filter(Boolean);
  if (/^column \d+$/.test(normalized) && nonEmpty.length >= 2 && nonEmpty.filter(looksLikeDate).length / nonEmpty.length >= 0.8) {
    return { field: "movement_date", confidence: "review", reason: "Sample values are consistently dates." };
  }
  return null;
}

function inferMappings(headers: string[], dataRows: unknown[][], sheetName: string): MappingSuggestion[] {
  const role = detectSheetRole(sheetName, headers);
  const proposed = headers.map((sourceHeader, columnIndex) => ({
    columnIndex,
    sourceHeader,
    match: suggestField(sourceHeader, dataRows.slice(0, 8).map((row) => text(row[columnIndex])), sheetName, role, headers),
  }));
  const candidatesByField = new Map<string, typeof proposed>();
  for (const candidate of proposed) {
    if (!candidate.match) continue;
    const group = candidatesByField.get(candidate.match.field) ?? [];
    group.push(candidate);
    candidatesByField.set(candidate.match.field, group);
  }
  const selected = new Map<number, { field: string; confidence: "high" | "review"; reason: string }>();
  for (const [field, candidates] of candidatesByField) {
    if (candidates.length === 1) {
      const candidate = candidates[0];
      if (candidate.match) selected.set(candidate.columnIndex, candidate.match);
      continue;
    }
    const ranked = candidates.map((candidate) => {
      const values = dataRows.map((row) => text(row[candidate.columnIndex])).filter(Boolean);
      const distinct = new Set(values.map((value) => value.toLocaleLowerCase())).size;
      let score = (candidate.match?.confidence === "high" ? 20 : 5) + (values.length / Math.max(dataRows.length, 1)) * 10 + Math.log2(distinct + 1) * 3;
      const header = key(candidate.sourceHeader);
      if (field === "lot_number") {
        if (header.includes("shipping")) score += 8;
        if (header.includes("manufacture") || header.includes("production")) score -= 16;
      }
      if (field === "counterparty") {
        if (role === "incoming_history" && header === "customer") score += 12;
        if (role === "incoming_history" && header.includes("end customer")) score -= 20;
        if (role === "outgoing_history" && header.includes("end customer")) score += 8;
      }
      if (field === "quantity" && role === "opening_snapshot") {
        if (header.includes("on hand") || header.startsWith("ohs") || header.includes("current stock")) score += 16;
        if (header.includes("beginning balance") || header.includes("opening balance")) score -= 6;
      }
      if (field === "movement_date" && header.includes("next")) score -= 20;
      return { candidate, score };
    }).sort((a, b) => b.score - a.score);
    const [winner, second] = ranked;
    if (winner && second && winner.score - second.score >= 1.5 && winner.candidate.match) selected.set(winner.candidate.columnIndex, winner.candidate.match);
  }
  return proposed.map(({ columnIndex, sourceHeader, match }) => {
    if (!match) return { columnIndex, sourceHeader, canonicalField: null, confidence: "unmapped", reason: "No reliable WIMS field match; values will stay in the source record." };
    const chosen = selected.get(columnIndex);
    if (!chosen) return { columnIndex, sourceHeader, canonicalField: null, confidence: "review", reason: `Several columns could be ${match.field.replaceAll("_", " ")}; no field is selected unless sample values and context identify a clear match.` };
    return { columnIndex, sourceHeader, canonicalField: chosen.field, confidence: chosen.confidence, reason: chosen.reason };
  });
}

function candidateScore(row: unknown[], nextRows: unknown[][]): number {
  const cells = row.map(text);
  const populated = cells.filter(Boolean);
  const normalized = populated.map(key);
  const distinct = new Set(normalized).size;
  if (populated.length < 2 || distinct < 2) return -Infinity;
  const aliasesFound = normalized.filter((cell) => aliasIndex.has(cell)).length;
  const textual = populated.filter((cell) => Number.isNaN(Number(cell))).length;
  const uniqueness = distinct / populated.length;
  const nextNonEmpty = nextRows.flatMap((next) => next.map(text)).filter(Boolean).length;
  return aliasesFound * 10 + populated.length * 1.3 + uniqueness * 2 + (textual / populated.length) * 1.5 + Math.min(nextNonEmpty, 12) * 0.15;
}

export function detectSheetRole(name: string, headers: string[]): MigrationSheetRole | undefined {
  const source = key(`${name} ${headers.join(" ")}`);
  const headerSet = new Set(headers.map(key));
  const nameKey = key(name);
  // Legacy warehouse workbooks commonly use the short sheet names IN and OUT.
  // Keep these exact labels role-aware so selecting them in the migration
  // wizard stages them as receiving/outgoing history rather than opening stock.
  if (nameKey === "in") return "incoming_history";
  if (nameKey === "out") return "outgoing_history";
  if (/\b(reject|rejected|hold|quarantine|scrap|damage)\b/.test(nameKey) || /^(reject|rejected)hold(?: stock)?$/.test(nameKey)) return "reconciliation_evidence";
  if (["beginning balance", "opening balance", "balance on hand", "on hand stock"].some((field) => [...headerSet].some((header) => header.startsWith(field))) || ([...headerSet].some((header) => /^ohs(?: \d{4})?$/.test(header)) && headerSet.has("item code")) || (headerSet.has("pcs on hand") && (headerSet.has("lot number") || headerSet.has("lot")))) return "opening_snapshot";
  if (/\b(outgoing|outbound|withdrawal|dispatch|shipment|sales history|issued stock|goods issue)\b/.test(source)) return "outgoing_history";
  const hasOutQuantity = [...headerSet].some((value) => /^(quantity|qty) out(?:\b| )|^(quantity|qty) (issued|shipped)\b/.test(value));
  const hasInQuantity = [...headerSet].some((value) => /^(quantity|qty) in(?:\b| )|^(quantity|qty) received\b/.test(value));
  if ((headerSet.has("date out") || headerSet.has("date")) && hasOutQuantity) return "outgoing_history";
  if (/\b(incoming|inbound|receiving|receipt|grn|purchase receipt|goods receipt)\b/.test(key(name))) return "incoming_history";
  if ((headerSet.has("date in") || headerSet.has("date") || headerSet.has("date arrived")) && hasInQuantity) return "incoming_history";
  if (["date received", "received date", "receipt date", "date arrived", "arrival date"].some((field) => headerSet.has(field)) && hasInQuantity) return "incoming_history";
  if (["date issued", "date shipped", "issue date", "dispatch date"].some((field) => headerSet.has(field)) && hasOutQuantity) return "outgoing_history";
  if (/\b(rates|soa|storage ledger|cbm ledger|daily transactions|billing|invoice history)\b/.test(key(name)) || ["charge type", "billing basis", "warehousing amount"].some((header) => headerSet.has(header))) return "reconciliation_evidence";
  if (/\b(opening|on hand|stock balance|inventory balance|ending stock|beginning balance|balance on hand)\b/.test(source)) return "opening_snapshot";
  if (headerSet.has("pcs on hand") && (headerSet.has("lot number") || headerSet.has("lot")) && [...headerSet].some((value) => value === "location" || value === "location id") && [...headerSet].some((value) => value === "code" || value === "item code")) return "opening_snapshot";
  const hasItemIdentity = [...headerSet].some((value) => /\b(item|product|material|sku|part)\b/.test(value)) || headerSet.has("item code") || headerSet.has("product code");
  const hasMovementShape = [...headerSet].some((value) => ["quantity", "qty", "lot", "lot number", "batch", "location", "storage location"].includes(value));
  if (hasMovementShape && hasItemIdentity && ![...headerSet].some((value) => /\b(date|dated)\b/.test(value))) return "opening_snapshot";
  if (/\b(party|supplier|vendor|customer|client|account|item|product|material|location|rack|master data)\b/.test(key(name))) return "master_data";
  const hasPartyIdentity = [...headerSet].some((value) => ["party name", "supplier name", "vendor name", "customer name", "client name", "account name", "company name", "trading partner"].includes(value));
  const hasPartyDetails = [...headerSet].some((value) => ["address 1", "address line 1", "payment terms", "party role", "partner type", "customer type", "supplier type", "active", "is active"].includes(value));
  if (hasPartyIdentity && hasPartyDetails) return "master_data";
  if (headerSet.has("role") && [...headerSet].some((value) => ["code", "party code", "supplier code", "customer code"].includes(value)) && [...headerSet].some((value) => ["name", "party name", "supplier name", "customer name"].includes(value))) return "master_data";
  if (["spq", "volume cbm", "unit of measure", "uom"].some((value) => headerSet.has(value)) && [...headerSet].some((value) => ["code", "item code", "product code", "item number", "product number"].includes(value))) return "master_data";
  if (["item code", "description", "spq pcs roll", "cbm per box", "no boxes per pallet"].some((value) => headerSet.has(value)) && headerSet.has("item code")) return "master_data";
  if (["zone", "rack", "location type", "max cbm capacity"].some((value) => headerSet.has(value))) return "master_data";
  if (/\b(reference|archive|notes|reconciliation)\b/.test(key(name))) return "reconciliation_evidence";
  if (/\bracking\b/.test(key(name))) return "reconciliation_evidence";
  if (["total in", "total out", "pcs on hand"].every((header) => headerSet.has(header))) return "reconciliation_evidence";
  return undefined;
}

export function inspectSheetMatrix(name: string, matrix: unknown[][], selectedHeaderRow?: number): WorkbookSheetStructure {
  const scanLimit = Math.min(matrix.length, 30);
  let headerIndex = -1;
  let bestScore = -Infinity;
  if (selectedHeaderRow && Number.isInteger(selectedHeaderRow) && selectedHeaderRow > 0 && selectedHeaderRow <= scanLimit) {
    headerIndex = selectedHeaderRow - 1;
  } else {
    for (let index = 0; index < scanLimit; index += 1) {
      const score = candidateScore(matrix[index] ?? [], matrix.slice(index + 1, index + 4));
      if (score > bestScore) {
        bestScore = score;
        headerIndex = index;
      }
    }
  }
  if (headerIndex < 0) {
    return {
      headerRowNumber: 0,
      headerCandidates: [],
      headers: [],
      rowCount: 0,
      sampleRows: [],
      distinctSampleValues: {},
      mappingSuggestions: [],
    };
  }
  const headerValues = matrix[headerIndex] ?? [];
  const width = Math.max(headerValues.length, ...matrix.slice(headerIndex + 1).map((row) => row.length), 0);
  const headers = Array.from({ length: width }, (_, index) => text(headerValues[index]) || `Column ${index + 1}`);
  const dataRows = matrix.slice(headerIndex + 1).filter((row) => row.some((value) => text(value) !== ""));
  const sampleRows = dataRows.slice(0, 5).map((row) => Object.fromEntries(headers.map((header, index) => {
    const duplicatesBefore = headers.slice(0, index).filter((candidate) => candidate === header).length;
    return [duplicatesBefore === 0 ? header : `${header} [column ${index + 1}]`, text(row[index])];
  })));
  const distinctSampleValues = Object.fromEntries(headers.slice(0, 200).map((_, columnIndex) => {
    const distinct = new Map<string, string>();
    for (const row of dataRows) {
      const value = text(row[columnIndex]);
      if (!value || distinct.size >= 25) continue;
      const normalized = value.toLocaleLowerCase();
      if (!distinct.has(normalized)) distinct.set(normalized, value);
    }
    return [columnIndex, [...distinct.values()]];
  }));
  return {
    headerRowNumber: headerIndex + 1,
    headerCandidates: matrix.slice(0, scanLimit).map((row, index) => ({ rowNumber: index + 1, values: row.map(text).slice(0, 12) })),
    headers,
    rowCount: dataRows.length,
    sampleRows,
    distinctSampleValues,
    mappingSuggestions: inferMappings(headers, dataRows, name),
  };
}
