import type { MigrationSheetRole } from "./types";

export type MappingSuggestion = {
  sourceHeader: string;
  canonicalField: string | null;
  confidence: "high" | "review" | "unmapped";
  reason: string;
};

export type WorkbookSheetStructure = {
  headerRowNumber: number;
  headers: string[];
  rowCount: number;
  sampleRows: Array<Record<string, string>>;
  mappingSuggestions: MappingSuggestion[];
};

const aliases: Record<string, string[]> = {
  party_code: ["party code", "supplier code", "supplier no", "vendor code", "vendor id", "customer code", "customer id", "client code", "company code", "party id"],
  party_name: ["party name", "supplier name", "vendor name", "customer name", "client name", "account name", "company name", "organization name", "organisation name"],
  party_role: ["party role", "supplier type", "vendor type", "customer type", "party type", "account type", "role"],
  item_code: ["item code", "item id", "item ref", "item no", "item number", "sku", "part", "part no", "part number", "product code", "product no", "material code", "material no", "stock code", "article number"],
  item_name: ["item name", "item description", "item desc", "product name", "product description", "product desc", "description", "material name", "material description"],
  quantity: ["quantity", "qty", "on hand", "on hand qty", "stock qty", "stock balance", "current stock", "available qty", "ending stock", "ending balance", "received qty", "issued qty", "pcs", "units"],
  uom: ["uom", "unit", "unit of measure", "base unit", "stock unit", "measure"],
  volume_cbm: ["volume cbm", "item volume cbm", "cbm per unit", "cbm unit", "cbm/unit", "cbm", "unit cbm", "volume per unit", "cubic metres", "cubic meters"],
  spq: ["spq", "standard pack quantity", "pack size", "units per carton", "units carton", "quantity carton", "pcs per carton", "pcs carton", "pieces per carton", "pieces carton", "pieces per box", "pcs per box", "units per box", "carton quantity"],
  movement_date: ["date", "trans date", "transaction date", "movement date", "posting date", "document date", "received date", "receipt date", "issue date", "dispatch date", "delivery date"],
  owner_party: ["owner", "owner party", "stock owner", "inventory owner", "supplier", "vendor", "consignor"],
  counterparty: ["counterparty", "customer", "buyer", "recipient", "destination party"],
  lot_number: ["lot", "lot id", "lot no", "lot number", "batch", "batch no", "batch number"],
  location: ["location", "location label", "storage location", "storage bin", "rack location", "warehouse location", "warehouse", "bin", "bin location"],
  zone: ["zone", "zone code", "warehouse zone", "area"],
  rack: ["rack", "rack no", "rack number", "rack code"],
  level: ["level", "shelf", "shelf level", "rack level"],
  position: ["position", "slot", "rack position", "bin position"],
  location_type: ["location type", "storage type"],
  max_cbm_capacity: ["max cbm capacity", "capacity cbm", "max capacity cbm", "capacity"],
  reference: ["reference", "reference no", "document ref", "doc ref", "document no", "document number", "transaction no", "transaction number", "invoice no", "receipt no", "purchase order no", "po number"],
  price: ["price", "unit price", "unit cost", "selling price", "sell price", "sales rate", "rate", "unit rate"],
};

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function key(value: string): string {
  const tokenAliases: Record<string, string> = { no: "number", num: "number", nbr: "number", qty: "quantity", qnty: "quantity", qtty: "quantity", quantitiy: "quantity", quanitity: "quantity", descr: "description", desc: "description", descripton: "description", prod: "product", itm: "item", mat: "material", invt: "inventory", loc: "location", loction: "location", locaton: "location", ref: "reference", supp: "supplier", vend: "vendor", cust: "customer", trans: "transaction", mfg: "manufacture", exp: "expiry" };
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
  const sheetKey = key(sheetName);
  const headerKeys = allHeaders.map(key);
  const partyMaster = role === "master_data" && (/party|supplier|vendor|customer|client|organization|organisation/.test(sheetKey) || headerKeys.some((value) => ["party role", "supplier type", "vendor type", "customer type", "party type", "role"].includes(value)));
  const itemMaster = role === "master_data" && (/item|product|material|sku/.test(sheetKey) || headerKeys.some((value) => ["spq", "volume cbm", "unit of measure", "uom", "item code", "product code", "part number"].includes(value)));
  const locationMaster = role === "master_data" && (/location|rack|warehouse|bin/.test(sheetKey) || headerKeys.some((value) => ["zone", "rack", "location type", "max cbm capacity", "capacity cbm"].includes(value)));
  if (normalized === "code" && itemMaster) return { field: "item_code", confidence: "review", reason: "This is a code column on an item master sheet." };
  if (normalized === "code" && partyMaster) return { field: "party_code", confidence: "review", reason: "This is a code column on a party master sheet." };
  if (normalized === "name" && itemMaster) return { field: "item_name", confidence: "review", reason: "This is a name column on an item master sheet." };
  if (normalized === "name" && partyMaster) return { field: "party_name", confidence: "review", reason: "This is a name column on a party master sheet." };
  if (normalized === "name" && locationMaster) return { field: "location", confidence: "review", reason: "This is a name column on a location master sheet." };
  if (role === "opening_snapshot" && /^(supplier|vendor|owner)( name| code| id| number)?$/.test(normalized)) return { field: "owner_party", confidence: "review", reason: "This identifies the owner of opening stock." };
  if (["incoming_history", "outgoing_history"].includes(role ?? "") && /^(customer|buyer|recipient|supplier|vendor|counterparty|party)( code| id| number)$/.test(normalized)) {
    return { field: "counterparty", confidence: "review", reason: "This identifies the other party by its code on a movement history sheet." };
  }
  if (["incoming_history", "outgoing_history"].includes(role ?? "") && /^(customer|buyer|recipient|supplier|vendor|counterparty|party) name$/.test(normalized)) {
    return { field: "counterparty", confidence: "review", reason: "This identifies the other party on a movement history sheet." };
  }
  if (partyMaster && ["supplier", "vendor", "customer", "party", "organization", "organisation"].includes(normalized)) {
    return { field: "party_name", confidence: "review", reason: "This column identifies a party on a party master sheet." };
  }
  const exact = aliasIndex.get(normalized);
  if (exact) return { field: exact, confidence: "high", reason: `Header matches ${exact.replaceAll("_", " ")}.` };

  const tokens = new Set(normalized.split(" "));
  const has = (...words: string[]) => words.some((word) => tokens.has(word));
  if (has("date", "dated", "postingdate", "transactiondate")) return { field: "movement_date", confidence: "review", reason: "Header indicates a date field." };
  if (has("lot", "batch") && has("no", "number", "id", "ref", "code")) return { field: "lot_number", confidence: "review", reason: "Header indicates a lot or batch identifier." };
  if (has("item", "sku", "part", "product", "material") && has("code", "no", "number", "id", "ref")) return { field: "item_code", confidence: "review", reason: "Header combines an item label with an identifier." };
  if (has("sku") || (has("stock") && has("code", "number", "id"))) return { field: "item_code", confidence: "review", reason: "Header indicates an inventory item identifier." };
  if (has("item", "product", "material", "part") && values.filter(looksLikeItemCode).length >= Math.ceil(values.filter(Boolean).length * 0.7) && values.filter(Boolean).length >= 2) return { field: "item_code", confidence: "review", reason: "Sample values look like item identifiers." };
  if (has("item", "sku", "part", "product", "material") && has("name", "description", "desc")) return { field: "item_name", confidence: "review", reason: "Header combines an item label with a description." };
  if (has("pack") && has("quantity", "unit", "piece", "carton", "box")) return { field: "spq", confidence: "review", reason: "Header indicates the standard quantity packed in a unit." };
  if (has("qty", "quantity", "stock", "onhand", "balance") && !has("price", "cost", "rate")) return { field: "quantity", confidence: "review", reason: "Header indicates a stock quantity." };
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
  if (nonEmpty.length >= 2 && nonEmpty.filter(looksLikeDate).length / nonEmpty.length >= 0.8) {
    return { field: "movement_date", confidence: "review", reason: "Sample values are consistently dates." };
  }
  return null;
}

