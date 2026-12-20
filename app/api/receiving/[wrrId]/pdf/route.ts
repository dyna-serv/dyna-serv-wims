import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { boxesToPieces } from "@/lib/inventory/quantities";
import { PDF_FONT_SIZE, PDF_PAGE, PDF_THEME, PDF_TYPE_SCALE } from "@/lib/documents/pdf-theme";
import { getDocumentTemplate } from "@/lib/documents/document-template";
import { loadDocumentLogo } from "@/lib/documents/logo-image";

type RouteParams = { params: Promise<{ wrrId: string }> };

const PAGE = PDF_PAGE.landscape;
const MARGIN = PDF_THEME.margin;
const BODY = PDF_FONT_SIZE;
const LINE = BODY + 2;
const COLUMNS = [
  { label: "#", width: 20 },
  { label: "ITEM CODE / REF", width: 95 },
  { label: "DESCRIPTION", width: 118 },
  { label: "CUSTOMER PN", width: 70 },
  { label: "LOT NUMBER", width: 72 },
  { label: "MFG DATE", width: 56 },
  { label: "EXPIRY", width: 52 },
  { label: "EXPECTED QTY", width: 77 },
  { label: "UNIT CBM", width: 50 },
  { label: "ACTUAL RECEIVED", width: 80 },
  { label: "REMARKS", width: 105 },
] as const;

function wrap(value: string, font: PDFFont, size: number, width: number) {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) line = candidate;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["—"];
}

function drawCell(page: PDFPage, text: string, x: number, top: number, width: number, height: number, font: PDFFont, bold: PDFFont, header = false) {
  const y = top - height;
  page.drawRectangle({ x, y, width, height, color: header ? rgb(0.92, 0.95, 0.98) : rgb(1, 1, 1), borderColor: PDF_THEME.grid, borderWidth: 0.5 });
  const lines = wrap(text, header ? bold : font, BODY, width - 8);
  lines.slice(0, Math.max(1, Math.floor((height - 6) / LINE))).forEach((line, index) => {
    page.drawText(line, { x: x + 4, y: top - 6 - BODY - index * LINE, size: BODY, font: header ? bold : font, color: PDF_THEME.ink });
  });
}

