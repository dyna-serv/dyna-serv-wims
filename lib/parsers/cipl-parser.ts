import * as XLSX from "xlsx";

export interface ParsedCiplRow {
  itemCode?: string;
  customerItemCode?: string;
  description?: string;
  lotNumber?: string;
  mfgDate?: string;
  expiryDate?: string;
  expectedQty?: number;
  /** Source package count, retained only as import metadata; WRR stores total units. */
  packageCount?: number;
  spq?: number;
  cbm?: number;
  uom?: string;
  remarks?: string;
  disposition?: "store" | "inspect";
}

export interface CiplParseResult {
  ok: boolean;
  fileName: string;
  header: {
    ciplReference?: string;
    invoiceDate?: string;
    mawbMbl?: string;
    ipNumber?: string;
    vendorOrganization?: string;
  };
  rows: ParsedCiplRow[];
  errors: string[];
  warnings: string[];
  spreadsheet?: {
    sheetNames: string[];
    sheetName: string;
    headerRowIndex: number;
    columns: Array<{ index: number; label: string }>;
    columnMap: Partial<Record<CiplColumn, number>>;
  };
}

export interface CiplImportOptions {
  sheetName?: string;
  headerRowIndex?: number;
  columnMap?: Partial<Record<CiplColumn, number>>;
}

// Excel's day-zero. Serial 1 is 1900-01-01, and the format carries Lotus
// 1-2-3's non-existent 1900-02-29, so the epoch is 1899-12-30.
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);
// Serial for 9999-12-31 — anything beyond is not a date this system accepts.
const EXCEL_MAX_SERIAL = 2958465;

const pad = (value: number): string => String(value).padStart(2, "0");

/**
 * Normalizes a manufacture/expiry cell to `YYYY-MM-DD`.
 *
 * Date cells arrive as a raw Excel serial number (see the read options in
 * parseCiplExcel), which previously reached the WRR form as a digit string
 * such as "46239" and was then evaluated by the expiry policy as if it were a
 * date. A `Date` is also accepted, for a caller that supplies one directly.
 *
 * Anything else is passed through as trimmed text for operator review, since a
 * CIPL may legitimately carry a free-form date the operator must correct.
 */
function isoDateFrom(value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;

  if (value instanceof Date || (typeof value === "object" && typeof (value as Date).getTime === "function")) {
    const date = value as Date;
    if (Number.isNaN(date.getTime())) return undefined;
    // SheetJS builds these in local time, so local components are the date the
    // worksheet displays; toISOString() would shift it a day either way.
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= EXCEL_MAX_SERIAL) {
    const date = new Date(EXCEL_EPOCH_UTC + Math.round(value) * 86_400_000);
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }

  return String(value).trim() || undefined;
}

/**
 * Reads a numeric cell, warning the operator instead of dropping the value.
 *
 * A quantity written "1,200" used to become NaN and leave `expectedQty`
 * undefined with nothing on screen to say a number had been lost. Thousands
 * separators are stripped first (as lib/parsers/dra-parser.ts does), and a
 * cell that still is not a number produces a per-row warning naming the
 * source row, so the review surface can point at it.
 */
function numberFrom(
  value: unknown,
  field: string,
  sourceRow: number,
  warnings: string[],
): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(String(value).trim().replace(/,/g, ""));
  if (Number.isFinite(parsed)) return parsed;
  warnings.push(`Row ${sourceRow}: ${field} is not a number. Correct this quantity in the import review.`);
  return undefined;
}

/**
 * True when a row is a summary, footer, or HS-code breakdown line rather than
 * a line item.
 *
 * Footer signatures and totals can appear in later cells, so inspect the full
 * row for specific footer labels. Avoid matching ordinary descriptions such
 * as "TOTAL MIX CAP".
 */
