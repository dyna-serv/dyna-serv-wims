import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { boxesToPieces } from "@/lib/inventory/quantities";
import { PDF_FONT_SIZE, PDF_PAGE, PDF_THEME } from "@/lib/documents/pdf-theme";
import { getDocumentTemplate } from "@/lib/documents/document-template";

type RouteParams = { params: Promise<{ wrrId: string }> };
const PAGE = PDF_PAGE.portrait;
const MARGIN = PDF_THEME.margin;
const SIZE = PDF_FONT_SIZE;
const LINE = SIZE + 2;
const COLUMNS = [
  { label: "ITEM / PART NUMBER", width: 105 }, { label: "DESCRIPTION", width: 135 },
  { label: "LOT / BATCH", width: 90 }, { label: "CARTONS", width: 64 },
  { label: "TOTAL UNITS", width: 76 }, { label: "CONDITION", width: 75 },
] as const;

function wrap(value: string, font: PDFFont, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, SIZE) <= width) line = candidate;
    else {
      if (line) lines.push(line);
      let chunk = "";
      for (const character of word) {
        const next = `${chunk}${character}`;
        if (chunk && font.widthOfTextAtSize(next, SIZE) > width) {
          lines.push(chunk);
          chunk = character;
        } else chunk = next;
      }
      line = chunk;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["—"];
}

function drawCell(page: PDFPage, value: string, x: number, top: number, width: number, height: number, regular: PDFFont, bold: PDFFont, heading = false) {
  page.drawRectangle({ x, y: top - height, width, height, borderColor: PDF_THEME.grid, borderWidth: 0.5, color: heading ? PDF_THEME.headerFill : undefined });
  const lines = wrap(value, heading ? bold : regular, width - 8);
  lines.slice(0, Math.max(1, Math.floor((height - 8) / LINE))).forEach((line, index) => page.drawText(line, { x: x + 4, y: top - 4 - SIZE - index * LINE, size: SIZE, font: heading ? bold : regular, color: PDF_THEME.ink }));
}

