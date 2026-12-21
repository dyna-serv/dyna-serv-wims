import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { eq } from "drizzle-orm";
import { getPickList, getPickListItems, getExpiryAcknowledgementLines } from "@/lib/db/queries/withdrawals";
import { PDF_FONT_SIZE, PDF_PAGE, PDF_THEME } from "@/lib/documents/pdf-theme";
import { getDocumentTemplate } from "@/lib/documents/document-template";

type RouteParams = { params: Promise<{ pickListId: string }> };
const PAGE = PDF_PAGE.landscape;
const MARGIN = PDF_THEME.margin;
const FONT_SIZE = PDF_FONT_SIZE;
const LINE_HEIGHT = FONT_SIZE + 2;
const BASE_COLUMNS = [
  { label: "✓", width: 22 }, { label: "#", width: 22 }, { label: "CUSTOMER PN", width: 64 },
  { label: "ITEM CODE", width: 68 }, { label: "DESCRIPTION", width: 90 }, { label: "LOT NUMBER", width: 62 },
  { label: "MFG DATE", width: 52 }, { label: "EXPIRY DATE", width: 52 }, { label: "EXPIRY CONDITION", width: 96 },
  { label: "LOCATION", width: 64 }, { label: "SPQ", width: 42 }, { label: "BOXES", width: 44 }, { label: "QTY (PCS)", width: 55 },
] as const;

function wrap(text: string, font: PDFFont, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, FONT_SIZE) <= width) line = next;
    else {
      if (line) lines.push(line);
      let chunk = "";
      for (const character of word) {
        const candidate = `${chunk}${character}`;
        if (chunk && font.widthOfTextAtSize(candidate, FONT_SIZE) > width) {
          lines.push(chunk);
          chunk = character;
        } else chunk = candidate;
      }
      line = chunk;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["—"];
}

function cell(page: PDFPage, value: string, x: number, top: number, width: number, height: number, regular: PDFFont, bold: PDFFont, header = false) {
  page.drawRectangle({ x, y: top - height, width, height, color: header ? PDF_THEME.headerFill : rgb(1, 1, 1), borderColor: PDF_THEME.grid, borderWidth: 0.5 });
  const lines = wrap(value, header ? bold : regular, width - 8);
  lines.slice(0, Math.max(1, Math.floor((height - 8) / LINE_HEIGHT))).forEach((line, index) => {
    page.drawText(line, { x: x + 4, y: top - 4 - FONT_SIZE - index * LINE_HEIGHT, size: FONT_SIZE, font: header ? bold : regular, color: PDF_THEME.ink });
  });
}

