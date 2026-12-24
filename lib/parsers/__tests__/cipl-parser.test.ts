import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ExcelJS from "exceljs";
import { parseCiplDocument } from "../cipl-parser";

// pdf-parse v2 exports `PDFParse` and no callable default. Mocking the class
// the parser actually constructs is what pins the call shape: the previous v1
// `pdfParse(buffer)` form threw "is not a function" on every PDF upload.
const pdf = vi.hoisted(() => ({
  getText: vi.fn(),
  destroy: vi.fn(),
  constructor: vi.fn(),
}));

vi.mock("pdf-parse", () => ({
  PDFParse: class {
    constructor(options: unknown) { pdf.constructor(options); }
    getText = pdf.getText;
    destroy = pdf.destroy;
  },
}));

describe("cipl-parser", () => {
  it("parses valid CIPL Excel buffer correctly", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Commercial Invoice / Packing List"]);
    worksheet.addRow(["Invoice No:", "INV-2026-99"]);
    worksheet.addRow([]);
    worksheet.addRow(["Item Code", "Lot Number", "Expected Qty", "UOM", "Disposition"]);
    worksheet.addRow(["ITEM-101", "LOT-A1", 100, "BOX", "Store"]);
    worksheet.addRow(["ITEM-102", "LOT-B2", 50, "BOX", "Inspect"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "sample-cipl.xlsx");

    expect(result.ok).toBe(true);
    expect(result.header.ciplReference).toBe("INV-2026-99");
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].itemCode).toBe("ITEM-101");
    expect(result.rows[0].expectedQty).toBe(100);
    expect(result.rows[0].disposition).toBe("store");
    expect(result.rows[1].itemCode).toBe("ITEM-102");
    expect(result.rows[1].disposition).toBe("store");
  });

  it("exposes spreadsheet headers and re-parses a reviewed column mapping", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Invoice lines");
    worksheet.addRow(["Material Ref", "Released Units", "Lot Ref"]);
    worksheet.addRow(["ITEM-77", 240, "LOT-77"]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const initial = await parseCiplDocument(buffer, "mapped-cipl.xlsx");
    expect(initial.spreadsheet).toMatchObject({ sheetName: "Invoice lines", headerRowIndex: 0 });
    expect(initial.spreadsheet?.columns.map((column) => column.label)).toEqual(["Material Ref", "Released Units", "Lot Ref"]);

    const reviewed = await parseCiplDocument(buffer, "mapped-cipl.xlsx", {
      sheetName: "Invoice lines", headerRowIndex: 0,
      columnMap: { itemCode: 0, expectedQty: 1, lotNumber: 2 },
    });
    expect(reviewed.rows).toMatchObject([{ itemCode: "ITEM-77", expectedQty: 240, lotNumber: "LOT-77" }]);
  });

  it("handles unsupported file extensions cleanly", async () => {
    const result = await parseCiplDocument(Buffer.from("dummy"), "document.txt");
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain("Unsupported file format");
  });

  it("parses the supplied production CIPL sample (.xls)", async () => {
    const fixture = resolve(process.cwd(), "test-samples", "CIPL PR260030P_Phil whse (08-05).xls");
    const result = await parseCiplDocument(readFileSync(fixture), "CIPL PR260030P_Phil whse (08-05).xls");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows.length).toBeGreaterThan(0);
      expect(result.header.ciplReference).toBeTruthy();
      expect(result.rows.some((row) => Number(row.expectedQty) > 0)).toBe(true);
      // Its index column is headed "Item" and its source code "UBoT P/N";
      // the extracted code must be the part number, not the line number, and
      // that UBoT code is the customer item code recorded on the WRR.
      expect(result.rows[0]).toMatchObject({
        itemCode: "AP01000102",
        customerItemCode: "AP01000102",
        expectedQty: 13500,
        uom: "M",
      });
    }
  });

  it("stops at an HS-code summary table and keeps the CIPL item-column mapping", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Invoice");
    worksheet.addRow(["Item", "UBoT", "Descriptions", "Cust P/N", "Cust PO#", "Unit Price", "Quantity", "UOM", "Amount"]);
    worksheet.addRow([null, "P/N", null, null, null, "(USD)", null, null, "(USD)"]);
    for (let index = 1; index <= 20; index++) {
      worksheet.addRow([index, `PART-${index.toString().padStart(3, "0")}`, `Material ${index}`, `CUST-${index}`, "PO-1", 0.5, index * 100, "PC", index * 50]);
    }
    worksheet.addRow([null, null, "Item 01 - 02: Customer summary"]);
    worksheet.addRow([null, null, null, "HS Code", "Description", "QTY", "Amount"]);
    worksheet.addRow([null, null, null, 39239090000, "PLASTIC TRAY", 17300, 7210]);
    worksheet.addRow([null, null, null, 39269099000, "CARRIER TAPE", 27000, 270]);
    worksheet.addRow([null, null, null, null, "Total", 144926, 8608.76]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "summary-table-cipl.xlsx");

    expect(result.ok).toBe(true);
    expect(result.rows).toHaveLength(20);
    expect(result.rows[0]).toMatchObject({
      itemCode: "PART-001",
      customerItemCode: "PART-001",
      description: "Material 1",
      expectedQty: 100,
      uom: "PC",
    });
    expect(result.rows[19]?.itemCode).toBe("PART-020");
  });

  it("ignores customer-code-only footer rows without a source line number", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Invoice");
    worksheet.addRow(["Item", "UBoT", "Descriptions", "Cust P/N", "Quantity", "UOM"]);
    worksheet.addRow([1, null, "Valid customer-coded item", "CUST-001", 500, "PC"]);
    worksheet.addRow([null, null, null, 39239090000, 17300, "PC"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "line-number-footer-cipl.xlsx");

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ customerItemCode: "CUST-001", expectedQty: 500 });
  });

  it("reads manufacture and expiry dates as calendar dates, not Excel serial numbers", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Lot Number", "MFG Date", "Expiry Date", "Expected Qty", "UOM"]);
    worksheet.addRow(["ITEM-101", "LOT-A1", new Date(Date.UTC(2026, 7, 5)), new Date(Date.UTC(2027, 7, 5)), 100, "BOX"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "dated-cipl.xlsx");

    expect(result.ok).toBe(true);
    expect(result.rows[0]).toMatchObject({ mfgDate: "2026-08-05", expiryDate: "2027-08-05" });
  });

  it("converts a date column stored as a bare Excel serial number", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Lot Number", "MFG Date", "Expected Qty", "UOM"]);
    // 46239 is the Excel serial for 2026-08-05; some exporters emit the raw
    // number with no date format, so the cell arrives here untyped.
    worksheet.addRow(["ITEM-101", "LOT-A1", 46239, 100, "BOX"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "serial-cipl.xlsx");

    expect(result.ok).toBe(true);
    expect(result.rows[0].mfgDate).toBe("2026-08-05");
  });

  it("maps a pack-size column as SPQ rather than as a carton count", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    // UOM is a base unit here, so deriving the base-unit total from
    // cartons × pack size is legitimate; the carton-UOM case is covered below.
    worksheet.addRow(["Item Code", "Lot Number", "PCS/CTN", "No. of CTN", "UOM"]);
    worksheet.addRow(["ITEM-101", "LOT-A1", 20, 5, "PC"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "spq-cipl.xlsx");

    expect(result.ok).toBe(true);
    expect(result.rows[0]).toMatchObject({ spq: 20, packageCount: 5, expectedQty: 100 });
  });

  it.each(["Standard Pkg", "Units/CTN", "Pcs per Carton"])(
    "treats %s as a pack size, not a package count",
    async (header) => {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet("Sheet1");

      worksheet.addRow(["Item Code", header, "Box Count"]);
      worksheet.addRow(["ITEM-101", 20, 5]);

      const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
      const result = await parseCiplDocument(Buffer.from(buffer), "spq-cipl.xlsx");

      expect(result.rows[0]).toMatchObject({ spq: 20, packageCount: 5 });
    },
  );

  // Locks the header synonym set and its precedence after the column matcher
  // was extracted from an inline if/else chain. Each case puts the label under
  // test beside an item code and a quantity so a table is always recognized.
  it.each([
    ["Descriptions", "description"],
    ["Cust P/N", "customerItemCode"],
    ["UBoT P/N", "itemCode"],
    ["Supplier Item", "itemCode"],
    ["Shipping Lot", "lotNumber"],
    ["Batch No", "lotNumber"],
    ["MFD", "mfgDate"],
    ["Expiry Date", "expiryDate"],
    ["Unit CBM", "cbm"],
    ["SPQ", "spq"],
    ["Pcs/Box", "spq"],
    ["No. of Packages", "packageCount"],
    ["Carton Count", "packageCount"],
    ["UOM", "uom"],
    ["Remarks", "remarks"],
  ])("maps the %s header to %s", async (header, field) => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Total Qty", header]);
    worksheet.addRow(["ITEM-101", 100, ["cbm", "spq", "packageCount"].includes(field) ? 4 : "VALUE"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "headers-cipl.xlsx");

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0][field as keyof (typeof result.rows)[0]]).toBeDefined();
  });

  it("does not invent a unit of measure when the document states none", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Lot Number", "Expected Qty"]);
    worksheet.addRow(["ITEM-101", "LOT-A1", 100]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "no-uom-cipl.xlsx");

    expect(result.rows[0].uom).toBeUndefined();
  });

  it("does not turn a carton quantity into a base-unit total", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "No. of CTN", "PCS/CTN", "UOM"]);
    worksheet.addRow(["ITEM-101", 5, 20, "BOX"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "carton-cipl.xlsx");

    expect(result.rows[0]).toMatchObject({ packageCount: 5, spq: 20, uom: "BOX" });
    expect(result.rows[0].expectedQty).toBeUndefined();
  });

  it("reads the real part-number column when the index column is labelled Item", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    // The production CIPL labels its line-number column "Item" and its UBoT
    // part number is the customer item code recorded on the WRR.
    worksheet.addRow(["Item", "UBoT P/N", "Descriptions", "Cust P/N", "Quantity", "UOM"]);
    worksheet.addRow([1, "AP01000102", "CARRIER TAPE CF04040", "82012CP100", 13500, "M"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "indexed-cipl.xlsx");

    expect(result.rows[0]).toMatchObject({
      itemCode: "AP01000102",
      customerItemCode: "AP01000102",
      expectedQty: 13500,
      uom: "M",
    });
  });

  it("still uses an Item column as the item code when it is the only code column", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item", "Descriptions", "Quantity", "UOM"]);
    worksheet.addRow(["ITEM-101", "CARRIER TAPE", 100, "PC"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "simple-cipl.xlsx");

    expect(result.rows[0]).toMatchObject({ itemCode: "ITEM-101", expectedQty: 100 });
  });

  it("keeps customer part numbers separate from numeric line indexes", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Sheet1");
    sheet.addRow(["Item", "Customer Part Number", "Item Description", "Quantity"]);
    sheet.addRow([1, "CUST-123", "Carrier tape", 100]);
    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "customer-only.xlsx");
    expect(result.rows[0]).toMatchObject({
      customerItemCode: "CUST-123", description: "Carrier tape", expectedQty: 100,
    });
    expect(result.rows[0].itemCode).toBeUndefined();
  });

  it("does not fall back to fixed column positions when no table header is recognized", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Misc reference", "Unlabelled amount", "Something else"]);
    worksheet.addRow(["NOT-A-VERIFIED-ITEM", 400, "filler"]);
    worksheet.addRow(["ALSO-NOT-VERIFIED", 900, "filler"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "unlabelled-cipl.xlsx");

    expect(result.rows).toEqual([]);
    expect(result.warnings.join(" ")).toMatch(/column header|line item table/i);
  });

  // A9 — a quantity that cannot be read used to become `undefined` with
  // nothing on screen to say a number had been lost.
  it("warns per row when a quantity cannot be read as a number", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Lot Number", "Expected Qty"]);
    worksheet.addRow(["ITEM-101", "LOT-A1", "about a dozen"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "unreadable-qty-cipl.xlsx");

    expect(result.rows[0].expectedQty).toBeUndefined();
    expect(result.warnings.join(" ")).toMatch(/Row 2: quantity is not a number/i);
  });

  it("reads a quantity written with thousands separators", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Lot Number", "Expected Qty"]);
    worksheet.addRow(["ITEM-101", "LOT-A1", "1,200"]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "separator-qty-cipl.xlsx");

    expect(result.rows[0].expectedQty).toBe(1200);
    expect(result.warnings).toEqual([]);
  });

  // A9 — the summary filter tested every cell, so any row merely containing
  // the word was dropped. It is anchored to the first populated cell now.
  it("keeps a line whose description contains a summary word, and still drops the summary row", async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Sheet1");

    worksheet.addRow(["Item Code", "Description", "Expected Qty"]);
    worksheet.addRow(["ITEM-101", "TOTAL MIX CAP", 100]);
    worksheet.addRow(["ITEM-102", "Carrier tape", 50]);
    worksheet.addRow(["Total", "", 150]);

    const buffer = (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
    const result = await parseCiplDocument(Buffer.from(buffer), "summary-row-cipl.xlsx");

    expect(result.rows.map((row) => row.itemCode)).toEqual(["ITEM-101", "ITEM-102"]);
    expect(result.rows[0]).toMatchObject({ description: "TOTAL MIX CAP", expectedQty: 100 });
  });

  describe("PDF extraction", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      pdf.destroy.mockResolvedValue(undefined);
      pdf.getText.mockResolvedValue({ text: "Invoice No: INV-2026-77\nITEM-101 LOT-A1 100 BOX\nITEM-102 LOT-B2 50 PCS" });
    });

    it("reads separate item, description and customer columns from a PDF table", async () => {
      pdf.getText.mockResolvedValueOnce({
        text: "Item Code\tDescription\tCustomer Part Number\tQuantity\nDS-123\tCarrier tape\tCUST-456\t100",
      });
      const result = await parseCiplDocument(Buffer.from("%PDF fixture"), "table.pdf");
      expect(result.rows).toEqual([expect.objectContaining({
        itemCode: "DS-123", description: "Carrier tape", customerItemCode: "CUST-456",
        expectedQty: 100, disposition: "store",
      })]);
    });

    it("does not guess item identity from a free-form description or customer number", async () => {
      pdf.getText.mockResolvedValueOnce({ text: "Carrier Tape 82012CP100 100 BOX" });
      const result = await parseCiplDocument(Buffer.from("%PDF fixture"), "unlabelled.pdf");
      expect(result.rows).toEqual([]);
      expect(result.warnings.join(" ")).toMatch(/no table rows/i);
    });

    it("parses a searchable PDF using the installed PDFParse API and closes the parser", async () => {
      const result = await parseCiplDocument(Buffer.from("%PDF fixture"), "cipl.pdf");

      expect(result.ok).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.header.ciplReference).toBe("INV-2026-77");
      expect(result.rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ itemCode: "ITEM-101", lotNumber: "LOT-A1", expectedQty: 100, uom: "BOX" }),
        expect.objectContaining({ itemCode: "ITEM-102", lotNumber: "LOT-B2", expectedQty: 50, uom: "PCS" }),
      ]));
      expect(pdf.constructor).toHaveBeenCalledWith(expect.objectContaining({ data: expect.any(Uint8Array) }));
      expect(pdf.destroy).toHaveBeenCalledOnce();
    });

    it("reports an unreadable PDF without leaking parser internals, and still closes the parser", async () => {
      pdf.getText.mockRejectedValueOnce(new Error("XRef parsing failed at offset 0x41"));
      const result = await parseCiplDocument(Buffer.from("%PDF fixture"), "broken.pdf");

      expect(result.ok).toBe(false);
      expect(result.rows).toEqual([]);
      expect(result.errors.join(" ")).toContain("could not be read");
      expect(result.errors.join(" ")).not.toContain("XRef");
      expect(pdf.destroy).toHaveBeenCalledOnce();
    });

    it("tells the operator a text-free PDF may be a scan instead of returning zero rows silently", async () => {
      pdf.getText.mockResolvedValueOnce({ text: "   \n  " });
      const result = await parseCiplDocument(Buffer.from("%PDF fixture"), "scanned.pdf");

      expect(result.ok).toBe(true);
      expect(result.rows).toEqual([]);
      expect(result.warnings.join(" ")).toMatch(/scanned image/i);
      expect(pdf.destroy).toHaveBeenCalledOnce();
    });
  });
});