export async function GET(request: Request, { params }: RouteParams) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.view");
  if (permission.kind !== "authorized") return NextResponse.json({ error: "You do not have access to this receiving document." }, { status: 403 });
  const { wrrId } = await params;
  const wrr = await getWrrDocument(db, wrrId);
  if (!wrr) return NextResponse.json({ error: "Receiving receipt not found." }, { status: 404 });
  const template = await getDocumentTemplate(db);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Inbound Goods Turnover Receipt IGR-${wrr.wrrNumber.replace(/^WRR-/, "")}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = PAGE.width - MARGIN * 2;
  const scale = width / COLUMNS.reduce((sum, column) => sum + column.width, 0);
  const columns = COLUMNS.map((column) => ({ ...column, width: column.width * scale }));
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - MARGIN;
  const drawHeader = (continued = false) => {
    page.drawText(template.companyName, { x: MARGIN, y, size: SIZE, font: bold, color: PDF_THEME.ink });
    const receiptNumber = `IGR-${wrr.wrrNumber.replace(/^WRR-/, "")}`;
    page.drawText(`Receipt ${receiptNumber}`, { x: PAGE.width - MARGIN - 180, y, size: SIZE, font: bold, color: PDF_THEME.ink });
    y -= 24;
    page.drawText(`WRR ${wrr.wrrNumber}    Date ${(wrr.confirmedAt ?? wrr.createdAt).toISOString().slice(0, 10)}    ${wrr.status.toUpperCase()}${continued ? "    CONTINUED" : ""}`, { x: MARGIN, y, size: SIZE, font: regular, color: PDF_THEME.muted });
    y -= 22;
    page.drawText("INBOUND GOODS TURNOVER RECEIPT", { x: MARGIN, y, size: SIZE, font: bold, color: PDF_THEME.ink });
    y -= 18;
    const summary = [
      [["VENDOR / SUPPLIER", `${wrr.vendorPartyName ?? "—"}${wrr.vendorPartyCode ? ` (${wrr.vendorPartyCode})` : ""}`], ["INVENTORY MODEL", wrr.flowType.toUpperCase()]],
      [["COMMERCIAL INVOICE REF.", wrr.commercialInvoiceNo ?? "—"], ["IMPORT PERMIT (IP)", wrr.ipNumber ?? "—"]],
      [["MAWB / MBL NUMBER", wrr.mawbMblNumber ?? "—"], ["", ""]],
    ] as const;
    const metaWidth = width / 2;
    for (const fields of summary) {
      const fieldHeights = fields.map(([label, value]) => {
        const labelHeight = Math.max(16, wrap(label || " ", bold, metaWidth - 8).length * LINE + 4);
        const valueHeight = Math.max(18, wrap(value || " ", regular, metaWidth - 8).length * LINE + 4);
        return { labelHeight, valueHeight, height: labelHeight + valueHeight };
      });
      const rowHeight = Math.max(...fieldHeights.map((field) => field.height));
      let x = MARGIN;
      fields.forEach(([label, value], index) => {
        const labelHeight = fieldHeights[index]!.labelHeight;
        drawCell(page, label || " ", x, y, metaWidth, labelHeight, regular, bold, true);
        drawCell(page, value || " ", x, y - labelHeight, metaWidth, rowHeight - labelHeight, regular, bold);
        x += metaWidth;
      });
      y -= rowHeight;
    }
    y -= 8;
  };
  const drawHeadings = () => {
    let x = MARGIN;
    for (const column of columns) {
      drawCell(page, column.label, x, y, column.width, 24, regular, bold, true);
      x += column.width;
    }
    y -= 24;
  };
  drawHeader();
  drawHeadings();
  const rows = wrr.items.map((item) => {
    const cartons = item.scannedQty > 0 ? item.scannedQty : item.cartonCount;
    const pieces = item.scannedQty > 0 ? boxesToPieces(cartons, Number(item.spq) || 1) : item.expectedQty;
    return [item.itemCode ?? item.supplierItemCode ?? "—", item.itemName ?? "—", item.lotNumber, `${cartons.toLocaleString()} ${cartons === 1 ? "carton" : "cartons"}`, `${pieces.toLocaleString()} ${item.uom || "PCS"}`, "Intact / Verified"];
  });
  for (const values of rows) {
    const rowHeight = Math.max(24, ...values.map((value, index) => wrap(value, regular, columns[index].width - 8).length * LINE + 8));
    if (rowHeight > PAGE.height - MARGIN * 2 - 240) {
      return NextResponse.json({ error: "A receipt line is too long to fit on a printable page. Review the line details before downloading again." }, { status: 409 });
    }
    if (y - rowHeight < MARGIN + 100) {
      page = pdf.addPage([PAGE.width, PAGE.height]);
      y = PAGE.height - MARGIN;
      drawHeader(true);
      drawHeadings();
    }
    let x = MARGIN;
    values.forEach((value, index) => {
      drawCell(page, value, x, y, columns[index].width, rowHeight, regular, bold);
      x += columns[index].width;
    });
    y -= rowHeight;
  }
  const totalCartons = wrr.items.reduce((sum, item) => sum + (item.scannedQty > 0 ? item.scannedQty : item.cartonCount), 0);
  const totalPieces = wrr.items.reduce((sum, item) => sum + (item.scannedQty > 0 ? boxesToPieces(item.scannedQty, Number(item.spq) || 1) : item.expectedQty), 0);
  const totalLabelWidth = columns.slice(0, 3).reduce((sum, column) => sum + column.width, 0);
  if (y - 58 < MARGIN + 38) {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
    drawHeader(true);
    drawHeadings();
  }
  let totalX = MARGIN;
  drawCell(page, "TOTAL RECEIVED", totalX, y, totalLabelWidth, 26, regular, bold, true);
  totalX += totalLabelWidth;
  drawCell(page, `${totalCartons.toLocaleString()} cartons`, totalX, y, columns[3].width, 26, regular, bold, true);
  totalX += columns[3].width;
  drawCell(page, `${totalPieces.toLocaleString()} units`, totalX, y, columns[4].width, 26, regular, bold, true);
  totalX += columns[4].width;
  drawCell(page, " ", totalX, y, columns[5].width, 26, regular, bold, true);
  y -= 44;
  const signatureWidth = width / 2;
  ["Delivered by", "Received by"].forEach((label, index) => {
    const x = MARGIN + index * signatureWidth;
    page.drawText(label, { x, y, size: SIZE, font: regular, color: PDF_THEME.ink });
    page.drawLine({ start: { x, y: y - 18 }, end: { x: x + signatureWidth - 16, y: y - 18 }, thickness: 0.6, color: PDF_THEME.grid });
  });
  const bytes = await pdf.save();
  const receiptNumber = `IGR-${wrr.wrrNumber.replace(/^WRR-/, "")}`;
  const disposition = new URL(request.url).searchParams.get("inline") === "1" ? "inline" : "attachment";
  return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename=\"${receiptNumber}.pdf\"`, "Cache-Control": "private, no-store" } });
}
