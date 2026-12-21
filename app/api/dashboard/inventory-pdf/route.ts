import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getDashboardKpis, getDashboardMasterInventory } from "@/lib/db/queries/dashboard";
import { db } from "@/lib/db/client";
import { PDF_FONT_SIZE, PDF_PAGE, PDF_THEME, PDF_TYPE_SCALE } from "@/lib/documents/pdf-theme";
import { getDocumentTemplate } from "@/lib/documents/document-template";

const { width: PAGE_WIDTH, height: PAGE_HEIGHT } = PDF_PAGE.landscape;
const { margin: MARGIN, ink: INK, muted: MUTED, grid: GRID, headerFill: HEADER_FILL, accentNavy: ACCENT_NAVY } = PDF_THEME;

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      if (line) {
        lines.push(line);
        line = "";
      }
      let chunk = "";
      for (const character of word) {
        const candidate = `${chunk}${character}`;
        if (chunk && font.widthOfTextAtSize(candidate, size) > maxWidth) {
          lines.push(chunk);
          chunk = character;
        } else {
          chunk = candidate;
        }
      }
      line = chunk;
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["—"];
}

function drawCell(
  page: PDFPage,
  value: string,
  x: number,
  top: number,
  width: number,
  height: number,
  font: PDFFont,
  size: number,
  align: "left" | "center" | "right" = "left",
  fillColor?: ReturnType<typeof rgb>
) {
  page.drawRectangle({
    x,
    y: top - height,
    width,
    height,
    borderColor: GRID,
    borderWidth: 0.5,
    color: fillColor,
  });

  const lines = wrapText(value, font, size, width - 8);
  const lineHeight = size + 2;
  const textBlockHeight = (lines.length - 1) * lineHeight + size;
  const startY = top - (height - textBlockHeight) / 2 - size;

  lines.forEach((line, index) => {
    const lineWidth = font.widthOfTextAtSize(line, size);
    let drawX = x + 4;
    if (align === "center") {
      drawX = x + (width - lineWidth) / 2;
    } else if (align === "right") {
      drawX = x + width - lineWidth - 4;
    }
    page.drawText(line, {
      x: drawX,
      y: startY - index * lineHeight,
      size,
      font,
      color: INK,
    });
  });
}

