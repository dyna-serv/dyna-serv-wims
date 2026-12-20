import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFImage, type PDFPage, type PDFFont } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { getDashboardKpis, getDashboardMasterInventory } from "@/lib/db/queries/dashboard";
import { db } from "@/lib/db/client";
import { PDF_FONT_SIZE, PDF_PAGE, PDF_THEME, PDF_TYPE_SCALE } from "@/lib/documents/pdf-theme";
import { getDocumentTemplate } from "@/lib/documents/document-template";
import { loadDocumentLogo } from "@/lib/documents/logo-image";
import { applyOfficialPdfMetadata } from "@/lib/documents/pdf-metadata";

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

  const perm = await requirePermission(resolver, "reporting.read");
  const exportPerm = await requirePermission(resolver, "reporting.export");
  const financialPerm = await requirePermission(resolver, "reporting.financial_read");
  if (perm.kind !== "authorized" || exportPerm.kind !== "authorized" || financialPerm.kind !== "authorized") {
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
  applyOfficialPdfMetadata(pdf, {
    title: "Warehouse Operations and Master Inventory Report",
    subject: "Current authorized inventory positions and operational summary",
    author: template.companyName,
  });
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let logoImage: PDFImage | undefined;
  try {
    // Resolves an uploaded data-URL logo as well as a public/ path. The old
    // inline resolution only handled paths, so every uploaded logo silently
    // fell back to logo-hd.png — see lib/documents/logo-image.ts.
    const logo = await loadDocumentLogo(template.logoUrl);
    if (logo) {
      logoImage = logo.format === "png" ? await pdf.embedPng(logo.bytes) : await pdf.embedJpg(logo.bytes);
    }
  } catch {
    // Keep generating the report without a masthead rather than failing it.
  }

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
    if (logoImage) {
      page.drawImage(logoImage, { x: MARGIN, y: 520, width: 34, height: 34 });
    }
    const headerX = MARGIN + (logoImage ? 44 : 0);
    page.drawText(template.companyName.slice(0, 56), { x: headerX, y: 542, size: PDF_TYPE_SCALE.section, font: bold, color: ACCENT_NAVY });
    if (template.subtitle) {
      page.drawText(template.subtitle.slice(0, 78), { x: headerX, y: 526, size: PDF_TYPE_SCALE.caption, font: regular, color: MUTED });
    }

    page.drawText(`GENERATED: ${nowStr}`, { x: 610, y: 542, size: PDF_TYPE_SCALE.caption, font: bold, color: INK });
    if (totalPages > 1) {
      page.drawText(`PAGE ${pageNum} OF ${totalPages}`, { x: 740, y: 554, size: PDF_TYPE_SCALE.caption, font: bold, color: MUTED });
    }

    if (isFirstPage) {
      // Top KPI Summary Cards on First Page
      const kpiY = 506;
      const cardW = (PAGE_WIDTH - MARGIN * 2 - 24) / 4;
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
        const cx = MARGIN + i * (cardW + 8);
        page.drawRectangle({
          x: cx,
          y: kpiY - 62,
          width: cardW,
          height: 62,
          color: HEADER_FILL,
          borderColor: GRID,
          borderWidth: 0.6,
        });
        page.drawText(card.title, { x: cx + 6, y: kpiY - 12, size: PDF_TYPE_SCALE.caption, font: bold, color: ACCENT_NAVY });
        page.drawText(card.value, { x: cx + 6, y: kpiY - 26, size: PDF_FONT_SIZE, font: bold, color: INK });
        wrapText(card.sub, regular, PDF_TYPE_SCALE.caption, cardW - 12).forEach((line, index) => {
          page.drawText(line, { x: cx + 6, y: kpiY - 38 - index * (PDF_TYPE_SCALE.caption + 1), size: PDF_TYPE_SCALE.caption, font: regular, color: MUTED });
        });
      });

      const tableTitleY = 438;
      page.drawText("LIVE MASTER INVENTORY POSITIONS & BALANCES", { x: MARGIN, y: tableTitleY, size: PDF_TYPE_SCALE.section, font: bold, color: ACCENT_NAVY });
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
    const maxHeight = pageRows.length === 0 ? 280 : 392;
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

  if (pageRows.some((items, index) => items.some((row) => row.height > (index === 0 ? 280 : 392)))) {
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

    // On final page, render the signature footer
    if (pageIndex === totalPages) {
      const footerY = 54;
      page.drawLine({ start: { x: MARGIN, y: footerY + 16 }, end: { x: PAGE_WIDTH - MARGIN, y: footerY + 16 }, thickness: 0.8, color: GRID });
      page.drawText("Confidential — Dyna-Serv WIMS Operations Report. Retention: Permanent hot/cold archival.", {
        x: MARGIN,
        y: footerY + 4,
        size: PDF_TYPE_SCALE.caption,
        font: regular,
        color: MUTED,
      });

      const sigW = 160;
      page.drawText("PREPARED BY:", { x: PAGE_WIDTH - MARGIN - sigW * 2 - 20, y: footerY + 4, size: PDF_TYPE_SCALE.caption, font: bold, color: INK });
      page.drawLine({ start: { x: PAGE_WIDTH - MARGIN - sigW * 2 - 20, y: footerY - 14 }, end: { x: PAGE_WIDTH - MARGIN - sigW - 30, y: footerY - 14 }, thickness: 0.6, color: INK });

      page.drawText("VERIFIED BY:", { x: PAGE_WIDTH - MARGIN - sigW, y: footerY + 4, size: PDF_TYPE_SCALE.caption, font: bold, color: INK });
      page.drawLine({ start: { x: PAGE_WIDTH - MARGIN - sigW, y: footerY - 14 }, end: { x: PAGE_WIDTH - MARGIN, y: footerY - 14 }, thickness: 0.6, color: INK });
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