export async function GET(request: Request, { params }: RouteParams) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.read");
  if (permission.kind !== "authorized") return NextResponse.json({ error: "You do not have access to this pick list." }, { status: 403 });
  const { pickListId } = await params;
  const pickList = await getPickList(db, pickListId);
  if (!pickList) return NextResponse.json({ error: "Pick list not found." }, { status: 404 });

  const [lines, partyRows, expiryLines, template] = await Promise.all([
    getPickListItems(db, pickListId),
    db.select({ name: parties.name, address1: parties.address1, address2: parties.address2 }).from(parties).where(eq(parties.id, pickList.endCustomerPartyId)).limit(1),
    getExpiryAcknowledgementLines(db, pickListId, "generation"),
    getDocumentTemplate(db),
  ]);
  const expiryAcknowledged = (line: (typeof lines)[number]) => expiryLines.some((value) => {
    if (!value || typeof value !== "object") return false;
    const snapshot = value as Record<string, unknown>;
    return snapshot.lotId === line.lotId && snapshot.locationId === line.locationId && snapshot.qty === line.qty;
  });

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Pick List ${pickList.pickListNumber}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const showPrices = pickList.flowType !== "supplies";
  const rawColumns = showPrices
    ? [...BASE_COLUMNS, { label: "UNIT PRICE", width: 62 }, { label: "LINE TOTAL", width: 64 }]
    : [...BASE_COLUMNS];
  const availableWidth = PAGE.width - MARGIN * 2;
  const scale = availableWidth / rawColumns.reduce((sum, column) => sum + column.width, 0);
  const columns = rawColumns.map((column) => ({ ...column, width: column.width * scale }));
  if (showPrices && lines.some((line) => !line.unitPrice)) {
    return NextResponse.json({ error: "The committed pick list is missing a required price snapshot." }, { status: 409 });
  }
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - MARGIN;
  const drawHeader = (continued = false) => {
    page.drawText(template.companyName, { x: MARGIN, y, size: FONT_SIZE, font: bold, color: PDF_THEME.ink });
    page.drawText(`PICK LIST ${pickList.pickListNumber}${continued ? " (CONTINUED)" : ""}`, { x: PAGE.width - MARGIN - 250, y, size: FONT_SIZE, font: bold, color: PDF_THEME.ink });
    y -= 18;
    page.drawText(`Date: ${pickList.createdAt.toISOString().slice(0, 10)}    Status: ${pickList.status.toUpperCase()}    Inventory Model: ${pickList.flowType.toUpperCase()}`, { x: MARGIN, y, size: FONT_SIZE, font: regular, color: PDF_THEME.muted });
    y -= 16;
    page.drawText(`Delivery To: ${partyRows[0]?.name ?? pickList.endCustomerPartyId}`, { x: MARGIN, y, size: FONT_SIZE, font: bold, color: PDF_THEME.ink });
    y -= 14;
    const address = [partyRows[0]?.address1, partyRows[0]?.address2].filter(Boolean).join(", ") || "Address on file";
    const addressLines = wrap(address, regular, availableWidth);
    addressLines.forEach((line, index) => page.drawText(line, { x: MARGIN, y: y - index * LINE_HEIGHT, size: FONT_SIZE, font: regular, color: PDF_THEME.muted }));
    y -= addressLines.length * LINE_HEIGHT + 6;
    if (pickList.flowType === "vmi") {
      page.drawText("Unit prices are per-release reference values only. Authoritative billing is the period VMI statement.", { x: MARGIN, y, size: FONT_SIZE, font: regular, color: PDF_THEME.muted });
      y -= LINE_HEIGHT;
    }
  };
  const headings = () => {
    let x = MARGIN;
    for (const column of columns) {
      cell(page, column.label, x, y, column.width, 24, regular, bold, true);
      x += column.width;
    }
    y -= 24;
  };
  drawHeader();
  headings();
  for (const [index, line] of lines.entries()) {
    const unitPrice = line.unitPrice ? Number(line.unitPrice) : null;
    const currency = line.currency || "PHP";
    const values = ["□", String(index + 1), line.customerItemCode ?? "—", line.itemCode, line.itemDescription ?? "—", line.lotNumber, line.manufactureDate ?? "—", line.expiryDate ?? "—", expiryAcknowledged(line) ? "Past expiry — acknowledged by warehouse staff" : "—", line.locationLabel, line.spq.toLocaleString(), line.numberOfBoxes.toLocaleString(), line.qty.toLocaleString()];
    if (showPrices) {
      values.push(unitPrice === null ? "—" : `${currency} ${unitPrice.toFixed(4)}`);
      values.push(unitPrice === null ? "—" : `${currency} ${(unitPrice * line.qty).toFixed(2)}`);
    }
    const rowHeight = Math.max(22, ...values.map((value, i) => wrap(value, regular, columns[i].width - 8).length * LINE_HEIGHT + 8));
    if (rowHeight > PAGE.height - MARGIN * 2 - 170) {
      return NextResponse.json({ error: "A pick list line is too long to fit on a printable page. Review the line details before downloading again." }, { status: 409 });
    }
    if (y - rowHeight < MARGIN + 42) {
      page = pdf.addPage([PAGE.width, PAGE.height]);
      y = PAGE.height - MARGIN;
      drawHeader(true);
      headings();
    }
    let x = MARGIN;
    values.forEach((value, i) => {
      cell(page, value, x, y, columns[i].width, rowHeight, regular, bold);
      x += columns[i].width;
    });
    y -= rowHeight;
  }
  const boxes = lines.reduce((sum, line) => sum + line.numberOfBoxes, 0);
  const pieces = lines.reduce((sum, line) => sum + line.qty, 0);
  const priceTotals = new Map<string, number>();
  if (showPrices) {
    for (const line of lines) priceTotals.set(line.currency || "PHP", (priceTotals.get(line.currency || "PHP") ?? 0) + Number(line.unitPrice ?? 0) * line.qty);
  }
  const priceTotalText = [...priceTotals.entries()].map(([currency, total]) => `${currency} ${total.toFixed(2)}`).join(" / ");
  const totalLabelWidth = columns.slice(0, 11).reduce((sum, column) => sum + column.width, 0);
  const totalValues = showPrices
    ? [boxes.toLocaleString(), pieces.toLocaleString(), "", priceTotalText]
    : [boxes.toLocaleString(), pieces.toLocaleString()];
  const totalColumnIndexes = showPrices ? [11, 12, 13, 14] : [11, 12];
  const totalHeight = Math.max(24, wrap("TOTAL PICK ALLOCATION", bold, totalLabelWidth - 8).length * LINE_HEIGHT + 8,
    ...totalValues.map((value, index) => wrap(value || " ", bold, columns[totalColumnIndexes[index]!]!.width - 8).length * LINE_HEIGHT + 8));
  if (y - totalHeight < MARGIN + 60) {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
    drawHeader(true);
    headings();
  }
  cell(page, "TOTAL PICK ALLOCATION", MARGIN, y, totalLabelWidth, totalHeight, regular, bold, true);
  let totalX = MARGIN + totalLabelWidth;
  totalValues.forEach((value, index) => {
    const columnIndex = totalColumnIndexes[index]!;
    cell(page, value || " ", totalX, y, columns[columnIndex].width, totalHeight, regular, bold, true);
    totalX += columns[columnIndex].width;
  });
  y -= totalHeight + 22;
  const signoffLabels = ["Prepared by", "Picked by", "Dispatched and verified by"];
  const signoffWidth = availableWidth / signoffLabels.length;
  signoffLabels.forEach((label, index) => {
    const x = MARGIN + index * signoffWidth;
    page.drawText(label, { x, y, size: FONT_SIZE, font: regular, color: PDF_THEME.ink });
    page.drawLine({ start: { x, y: y - 18 }, end: { x: x + signoffWidth - 16, y: y - 18 }, thickness: 0.6, color: PDF_THEME.grid });
  });

  const bytes = await pdf.save();
  const disposition = new URL(request.url).searchParams.get("inline") === "1" ? "inline" : "attachment";
  return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename=\"${pickList.pickListNumber}.pdf\"`, "Cache-Control": "private, no-store" } });
}
