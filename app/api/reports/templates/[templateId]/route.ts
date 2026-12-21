import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import {
  getDeliveryPerformanceReport,
  getThroughputReport,
  getTradingMarginReport,
  getVmiBillingReconciliationReport,
} from "@/lib/db/queries/reports";
import { reportRangeFromParams } from "@/lib/reports/filters";
import { PDF_FONT_SIZE, PDF_PAGE, PDF_THEME } from "@/lib/documents/pdf-theme";

type ReportRow = Array<string | number>;
type ReportDefinition = { title: string; columns: string[]; rows: ReportRow[] };

function safePdfText(value: string | number): string {
  return String(value)
    .replace(/[–—−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₱/g, "PHP ")
    .replace(/·/g, " | ")
    .replace(/[^\x20-\x7E]/g, "?");
}

const PAGE = PDF_PAGE.landscape;
const MARGIN = PDF_THEME.margin;
const SIZE = PDF_FONT_SIZE;
const LINE = SIZE + 2;

function wrapText(value: string, font: PDFFont, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, SIZE) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (font.widthOfTextAtSize(word, SIZE) <= maxWidth) {
      line = word;
      continue;
    }
    let chunk = "";
    for (const character of word) {
      const next = `${chunk}${character}`;
      if (chunk && font.widthOfTextAtSize(next, SIZE) > maxWidth) {
        lines.push(chunk);
        chunk = character;
      } else chunk = next;
    }
    line = chunk;
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["—"];
}

function drawCell(page: PDFPage, value: string, x: number, top: number, width: number, height: number, font: PDFFont, bold: PDFFont, header = false) {
  page.drawRectangle({ x, y: top - height, width, height, color: header ? PDF_THEME.headerFill : rgb(1, 1, 1), borderColor: PDF_THEME.grid, borderWidth: 0.5 });
  const activeFont = header ? bold : font;
  const lines = wrapText(value, activeFont, width - 8);
  lines.forEach((line, index) => page.drawText(line, {
    x: x + 4,
    y: top - 4 - SIZE - index * LINE,
    size: SIZE,
    font: activeFont,
    color: PDF_THEME.ink,
  }));
}

class ReportRowTooTallError extends Error {}

function renderPdf(definition: ReportDefinition): Promise<Uint8Array> {
  return (async () => {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const pageWidth = PAGE.width;
    const pageHeight = PAGE.height;
    const rows = definition.rows.length ? definition.rows : [["No matching report records"]];
    const headers = definition.rows.length ? definition.columns : ["Result"];
    const contentWidth = pageWidth - MARGIN * 2;
    const colWidth = contentWidth / headers.length;
    const columns = headers.map((header) => safePdfText(header));
    const normalizedRows = rows.map((row) => columns.map((_, index) => safePdfText(row[index] ?? "—")));
    const headerHeight = Math.max(24, ...columns.map((value) => wrapText(value, bold, colWidth - 8).length * LINE + 8));
    const pageRows = normalizedRows.map((row) => {
      const values = row.map((value) => wrapText(value, regular, colWidth - 8));
      const height = Math.max(22, ...values.map((lines) => lines.length * LINE + 8));
      if (height > pageHeight - MARGIN * 2 - 70 - headerHeight) throw new ReportRowTooTallError("Report row exceeds printable page height.");
      return { values: row, height };
    });
    const pageGroups: typeof pageRows[] = [];
    let cursor = 0;
    while (cursor < pageRows.length || pageGroups.length === 0) {
      const firstPage = pageGroups.length === 0;
      const titleSpace = firstPage ? 48 : 34;
      const available = pageHeight - MARGIN * 2 - titleSpace - headerHeight;
      const current: typeof pageRows = [];
      let used = 0;
      while (cursor < pageRows.length) {
        const next = pageRows[cursor]!;
        if (current.length > 0 && used + next.height > available) break;
        current.push(next);
        used += next.height;
        cursor += 1;
      }
      pageGroups.push(current);
    }

    const generated = new Date().toISOString().slice(0, 10);
    for (const [pageIndex, items] of pageGroups.entries()) {
      const page = pdf.addPage([pageWidth, pageHeight]);
      let y = pageHeight - MARGIN;
      page.drawText(definition.title, { x: MARGIN, y: y - SIZE, size: SIZE, font: bold, color: PDF_THEME.ink });
      y -= 18;
      const pageLabel = `Generated ${generated}  Page ${pageIndex + 1} of ${pageGroups.length}`;
      page.drawText(pageLabel, { x: pageWidth - MARGIN - regular.widthOfTextAtSize(pageLabel, SIZE), y: y - SIZE, size: SIZE, font: regular, color: PDF_THEME.muted });
      y -= 16;
      let x = MARGIN;
      columns.forEach((header) => {
        drawCell(page, header, x, y, colWidth, headerHeight, regular, bold, true);
        x += colWidth;
      });
      y -= headerHeight;
      for (const row of items) {
        x = MARGIN;
        row.values.forEach((value) => {
          drawCell(page, value, x, y, colWidth, row.height, regular, bold);
          x += colWidth;
        });
        y -= row.height;
      }
    }
    return pdf.save();
  })();
}