export async function GET(_request: Request, { params }: RouteParams) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.view");
  if (permission.kind !== "authorized") return NextResponse.json({ error: "You do not have access to this receiving document." }, { status: 403 });

  const { wrrId } = await params;
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) return NextResponse.json({ error: "Warehouse Receiving Report not found." }, { status: 404 });

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Warehouse Receiving Report ${wrr.wrrNumber}`);
  pdf.setSubject("Warehouse Receiving Report");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const template = await getDocumentTemplate(db);
  const logo = await loadDocumentLogo(template.logoUrl);
  const logoImage = logo
    ? logo.format === "png" ? await pdf.embedPng(logo.bytes) : await pdf.embedJpg(logo.bytes)
    : null;
  const usableWidth = PAGE.width - MARGIN * 2;
  const totalTableWidth = COLUMNS.reduce((sum, column) => sum + column.width, 0);
  const scale = usableWidth / totalTableWidth;
  const columns = COLUMNS.map((column) => ({ ...column, width: column.width * scale }));

  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - MARGIN;
  const drawPageHeader = (continued = false) => {
    if (logoImage) page.drawImage(logoImage, { x: MARGIN, y: y - 25, width: 28, height: 28 });
    const textX = MARGIN + (logoImage ? 36 : 0);
    page.drawText(template.companyName, { x: textX, y, size: PDF_TYPE_SCALE.title, font: bold, color: PDF_THEME.ink });
    if (template.subtitle) page.drawText(template.subtitle, { x: textX, y: y - 14, size: BODY, font: bold, color: PDF_THEME.muted });
    if (template.facilityAddress) page.drawText(template.facilityAddress.slice(0, 120), { x: textX, y: y - 27, size: BODY, font, color: PDF_THEME.muted });
    if (template.contactInfo) page.drawText(template.contactInfo.slice(0, 125), { x: textX, y: y - 40, size: BODY, font, color: PDF_THEME.muted });
    page.drawText(`DOC REF: ${wrr.wrrNumber}`, { x: PAGE.width - MARGIN - 190, y, size: BODY, font: bold, color: PDF_THEME.ink });
    page.drawText(`Date: ${(wrr.confirmedAt ?? wrr.createdAt).toISOString().slice(0, 10)}  ${wrr.status.toUpperCase()}${continued ? "  (CONTINUED)" : ""}`, { x: PAGE.width - MARGIN - 260, y: y - 18, size: BODY, font, color: PDF_THEME.muted });
    y -= 56;
    page.drawText("WAREHOUSE RECEIVING REPORT (WRR)", { x: MARGIN, y, size: PDF_TYPE_SCALE.section, font: bold, color: PDF_THEME.ink });
    y -= 20;
    const meta = [
      `Vendor / Supplier: ${wrr.vendorPartyName ?? "—"} (${wrr.vendorPartyCode ?? "—"})`,
      `Inventory Model: ${wrr.flowType.toUpperCase()}`,
      `Commercial Invoice Ref.: ${wrr.commercialInvoiceNo ?? "—"}`,
      `Import Permit (IP): ${wrr.ipNumber ?? "—"}`,
      `MAWB / MBL Number: ${wrr.mawbMblNumber ?? "—"}`,
    ];
    for (const text of meta) {
      const lines = wrap(text, font, BODY, usableWidth);
      for (const line of lines) {
        page.drawText(line, { x: MARGIN, y, size: BODY, font, color: PDF_THEME.ink });
        y -= LINE;
      }
    }
    y -= 5;
  };

  drawPageHeader();
  const drawHeadings = () => {
    let x = MARGIN;
    const height = 24;
    columns.forEach((column) => {
      drawCell(page, column.label, x, y, column.width, height, font, bold, true);
      x += column.width;
    });
    y -= height;
  };
  drawHeadings();

  for (const [index, item] of wrr.items.entries()) {
    const spq = Number(item.spq) || 1;
    const actual = item.scannedQty > 0 ? `${boxesToPieces(item.scannedQty, spq).toLocaleString()} ${item.uom} (${item.scannedQty} cartons)` : "—";
    const values = [
      String(index + 1),
      [item.itemCode ?? item.supplierItemCode ?? "—", item.supplierItemCode && item.supplierItemCode !== item.itemCode ? `Vendor: ${item.supplierItemCode}` : "", `SPQ: ${spq} ${item.uom || "PCS"}/Carton`].filter(Boolean).join("\n"),
      item.itemName ?? item.itemCode ?? item.supplierItemCode ?? "—",
      item.customerItemCode ?? "—",
      item.lotNumber || "—",
      item.manufactureDate ?? "—",
      item.expiryDate ?? "—",
      `${item.expectedQty.toLocaleString()} ${item.uom} (${item.cartonCount} cartons)`,
      item.unitCbm.toFixed(4),
      actual,
      item.remarks ?? "—",
    ];
    const wrapped = values.map((value, idx) => wrap(value.replace(/\n/g, " "), font, BODY, columns[idx].width - 8));
    const rowHeight = Math.max(24, Math.max(...wrapped.map((lines) => lines.length)) * LINE + 8);
    if (rowHeight > PAGE.height - MARGIN * 2 - 150) {
      return NextResponse.json({ error: "A receiving line is too long to fit on a printable page. Review the line details before downloading again." }, { status: 409 });
    }
    if (y - rowHeight < MARGIN + 20) {
      page = pdf.addPage([PAGE.width, PAGE.height]);
      y = PAGE.height - MARGIN;
      drawPageHeader(true);
      drawHeadings();
    }
    let x = MARGIN;
    values.forEach((value, idx) => {
      drawCell(page, value.replace(/\n/g, " "), x, y, columns[idx].width, rowHeight, font, bold);
      x += columns[idx].width;
    });
    y -= rowHeight;
  }

  const expected = wrr.items.reduce((sum, item) => sum + item.expectedQty, 0);
  const cartons = wrr.items.reduce((sum, item) => sum + item.cartonCount, 0);
  const actualCartons = wrr.items.reduce((sum, item) => sum + item.scannedQty, 0);
  if (y - 45 < MARGIN) {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
    drawPageHeader(true);
  }
  page.drawText(`TOTAL EXPECTED: ${expected.toLocaleString()} units / ${cartons.toLocaleString()} cartons   ACTUAL RECEIVED: ${actualCartons.toLocaleString()} cartons`, { x: MARGIN, y: y - 12, size: BODY, font: bold, color: PDF_THEME.ink });
  page.drawText("Received By: ____________________     Checked & QC Verified By: ____________________     Authorized Supervisor: ____________________", { x: MARGIN, y: y - 38, size: BODY, font, color: PDF_THEME.ink });

  const bytes = await pdf.save();
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename=\"${wrr.wrrNumber}.pdf\"`,
      "Cache-Control": "private, no-store",
    },
  });
}