function isSummaryRow(row: unknown[]): boolean {
  return row.some((cell) => {
    const label = String(cell ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    return /^(?:\(actual\)\s*)?(?:sub)?total\s*(?:qty|quantity|amount)?\s*:?$/.test(label) ||
      /^(?:prepared|inspected|checked|approved|authorized)\s+by\s*:?$/.test(label) ||
      /^page\s*\d*(?:\s+of\s+\d+)?\s*$/i.test(label) ||
      label.startsWith("hs code") || label.startsWith("incoterms") || label.includes("computer-generated");
  });
}

/** Identifies a secondary, aggregated footer table beneath the item table. */
function isSecondarySummaryHeader(row: unknown[]): boolean {
  const labels = row.map((cell) => String(cell ?? "").trim().toLowerCase().replace(/\s+/g, " "));
  const hasHsCode = labels.some((label) => /^(?:hs\s*code|harmonized\s+system\s+code)$/.test(label));
  const hasDescription = labels.some((label) => /^(?:description|descriptions|goods\s+description)$/.test(label));
  const hasQuantity = labels.some((label) => /^(?:qty|quantity|total\s+qty|total\s+quantity)$/.test(label));
  return hasHsCode && hasDescription && hasQuantity;
}

export type CiplColumn =
  | "lineNo" | "itemCode" | "customerItemCode" | "description" | "lotNumber"
  | "mfgDate" | "expiryDate" | "cbm" | "spq" | "noOfPackages" | "expectedQty"
  | "uom" | "remarks";

/**
 * Resolves one header label to the field it supplies. Order is precedence:
 * the first test that matches wins, so narrower labels are tested before the
 * broader ones that would otherwise swallow them.
 */
function columnFor(label: string): CiplColumn | undefined {
  const val = label.toLowerCase().replace(/\s+/g, " ").trim();
  if (!val) return undefined;

  // Line/index columns first, so an index headed "Item" cannot claim the
  // item-code slot ahead of the real part-number column beside it.
  if (["item", "item no", "item no.", "no", "no.", "#", "sr", "sr no", "s/n", "sl", "sl no", "line", "line no", "seq"].includes(val)) return "lineNo";

  if (
    val.includes("description") || val.includes("item name") || val.includes("product name") ||
    val.includes("desc") || val.includes("goods desc") || val.includes("material desc") ||
    val === "spec" || val.includes("specification") || val.includes("device name")
  ) return "description";

  if (
    val.includes("customer item") || val.includes("cust item") || val.includes("cust p/n") ||
    val.includes("cust pn") || val.includes("customer pn") || val.includes("customer p/n") || val.includes("client item") ||
    val.includes("customer part") || val.includes("buyer item") || val.includes("buyer part") ||
    val.includes("drawing no") || val.includes("oem part") || val.includes("cust part #") ||
    val.includes("cust part no")
  ) return "customerItemCode";

  if (
    val.includes("item code") || val.includes("sku") || val.includes("ubot") ||
    val.includes("dsgc item") || val.includes("supplier item") || val.includes("part no") ||
    val.includes("part number") || val.includes("part #") || val.includes("material code") ||
    val.includes("material no") || val === "material" || val.includes("product code") ||
    val.includes("catalog no") || val.includes("cat #") ||
    (val.includes("p/n") && !val.includes("cust")) ||
    (val.includes("pn") && !val.includes("cust") && !val.includes("desc"))
  ) return "itemCode";

  if (
    val.includes("shipping lot") || val.includes("lot no") || val.includes("lot number") ||
    val.includes("lot #") || val.includes("batch no") || val.includes("batch number") ||
    val.includes("batch #") || val.includes("lot") || val.includes("batch") ||
    val.includes("date code") || val === "d/c"
  ) return "lotNumber";

  if (
    val.includes("mfd") || val.includes("mfg date") || val.includes("mfg") ||
    val.includes("manufacture") || val.includes("production date") || val.includes("date of mfg")
  ) return "mfgDate";

  if (val.includes("expiry") || val.includes("exp date") || val.includes("expiration") || val.includes("shelf life")) return "expiryDate";

  if (val.includes("cbm") || val.includes("unit cbm") || val.includes("total cbm") || val.includes("volume") || val.includes("m3")) return "cbm";

  // Pack size before carton count, exactly as lib/parsers/dra-parser.ts orders
  // them. Several pack-size headers ("PCS/CTN", "Units/CTN", "Standard Pkg")
  // contain a carton-count substring, so the broader test must not get first
  // refusal — it would record a pack size as a number of cartons and leave SPQ
  // unmapped, which also blocks the total-units derivation below.
  if (
    val.includes("spq") || val.includes("pcs/ctn") || val.includes("pcs per ctn") ||
    val.includes("pcs/carton") || val.includes("pcs per carton") || val.includes("pcs per box") ||
    val.includes("pcs/box") || val.includes("qty/box") || val.includes("units/ctn") ||
    val.includes("standard pkg") || val.includes("std pkg") || val.includes("standard package")
  ) return "spq";

  if (
    val.includes("no. of packages") || val.includes("total packages") || val.includes("package count") ||
    val.includes("box count") || val.includes("boxes") || val.includes("carton count") ||
    val.includes("cartons") || val.includes("ctn") || val.includes("ctns") ||
    val.includes("no of ctn") || val.includes("no. of pkg") || val.includes("pkgs") ||
    val.includes("package") || val.includes("pkg")
  ) return "noOfPackages";

  if (
    val.includes("total qty") || val.includes("expected qty") || val.includes("expected") ||
    val.includes("received qty") || val.includes("ship qty") ||
    val.includes("shipped qty") || val.includes("order qty") || val.includes("ordered qty") ||
    val.includes("delivery qty") || val.includes("billing qty") || val.includes("bal qty") ||
    val.includes("balance qty") || val === "qnty" || val.includes("qnty") || val === "qty" || val === "quantity" || val.includes("quantity") ||
    val.includes("amount (pcs)") || val.includes("total pcs") || val === "pcs"
  ) return "expectedQty";

  if (val.includes("uom") || val === "u/m" || val.includes("unit of measure") || val === "unit" || val.includes("measurement") || val.includes("base unit")) return "uom";

  if (val.includes("remark") || val.includes("note") || val.includes("comment")) return "remarks";

  return undefined;
}

/** UBoT P/N is the customer-facing code on these CIPL workbooks. */
function isUbotPartNumberHeader(top: unknown, sub?: unknown): boolean {
  const label = `${String(top ?? "")} ${String(sub ?? "")}`
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return /\bubot\b/.test(label) && /(?:p\s*\/\s*n|part\s*(?:no\.?|number|#))/.test(label);
}

function isMetadataLabel(value: string): boolean {
  const label = value.trim().replace(/\s+/g, " ");
  return /^(?:INVOICE|CIPL|REF(?:ERENCE)?)(?:\s*(?:#|NO\.?|NUM(?:BER)?|REF(?:ERENCE)?))?\s*[:.-]?$/i.test(label) ||
    /^(?:MAWB(?:\s*\/\s*MBL)?|MBL|WAYBILL|BILL OF LADING)(?:\s*(?:#|NO\.?|NUM(?:BER)?))?\s*[:.-]?$/i.test(label) ||
    /^(?:IP|IMPORT\s*PERMIT)(?:\s*(?:#|NO\.?|NUM(?:BER)?))?\s*[:.-]?$/i.test(label) ||
    /^(?:SHIPPING\s+)?LOT(?:\s*(?:#|NO\.?|NUMBER))?\s*[:.-]?$/i.test(label);
}

/**
 * True when a unit of measure names a shipping container rather than a base
 * unit, which means a quantity carried alongside it counts cartons, not pieces.
 */
export function isCartonUom(uom: string | undefined): boolean {
  return /^(?:box(?:es)?|ctns?|cartons?|pkgs?|packages?|plt|pallets?)$/i.test((uom ?? "").trim());
}

/**
 * Parses Commercial Invoice & Packing List (CIPL) files in Excel (.xlsx, .xls, .csv) or PDF (.pdf) format.
 */
export async function parseCiplDocument(buffer: Buffer, fileName: string, options: CiplImportOptions = {}): Promise<CiplParseResult> {
  const ext = fileName.slice(((fileName.lastIndexOf(".") - 1) >>> 0) + 2).toLowerCase();

  if (ext === "pdf") {
    return parseCiplPdf(buffer, fileName);
  } else if (["xlsx", "xls", "csv"].includes(ext)) {
    return parseCiplExcel(buffer, fileName, options);
  } else {
    return {
      ok: false,
      fileName,
      header: {},
      rows: [],
      errors: [`Unsupported file format .${ext}. Please upload an Excel (.xlsx, .xls, .csv) or PDF (.pdf) file.`],
      warnings: [],
    };
  }
}

async function parseCiplExcel(buffer: Buffer, fileName: string, options: CiplImportOptions): Promise<CiplParseResult> {
  const result: CiplParseResult = {
    ok: true,
    fileName,
    header: {},
    rows: [],
    errors: [],
    warnings: [],
  };

  try {
    // Deliberately NOT `cellDates: true`. SheetJS builds those Date objects by
    // subtracting the host timezone offset and rounding, so on a UTC+8 host a
    // cell showing 2026-08-05 comes back as 2026-08-04T15:59:17Z — a silent
    // one-day shift for every warehouse outside UTC. The raw serial is exact,
    // so dates are converted from it in isoDateFrom() instead.
    const workbook = XLSX.read(buffer, { type: "buffer" });
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      result.ok = false;
      result.errors.push("The uploaded Excel workbook contains no worksheets.");
      return result;
    }

    if (options.sheetName !== undefined && !workbook.SheetNames.includes(options.sheetName)) {
      result.ok = false;
      result.errors.push("The selected worksheet is unavailable. Select a worksheet from this workbook.");
      return result;
    }

    // Look for preferred sheets: "Invoice", "Packing List", "CIPL", or default to first sheet
    let targetSheetName = options.sheetName && workbook.SheetNames.includes(options.sheetName) ? options.sheetName : workbook.SheetNames[0];
    for (const name of options.sheetName ? [] : workbook.SheetNames) {
      const lower = name.toLowerCase();
      if (lower.includes("invoice") || lower.includes("cipl") || lower.includes("packing")) {
        targetSheetName = name;
        break;
      }
    }

    const worksheet = workbook.Sheets[targetSheetName];
    const rawRows: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null });

    if (!rawRows || rawRows.length === 0) {
      result.ok = false;
      result.errors.push(`Sheet "${targetSheetName}" contains no data.`);
      return result;
    }
    if (options.headerRowIndex !== undefined && (!Number.isInteger(options.headerRowIndex) || options.headerRowIndex < 0 || options.headerRowIndex >= rawRows.length)) {
      result.ok = false;
      result.errors.push("The selected header row is outside this worksheet. Review the spreadsheet headers and try again.");
      return result;
    }

    let headerRowIndex = -1;
    const colMap: Record<string, number> = {};
    let bestHeaderRowIndex = -1;
    let bestColMap: Record<string, number> = {};
    let bestScore = 0;
    let bestDirectScore = 0;

    // Scan top 30 rows for metadata (Invoice #, Date, Vendor) and find column headers
    for (let r = 0; r < Math.min(rawRows.length, 30); r++) {
      const row = rawRows[r] || [];
      // Extract Invoice Reference
      if (!result.header.ciplReference) {
        for (let c = 0; c < row.length; c++) {
          const cellStr = String(row[c] ?? "").trim();
          const match = cellStr.match(/(?:INVOICE|CIPL|REF)\s*(?:#|NO|NUM|NUMBER|REF|REFERENCE)?\s*[:.-]\s*([A-Z0-9_-]{3,})/i);
          if (match && match[1] && !/^(no|num|number|ref|reference|form|advice|list)$/i.test(match[1])) {
            result.header.ciplReference = match[1];
            break;
          } else if (isMetadataLabel(cellStr)) {
            const nextCell = String(row[c + 1] ?? "").trim();
            if (nextCell && !isMetadataLabel(nextCell) && !columnFor(nextCell) && !/^(no|num|number|ref|reference|form|advice|list)$/i.test(nextCell)) {
              result.header.ciplReference = nextCell;
              break;
            }
          }
        }
      }

      // Extract Date
      if (!result.header.invoiceDate) {
        for (let c = 0; c < row.length; c++) {
          const cellStr = String(row[c] ?? "").trim();
          const dateMatch = cellStr.match(/^(?:INVOICE\s+DATE|CIPL\s+DATE|DATE)\s*[:.-]\s*([0-9A-Z-/.]+)$/i);
          if (dateMatch && dateMatch[1] && dateMatch[1].length >= 4) {
            result.header.invoiceDate = dateMatch[1];
            break;
          }
        }
      }

      // Extract IP Number (Import Permit)
      if (!result.header.ipNumber) {
        for (let c = 0; c < row.length; c++) {
          const cellStr = String(row[c] ?? "").trim();
          const ipMatch = cellStr.match(/^(?:IP|IMPORT\s*PERMIT)\s*(?:#|NO|NUM)?\s*(?::|\.|-|\s)\s*([A-Z0-9_-]{3,})$/i);
          if (ipMatch && ipMatch[1] && !/^(no|num|number|ref|permit)$/i.test(ipMatch[1])) {
            result.header.ipNumber = ipMatch[1];
            break;
          }
        }
      }

      // Extract MAWB / MBL
      if (!result.header.mawbMbl) {
        for (let c = 0; c < row.length; c++) {
          const cellStr = String(row[c] ?? "").trim();
          const mawbMatch = cellStr.match(/^(?:MAWB(?:\s*\/\s*MBL)?|MBL|WAYBILL|BL|BILL\s*OF\s*LADING)\s*(?:#|NO|NUM)?\s*(?::|\.|-|\s)\s*([A-Z0-9_-]{3,})$/i);
          if (mawbMatch && mawbMatch[1] && !/^(no|num|number|ref|lading)$/i.test(mawbMatch[1])) {
            result.header.mawbMbl = mawbMatch[1];
            break;
          }
        }
      }

      // Check if this row or combined next row can serve as column headers.
      // A blank row is never one: it would otherwise borrow the labels from the
      // row below through the combined label and win the scan on an earlier
      // index, leaving the real header row to be read as a data row.
      if (!row.some((cell) => String(cell ?? "").trim() !== "")) continue;

      const nextRow = rawRows[r + 1] || [];
      const candidateColMap: Record<string, number> = {};

      for (let c = 0; c < Math.max(row.length, nextRow.length); c++) {
        const topVal = String(row[c] ?? "").trim().toLowerCase();
        const subVal = String(nextRow[c] ?? "").trim().toLowerCase();
        // A header may be split across two rows ("UBoT" above "P/N"), so the
        // combined label is tried as a fallback. The top cell is tried first
        // because a combined label defeats every exact-match synonym: a
        // single-row header followed straight by data used to join "Item" to
        // the first data value and leave the column unmapped.
        const field = columnFor(topVal) ?? columnFor(`${topVal} ${subVal}`.trim());
        if (field && candidateColMap[field] === undefined) candidateColMap[field] = c;
        // Keep UBoT P/N available as the source item code for catalog matching,
        // and copy that same source value into the WRR's customer item code.
        // The separate Cust P/N field in these workbooks is not the requested
        // customer code, so this deterministic mapping takes precedence.
        if (isUbotPartNumberHeader(topVal, subVal)) {
          if (candidateColMap.itemCode === undefined) candidateColMap.itemCode = c;
          candidateColMap.customerItemCode = c;
        }
      }

      // Check if candidate header has both item indicator and quantity indicator.
      // A line-number column counts, because a table whose only code column is
      // headed "Item" is promoted below.
      const hasItem =
        candidateColMap["itemCode"] !== undefined ||
        candidateColMap["customerItemCode"] !== undefined ||
        candidateColMap["description"] !== undefined ||
        candidateColMap["lineNo"] !== undefined;
      const hasQty =
        candidateColMap["expectedQty"] !== undefined ||
        candidateColMap["noOfPackages"] !== undefined;

      const recognizedCount = Object.keys(candidateColMap).length;
      const directScore = new Set(row.map((cell) => columnFor(String(cell ?? "").trim())).filter(Boolean)).size;
      if (hasItem && hasQty && (directScore > bestDirectScore || (directScore === bestDirectScore && recognizedCount > bestScore))) {
        bestScore = recognizedCount;
        bestDirectScore = directScore;
        bestHeaderRowIndex = r;
        bestColMap = candidateColMap;
      }
    }

    if (bestHeaderRowIndex === -1 && options.headerRowIndex === undefined) {
      // Unknown headers never fall back to fixed column positions — the same
      // rule specs/08…/design.md §3.2 states for the DRA import. Guessing
      // positions presents arbitrary columns of an unrecognized spreadsheet to
      // the operator as item codes and quantities.
      const fallbackHeader = rawRows.findIndex((row) => row.filter((cell) => String(cell ?? "").trim() !== "").length >= 2);
      if (fallbackHeader >= 0) result.spreadsheet = {
        sheetNames: workbook.SheetNames, sheetName: targetSheetName, headerRowIndex: fallbackHeader,
        columns: (rawRows[fallbackHeader] ?? []).map((cell, index) => ({ index, label: String(cell ?? "").trim() || `Column ${XLSX.utils.encode_col(index)}` })),
        columnMap: {},
      };
      result.warnings.push(
        "The line item table could not be identified in this file. Upload a CIPL whose table has column headers such as Item Code and Quantity, or enter the expected lines manually.",
      );
      return result;
    }

    headerRowIndex = options.headerRowIndex ?? bestHeaderRowIndex;
    if (!Number.isInteger(headerRowIndex) || headerRowIndex < 0 || headerRowIndex >= rawRows.length) headerRowIndex = bestHeaderRowIndex;
    const sourceColumnCount = Math.max(...rawRows.map((row) => row.length));
    const configuredIndexes = Object.values(options.columnMap ?? {});
    if (configuredIndexes.some((index) => !Number.isInteger(index) || index < 0 || index >= sourceColumnCount) || new Set(configuredIndexes).size !== configuredIndexes.length) {
      result.ok = false;
      result.errors.push("The selected columns are invalid. Choose a different existing source column for each field.");
      return result;
    }
    Object.assign(colMap, options.columnMap ?? (headerRowIndex === bestHeaderRowIndex ? bestColMap : {}));
    if (options.headerRowIndex !== undefined && options.columnMap === undefined) {
      const top = rawRows[headerRowIndex] ?? [];
      const bottom = rawRows[headerRowIndex + 1] ?? [];
      for (let c = 0; c < Math.max(top.length, bottom.length); c++) {
        const topLabel = String(top[c] ?? "");
        const subLabel = String(bottom[c] ?? "");
        const field = columnFor(topLabel) ?? columnFor(`${topLabel} ${subLabel}`.trim());
        if (field && colMap[field] === undefined) colMap[field] = c;
        if (isUbotPartNumberHeader(topLabel, subLabel)) {
          if (colMap.itemCode === undefined) colMap.itemCode = c;
          colMap.customerItemCode = c;
        }
      }
    }
    result.spreadsheet = {
      sheetNames: workbook.SheetNames, sheetName: targetSheetName, headerRowIndex,
      columns: Array.from({ length: Math.max(rawRows[headerRowIndex]?.length ?? 0, rawRows[headerRowIndex + 1]?.length ?? 0) }, (_, index) => ({
        index, label: String(rawRows[headerRowIndex]?.[index] ?? rawRows[headerRowIndex + 1]?.[index] ?? "").trim() || `Column ${XLSX.utils.encode_col(index)}`,
      })),
      columnMap: colMap as Partial<Record<CiplColumn, number>>,
    };

    // Some WRR sheets put document-level values in the first data row under
    // adjacent metadata headings immediately before the line-item columns.
    // Read only explicit label/value columns here; never infer metadata from
    // the neighboring heading text itself.
    const metadataLabels = rawRows[headerRowIndex] ?? [];
    const metadataValues = rawRows.slice(headerRowIndex + 1).find((candidate) =>
      candidate.some((cell) => String(cell ?? "").trim() !== ""),
    ) ?? [];
    for (let c = 0; c < metadataLabels.length; c++) {
      const label = String(metadataLabels[c] ?? "").trim().replace(/\s+/g, " ");
      const value = String(metadataValues[c] ?? "").trim();
      if (!value || isMetadataLabel(value)) continue;
      if (!result.header.ciplReference && /^(?:INVOICE|CIPL|REF(?:ERENCE)?)(?:\s*(?:#|NO\.?|NUM(?:BER)?|REF(?:ERENCE)?))?\s*[:.-]?$/i.test(label)) {
        result.header.ciplReference = value;
      } else if (!result.header.mawbMbl && /^(?:MAWB(?:\s*\/\s*MBL)?|MBL|WAYBILL|BILL OF LADING)(?:\s*(?:#|NO\.?|NUM(?:BER)?))?\s*[:.-]?$/i.test(label)) {
        result.header.mawbMbl = value;
      } else if (!result.header.ipNumber && /^(?:IP|IMPORT\s*PERMIT)(?:\s*(?:#|NO\.?|NUM(?:BER)?))?\s*[:.-]?$/i.test(label)) {
        result.header.ipNumber = value;
      }
    }

    // Process data rows
    const startRow = headerRowIndex + 1;
    for (let r = startRow; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!row || row.length === 0) continue;

      // Invoices may append an HS-code/amount breakdown after the CIPL item
      // table. It can reuse the customer's part-number and quantity columns,
      // so stop before those aggregate rows can be mistaken for more items.
      if (isSecondarySummaryHeader(row)) break;

      // Some files label their only code column "Item". Accept a textual
      // code there, while keeping numeric line indexes out of item identity.
      const itemColumnValue = colMap["lineNo"] !== undefined ? row[colMap["lineNo"]] : undefined;
      const itemCodeRaw = colMap["itemCode"] !== undefined
        ? row[colMap["itemCode"]]
        : colMap["customerItemCode"] === undefined && /[a-z]/i.test(String(itemColumnValue ?? ""))
          ? itemColumnValue
          : undefined;
      const custItemCodeRaw = colMap["customerItemCode"] !== undefined ? row[colMap["customerItemCode"]] : undefined;
      const descRaw = colMap["description"] !== undefined ? row[colMap["description"]] : undefined;
      const qtyRaw = colMap["expectedQty"] !== undefined ? row[colMap["expectedQty"]] : undefined;
      const packageCountRaw = colMap["noOfPackages"] !== undefined ? row[colMap["noOfPackages"]] : undefined;
      const spqRaw = colMap["spq"] !== undefined ? row[colMap["spq"]] : undefined;
      const cbmRaw = colMap["cbm"] !== undefined ? row[colMap["cbm"]] : undefined;

      // When a real supplier part-number column is present, a row with no
      // supplier code and no line number is not an item row. This excludes
      // HS-code detail rows whose numeric HS code happens to occupy Cust P/N.
      const lineNumber = colMap["lineNo"] !== undefined ? numberFrom(itemColumnValue, "line number", r + 1, []) : undefined;
      if (colMap["itemCode"] !== undefined && !itemCodeRaw && lineNumber === undefined) continue;

      // Skip summary, footer, or HS Code breakdown rows
      if (isSummaryRow(row)) continue;

      if (!itemCodeRaw && !custItemCodeRaw) continue;

      const itemCode = itemCodeRaw ? String(itemCodeRaw).trim() : "";
      // If itemCode is just a header word like "Item Code" from a multi-row header or line number, skip
      if (/^(p\/n|pn|item|item code|item no|part no|part number|sku|cust p\/n|customer part|descriptions?|qty|quantity|uom|#)$/i.test(itemCode)) continue;

      const sourceRow = r + 1;
      let expectedQty = numberFrom(qtyRaw, "quantity", sourceRow, result.warnings);
      const packageCount = numberFrom(packageCountRaw, "carton count", sourceRow, result.warnings);
      const spq = numberFrom(spqRaw, "units per carton", sourceRow, result.warnings);
      const cbm = numberFrom(cbmRaw, "unit CBM", sourceRow, result.warnings);

      const lotNumber = colMap["lotNumber"] !== undefined && row[colMap["lotNumber"]] ? String(row[colMap["lotNumber"]]).trim() : undefined;
      // No default unit of measure. "BOX" used to be assumed for every row with
      // no UOM column, which made a plain piece count look like a carton count
      // to everything downstream.
      const rawUom = colMap["uom"] !== undefined && row[colMap["uom"]] ? String(row[colMap["uom"]]).trim().toUpperCase() : "";
      const uom = rawUom === "PALLET" || rawUom === "PLT" ? "BOX" : rawUom || undefined;

      // Compute total units when both the source package count and SPQ are known.
      // A package count without SPQ is not a reliable unit quantity, so leave the
      // field unresolved for operator review instead of silently treating cartons
      // as units. An explicit carton UOM means the document counts cartons, so
      // the derived base-unit total must not be filed under it either — the same
      // guard lib/parsers/dra-parser.ts applies.
      if (!expectedQty && !isCartonUom(uom) && packageCount && spq) {
        expectedQty = packageCount * spq;
      }

      const remarks = colMap["remarks"] !== undefined && row[colMap["remarks"]] ? String(row[colMap["remarks"]]).trim() : undefined;
      const description = descRaw ? String(descRaw).trim() : undefined;

      // Physical placement determines inspection at receipt. The pre-receiving
      // default is Store regardless of any source disposition column.
      const disposition = "store" as const;

      const mfgDate = colMap["mfgDate"] !== undefined ? isoDateFrom(row[colMap["mfgDate"]]) : undefined;
      const expiryDate = colMap["expiryDate"] !== undefined ? isoDateFrom(row[colMap["expiryDate"]]) : undefined;

      if (itemCode || custItemCodeRaw || (expectedQty && expectedQty > 0)) {
        result.rows.push({
          itemCode: itemCode || undefined,
          customerItemCode: custItemCodeRaw ? String(custItemCodeRaw).trim() : undefined,
          description,
          lotNumber,
          mfgDate,
          expiryDate,
          expectedQty: expectedQty || undefined,
          packageCount: packageCount || undefined,
          spq: spq || undefined,
          cbm: cbm || undefined,
          uom,
          remarks,
          disposition,
        });
      }
    }

    if (result.rows.length === 0) {
      result.warnings.push("No valid line item rows were extracted from the Excel sheet.");
    }
  } catch (err: unknown) {
    console.error("CIPL spreadsheet parsing failed", err);
    result.ok = false;
    result.errors.push("The Excel file could not be read. Check that it is a valid CIPL workbook and try again.");
  }

  return result;
}

async function parseCiplPdf(buffer: Buffer, fileName: string): Promise<CiplParseResult> {
  const result: CiplParseResult = {
    ok: true,
    fileName,
    header: {},
    rows: [],
    errors: [],
    warnings: [],
  };

  // pdf-parse v2 exports the `PDFParse` class only — it has no callable
  // default export. The parser owns a worker that must be released on both
  // the success and the failure path, same contract as lib/parsers/dra-parser.ts.
  let parser: { destroy(): Promise<void> } | undefined;

  try {
    const { PDFParse } = await import("pdf-parse");
    const pdf = new PDFParse({ data: new Uint8Array(buffer) });
    parser = pdf;
    const { text } = await pdf.getText({ cellSeparator: "\t", pageJoiner: "\n" });

    if (!text || !text.trim()) {
      result.warnings.push("This PDF has no readable text and may be a scanned image. Upload the original Excel/CSV CIPL or a searchable text PDF, or enter the expected lines manually.");
      return result;
    }

    const lines = text.split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean);

    const invMatch = text.match(/(?:Invoice|CIPL|Ref)\s*(?:No|#|Num|Reference)?\s*[:.-]?\s*([A-Z0-9_-]{3,30})/i);
    if (invMatch) {
      result.header.ciplReference = invMatch[1];
    }

    const dateMatch = text.match(/(?:Date)\s*[:.-]?\s*(\d{4}[-/.]\d{2}[-/.]\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/i);
    if (dateMatch) {
      result.header.invoiceDate = dateMatch[1];
    }

    // Searchable PDFs often preserve table cells as tabs. Use their headers
    // when available so descriptions and customer part numbers stay separate.
    let pdfColumns: Partial<Record<CiplColumn, number>> | undefined;
    for (const line of lines) {
      const cells = line.split(/\t+| {2,}/).map((cell) => cell.trim());
      const columns: Partial<Record<CiplColumn, number>> = {};
      cells.forEach((cell, index) => {
        const field = columnFor(cell);
        if (field && columns[field] === undefined) columns[field] = index;
      });
      if ((columns.itemCode !== undefined || columns.customerItemCode !== undefined) &&
          (columns.expectedQty !== undefined || columns.noOfPackages !== undefined)) {
        pdfColumns = columns;
        continue;
      }
      if (!pdfColumns || cells.length < 2 || isSummaryRow(cells)) continue;
      const cell = (field: CiplColumn) => {
        const index = pdfColumns?.[field];
        return index === undefined ? "" : (cells[index] ?? "").trim();
      };
      const itemCode = cell("itemCode");
      const customerItemCode = cell("customerItemCode");
      const quantity = Number(cell("expectedQty").replace(/,/g, ""));
      const packages = Number(cell("noOfPackages").replace(/,/g, ""));
      const spq = Number(cell("spq").replace(/,/g, ""));
      if ((!itemCode && !customerItemCode) || !(quantity > 0 || packages > 0)) continue;
      result.rows.push({
        itemCode: itemCode || undefined,
        customerItemCode: customerItemCode || undefined,
        description: cell("description") || undefined,
        lotNumber: cell("lotNumber") || undefined,
        mfgDate: cell("mfgDate") || undefined,
        expiryDate: cell("expiryDate") || undefined,
        expectedQty: quantity > 0 ? quantity : undefined,
        packageCount: packages > 0 ? packages : undefined,
        spq: spq > 0 ? spq : undefined,
        uom: cell("uom").toUpperCase() || undefined,
        remarks: cell("remarks") || undefined,
        disposition: "store",
      });
    }
    if (pdfColumns) {
      result.warnings.push(result.rows.length
        ? "Review every PDF item and quantity against the document before applying the import."
        : "No line items could be read from the PDF table. Upload the original Excel/CSV file or enter the expected lines manually.");
      return result;
    }

    // Accept only the explicit code / lot / quantity / unit form when a
    // header is unavailable. Free-form descriptions and part numbers cannot
    // safely be assigned to item identity columns without headers.
    const lineRegex = /^([A-Z0-9_-]*[A-Z][A-Z0-9_-]*\d[A-Z0-9_-]*)\s+(LOT-[A-Z0-9_-]+)\s+(\d+(?:\.\d+)?)\s*(BOX|PCS|CTN|KG|UNITS|PK)$/i;

    for (const line of lines) {
      if (/invoice|packing|commercial|date|page|total|subtotal/i.test(line) && !/\d{2,}/.test(line)) {
        continue;
      }

      const match = lineRegex.exec(line);
      if (match) {
        const potentialItem = match[1];
        const potentialLot = match[2];
        const qtyStr = match[3];
        const rawUom = (match[4] ?? "").toUpperCase();
        const uom = rawUom === "PALLET" || rawUom === "PLT" ? "BOX" : rawUom || undefined;

        if (/^(total|page|inv|date|ref|no|qty|uom)$/i.test(potentialItem)) continue;

        const qty = parseFloat(qtyStr);
        if (!isNaN(qty) && qty > 0) {
          result.rows.push({
            itemCode: potentialItem,
            lotNumber: potentialLot && !/^(box|pcs|ctn)$/i.test(potentialLot) ? potentialLot : undefined,
            expectedQty: qty,
            uom,
            disposition: "store",
          });
        }
      }
    }

    if (result.rows.length === 0) {
      result.warnings.push("PDF text extracted successfully, but no table rows matched the line item layout. You can enter expected lines manually or verify the file layout.");
    } else {
      result.warnings.push("Review every PDF item and quantity against the document before applying the import.");
    }
  } catch {
    result.ok = false;
    result.errors.push("The CIPL PDF could not be read. Upload an unlocked searchable PDF or the original Excel/CSV document.");
  } finally {
    if (parser) await parser.destroy().catch(() => undefined);
  }

  return result;
}