export async function GET(request: Request, { params }: { params: Promise<{ templateId: string }> }) {
  const { templateId } = await params;
  if (!["tpl-02", "tpl-03", "tpl-04", "tpl-05"].includes(templateId)) {
    return NextResponse.json({ message: "This report template is unavailable." }, { status: 404 });
  }

  const resolver = await createPageResolver();
  const read = await requirePermission(resolver, "reporting.read");
  const exportAccess = await requirePermission(resolver, "reporting.export");
  const financial = await requirePermission(resolver, "reporting.financial_read");
  const financialTemplate = templateId === "tpl-02" || templateId === "tpl-05";
  if ((read.kind !== "authorized" && financial.kind !== "authorized") || exportAccess.kind !== "authorized") {
    return NextResponse.json({ message: "You do not have access to export this report." }, { status: 403 });
  }
  if (financialTemplate && financial.kind !== "authorized") {
    return NextResponse.json({ message: "You do not have access to this financial report." }, { status: 403 });
  }

  const url = new URL(request.url);
  const range = reportRangeFromParams({
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    interval: url.searchParams.get("interval") ?? undefined,
    flow: url.searchParams.get("flow") ?? undefined,
  });
  let report: ReportDefinition;
  if (templateId === "tpl-02") {
    const data = await getVmiBillingReconciliationReport();
    report = { title: "VMI Storage & CBM Reconciliation Statement", columns: ["Organization", "CBM", "Rate / Day", "Accrued", "Unbilled Days", "Status"], rows: data.map((row) => [row.clientName, row.occupiedCbm, row.contractedRatePerCbmDay, row.mtdAccruedStorage, row.unbilledDays, row.billingStatus]) };
  } else if (templateId === "tpl-03") {
    const data = await getThroughputReport(range.interval, range);
    report = { title: "Warehouse Throughput & Movement Audit", columns: ["Period", "Inbound Qty", "Outbound Qty", "VMI Qty", "Trading Qty", "Supplies Qty"], rows: data.map((row) => [row.label, row.inboundQty, row.outboundQty, row.vmiQty ?? 0, row.tradingQty ?? 0, row.suppliesQty ?? 0]) };
  } else if (templateId === "tpl-04") {
    const data = await getDeliveryPerformanceReport(range);
    report = { title: "Delivery OTIF & Carrier SLA Performance", columns: ["Period", "On-time in-full (%)"], rows: data.map((row) => [row.period, row.conformanceRate]) };
  } else {
    const data = await getTradingMarginReport();
    report = { title: "Trading Revenue & Realized Margin Report", columns: ["Period", "Revenue", "COGS", "Margin (%)"], rows: data.marginHistory.map((row) => [row.period, row.grossRevenue, row.cogs, row.marginPct]) };
  }

  try {
    const bytes = await renderPdf(report);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${templateId}-report-${new Date().toISOString().slice(0, 10)}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof ReportRowTooTallError) {
      return NextResponse.json({ message: "A report value is too long to fit on a page. Review the source record and try again." }, { status: 409 });
    }
    console.error("Report PDF generation failed:", error);
    return NextResponse.json({ message: "The report PDF could not be generated." }, { status: 500 });
  }
}