export async function GET() {
  const resolver = await createPageResolver();
  const resolution = await resolver.getContext();
  if (resolution.kind !== "authorized") {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const exportPerm = await requirePermission(resolver, "reporting.export");
  const financialPerm = await requirePermission(resolver, "reporting.financial_read");
  if (exportPerm.kind !== "authorized" || financialPerm.kind !== "authorized") {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const [kpiData, firstInventoryPage] = await Promise.all([
    getDashboardKpis(),
    getDashboardMasterInventory({ limit: 500, offset: 0 }),
  ]);
  const allItems = [...firstInventoryPage.items];
  const inventoryPageSize = 500;
  for (let offset = inventoryPageSize; ; offset += inventoryPageSize) {
    const nextPage = await getDashboardMasterInventory({ limit: inventoryPageSize, offset });
    if (nextPage.items.length === 0) break;
    allItems.push(...nextPage.items);
    if (nextPage.items.length < inventoryPageSize) break;
  }
  const template = await getDocumentTemplate(db);

  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const nowStr = new Date().toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const headings = ["ITEM CODE", "DESCRIPTION", "INVENTORY MODEL", "VENDOR / ORGANIZATION", "AVAILABLE QTY", "REORDER LVL", "STATUS", "LOCATION"];
  const widths = [85, 210, 50, 150, 90, 75, 65, 60.89];

  function renderPageHeader(page: PDFPage, pageNum: number, totalPages: number, isFirstPage: boolean): number {
    page.drawText(template.companyName, { x: MARGIN, y: 552, size: PDF_FONT_SIZE, font: bold, color: INK });
    const pageLabel = totalPages > 1 ? `${nowStr}  |  Page ${pageNum} of ${totalPages}` : nowStr;
    page.drawText(pageLabel, { x: PAGE_WIDTH - MARGIN - regular.widthOfTextAtSize(pageLabel, PDF_FONT_SIZE), y: 552, size: PDF_FONT_SIZE, font: regular, color: MUTED });

    if (isFirstPage) {
      page.drawText("Inventory summary", { x: MARGIN, y: 528, size: PDF_FONT_SIZE, font: bold, color: INK });
      const kpiY = 508;
      const cardW = (PAGE_WIDTH - MARGIN * 2) / 4;
      const cards = [
        {
          title: "TOTAL INVENTORY VALUATION",
          value: `$${kpiData.valuation.total.toLocaleString()}`,
          sub: `VMI: $${(kpiData.valuation.vmiAmount / 1000000).toFixed(1)}M | Trading: $${(kpiData.valuation.tradingAmount / 1000).toFixed(0)}K`,
        },
        {
          title: "ACTIVE QUEUES & WRRs",
          value: `${kpiData.floorQueues.activePickLists} Picks / ${kpiData.floorQueues.pendingReceivingWrrs} WRRs`,
          sub: `${kpiData.floorQueues.pendingQcInspections} QC Inspections Pending`,
        },
        {
          title: "STOCK HEALTH & RISKS",
          value: `${kpiData.stockHealth.lowStockCount} Low Stock`,
          sub: `${kpiData.stockHealth.heldLotsCount} Quarantined Lots | ${kpiData.stockHealth.qcPassRatePct}% QC`,
        },
        {
          title: "SETTLEMENT & BILLING MTD",
          value: `$${kpiData.financialSummary.pendingBillingAmount.toLocaleString()}`,
          sub: `${kpiData.financialSummary.pendingInvoicesCount} Invoices | Margin: ${kpiData.financialSummary.tradingMarginPct}%`,
        },
      ];

      cards.forEach((card, i) => {
        const cx = MARGIN + i * cardW;
        page.drawText(card.title, { x: cx, y: kpiY, size: PDF_TYPE_SCALE.caption, font: bold, color: ACCENT_NAVY });
        page.drawText(card.value, { x: cx, y: kpiY - 15, size: PDF_FONT_SIZE, font: bold, color: INK });
        wrapText(card.sub, regular, PDF_TYPE_SCALE.caption, cardW - 10).forEach((line, index) => {
          page.drawText(line, { x: cx, y: kpiY - 29 - index * (PDF_TYPE_SCALE.caption + 2), size: PDF_TYPE_SCALE.caption, font: regular, color: MUTED });
        });
      });

      const tableTitleY = 430;
      page.drawText("Inventory positions", { x: MARGIN, y: tableTitleY, size: PDF_FONT_SIZE, font: bold, color: INK });
      const colHeaderY = tableTitleY - 8;
      let x = MARGIN;
      headings.forEach((heading, index) => {
        drawCell(page, heading, x, colHeaderY, widths[index], 28, bold, PDF_TYPE_SCALE.table, index >= 4 && index <= 5 ? "right" : index === 2 || index === 6 ? "center" : "left", HEADER_FILL);
        x += widths[index];
      });
      return colHeaderY - 28;
    } else {
      const colHeaderY = 506;
      let x = MARGIN;
      headings.forEach((heading, index) => {
        drawCell(page, heading, x, colHeaderY, widths[index], 28, bold, PDF_TYPE_SCALE.table, index >= 4 && index <= 5 ? "right" : index === 2 || index === 6 ? "center" : "left", HEADER_FILL);
        x += widths[index];
      });
      return colHeaderY - 28;
    }
  }

  const rowValues = (item: (typeof allItems)[number]) => [
    item.itemCode,
    item.description,
    item.flowType.toUpperCase(),
    item.partyName,
    `${item.availableQty.toLocaleString()} ${item.uom}`,
    `${item.reorderLevel.toLocaleString()} ${item.uom}`,
    item.status === "available" ? "AVAILABLE" : item.status === "low_stock" ? "LOW STOCK" : "HELD",
    item.primaryLocation,
  ];
  const rows = allItems.map((item) => {
    const values = rowValues(item);
    const rowHeight = Math.max(
      18,
      ...values.map((value, index) =>
        wrapText(value, regular, PDF_TYPE_SCALE.table, widths[index]! - 8).length * (PDF_TYPE_SCALE.table + 2) + 8,
      ),
    );
    return { item, values, height: rowHeight };
  });
  type InventoryPdfRow = (typeof rows)[number];
  const pageRows: InventoryPdfRow[][] = [];
  let rowCursor = 0;
  while (rowCursor < rows.length || pageRows.length === 0) {
      const maxHeight = pageRows.length === 0 ? 350 : 392;
    const current: InventoryPdfRow[] = [];
    let usedHeight = 0;
    while (rowCursor < rows.length) {
      const next = rows[rowCursor]!;
      if (current.length > 0 && usedHeight + next.height > maxHeight) break;
      current.push(next);
      usedHeight += next.height;
      rowCursor += 1;
    }
    pageRows.push(current);
  }
  const totalPages = pageRows.length;

  if (pageRows.some((items, index) => items.some((row) => row.height > (index === 0 ? 350 : 392)))) {
    return NextResponse.json({ error: "An inventory value is too long to fit on a printable report page. Review the source record before downloading again." }, { status: 409 });
  }

  for (const [pageOffset, pageItems] of pageRows.entries()) {
    const pageIndex = pageOffset + 1;
    const isFirst = pageIndex === 1;
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let rowTop = renderPageHeader(page, pageIndex, totalPages, isFirst);
    for (const { values, height } of pageItems) {
      let x = MARGIN;

      values.forEach((value, col) => {
        drawCell(
          page,
          value,
          x,
          rowTop,
          widths[col],
          height,
          col === 0 ? bold : regular,
          PDF_TYPE_SCALE.table,
          col >= 4 && col <= 5 ? "right" : col === 2 || col === 6 ? "center" : "left"
        );
        x += widths[col];
      });

      rowTop -= height;
    }

  }

  const bytes = await pdf.save();
  const dateTag = new Date().toISOString().slice(0, 10);

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="wms-operations-inventory-report-${dateTag}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
