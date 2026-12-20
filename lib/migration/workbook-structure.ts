import type { MigrationSheetRole } from "./types";

export type MappingSuggestion = {
  sourceHeader: string;
  canonicalField: string;
  confidence: "high" | "review";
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
  party_code: ["party code", "supplier code", "vendor code", "customer code", "company code", "party id"],
  party_name: ["party name", "supplier name", "vendor name", "customer name", "company name", "organization name", "organisation name"],
  party_role: ["party role", "supplier type", "vendor type", "customer type", "party type", "role"],
  item_code: ["item code", "item no", "item number", "sku", "part", "part no", "part number", "product code", "material code", "stock code"],
  item_name: ["item name", "item description", "product name", "product description", "description", "material description"],
  quantity: ["quantity", "qty", "on hand", "on hand qty", "stock qty", "available qty", "ending stock", "received qty", "issued qty", "pcs", "units"],
  uom: ["uom", "unit", "unit of measure", "measure"],
  volume_cbm: ["volume cbm", "cbm", "unit cbm", "volume per unit", "cubic metres"],
  spq: ["spq", "standard pack quantity", "units per carton", "pcs per carton", "pieces per box", "units per box", "carton quantity"],
  movement_date: ["date", "transaction date", "movement date", "posting date", "document date", "received date", "receipt date", "issue date", "dispatch date"],
  owner_party: ["owner", "owner party", "stock owner", "inventory owner", "supplier", "vendor", "consignor"],
  counterparty: ["counterparty", "customer", "buyer", "recipient", "destination party"],
  lot_number: ["lot", "lot no", "lot number", "batch", "batch no", "batch number"],
  location: ["location", "location label", "storage location", "rack location", "warehouse location", "bin", "bin location"],
  zone: ["zone", "warehouse zone", "area"],
  rack: ["rack", "rack no", "rack number"],
  level: ["level", "shelf", "shelf level"],
  position: ["position", "slot", "rack position"],
  location_type: ["location type", "storage type"],
  max_cbm_capacity: ["max cbm capacity", "capacity cbm", "max capacity cbm", "capacity"],
  reference: ["reference", "reference no", "document no", "document number", "transaction no", "transaction number", "invoice no", "receipt no"],
  price: ["price", "unit price", "selling price", "sell price", "rate", "unit rate"],
};

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function key(value: string): string {
  return value.toLocaleLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const aliasIndex = new Map<string, string>();
for (const [field, names] of Object.entries(aliases)) {
  for (const name of [field, ...names]) aliasIndex.set(key(name), field);
}

function inferMappings(headers: string[]): MappingSuggestion[] {
  const proposed = headers.flatMap((sourceHeader) => {
    const canonicalField = aliasIndex.get(key(sourceHeader));
    return canonicalField ? [{ sourceHeader, canonicalField }] : [];
  });
  const fieldCounts = new Map<string, number>();
  for (const match of proposed) fieldCounts.set(match.canonicalField, (fieldCounts.get(match.canonicalField) ?? 0) + 1);
  return proposed.map(({ sourceHeader, canonicalField }) => {
    const ambiguous = fieldCounts.get(canonicalField) !== 1;
    return {
      sourceHeader,
      canonicalField,
      confidence: ambiguous ? "review" : "high",
      reason: ambiguous ? "More than one source column looks like this field; choose the correct one." : `Header matches the ${canonicalField.replaceAll("_", " ")} field.`,
    };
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
  if (/\b(parties|suppliers|vendors|customers|items|products|locations|racks|master data)\b/.test(key(name))) return "master_data";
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
    mappingSuggestions: inferMappings(headers),
  };
}