function inferMappings(headers: string[], dataRows: unknown[][], sheetName: string): MappingSuggestion[] {
  const role = detectSheetRole(sheetName, headers);
  const proposed = headers.map((sourceHeader, column) => ({
    sourceHeader,
    match: suggestField(sourceHeader, dataRows.slice(0, 8).map((row) => text(row[column])), sheetName, role, headers),
  }));
  const fieldCounts = new Map<string, number>();
  for (const match of proposed) if (match.match) fieldCounts.set(match.match.field, (fieldCounts.get(match.match.field) ?? 0) + 1);
  return proposed.map(({ sourceHeader, match }) => {
    if (!match) return { sourceHeader, canonicalField: null, confidence: "unmapped", reason: "No reliable WIMS field match; values will stay in the source record." };
    if (fieldCounts.get(match.field) !== 1) return { sourceHeader, canonicalField: null, confidence: "review", reason: `Several columns could be ${match.field.replaceAll("_", " ")}; none is chosen automatically.` };
    return { sourceHeader, canonicalField: match.field, confidence: match.confidence, reason: match.reason };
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
  if (/\b(outgoing|withdrawal|dispatch|shipment|sales history|issued stock)\b/.test(source)) return "outgoing_history";
  if (/\b(incoming|receiving|receipt|grn|purchase receipt)\b/.test(source)) return "incoming_history";
  if (/\b(opening|on hand|stock balance|inventory balance|ending stock)\b/.test(source)) return "opening_snapshot";
  const headerSet = new Set(headers.map(key));
  const hasItemIdentity = [...headerSet].some((value) => /\b(item|product|material|sku|part)\b/.test(value)) || headerSet.has("item code") || headerSet.has("product code");
  const hasMovementShape = [...headerSet].some((value) => ["quantity", "qty", "lot", "lot number", "batch", "location", "storage location"].includes(value));
  if (hasMovementShape && hasItemIdentity && ![...headerSet].some((value) => /\b(date|dated)\b/.test(value))) return "opening_snapshot";
  if (/\b(parties|suppliers|vendors|customers|items|products|locations|racks|master data)\b/.test(key(name))) return "master_data";
  if (headerSet.has("role") && [...headerSet].some((value) => ["code", "party code", "supplier code", "customer code"].includes(value)) && [...headerSet].some((value) => ["name", "party name", "supplier name", "customer name"].includes(value))) return "master_data";
  if (["spq", "volume cbm", "unit of measure", "uom"].some((value) => headerSet.has(value)) && [...headerSet].some((value) => ["code", "item code", "product code"].includes(value))) return "master_data";
  if (["zone", "rack", "location type", "max cbm capacity"].some((value) => headerSet.has(value))) return "master_data";
  if (/\b(reference|archive|notes|reconciliation)\b/.test(key(name))) return "reconciliation_evidence";
  return undefined;
}

export function inspectSheetMatrix(name: string, matrix: unknown[][]): WorkbookSheetStructure {
  const scanLimit = Math.min(matrix.length, 30);
  let headerIndex = -1;
  let bestScore = -Infinity;
  for (let index = 0; index < scanLimit; index += 1) {
    const score = candidateScore(matrix[index] ?? [], matrix.slice(index + 1, index + 4));
    if (score > bestScore) {
      bestScore = score;
      headerIndex = index;
    }
  }
  if (headerIndex < 0) {
    return {
      headerRowNumber: 0,
      headers: [],
      rowCount: 0,
      sampleRows: [],
      mappingSuggestions: [],
    };
  }
  const headerValues = matrix[headerIndex] ?? [];
  const width = Math.max(headerValues.length, ...matrix.slice(headerIndex + 1).map((row) => row.length), 0);
  const headers = Array.from({ length: width }, (_, index) => text(headerValues[index]) || `Column ${index + 1}`);
  const dataRows = matrix.slice(headerIndex + 1).filter((row) => row.some((value) => text(value) !== ""));
  const sampleRows = dataRows.slice(0, 5).map((row) => Object.fromEntries(headers.map((header, index) => [header, text(row[index])]))) ;
  return {
    headerRowNumber: headerIndex + 1,
    headers,
    rowCount: dataRows.length,
    sampleRows,
    mappingSuggestions: inferMappings(headers, dataRows, name),
  };
}
