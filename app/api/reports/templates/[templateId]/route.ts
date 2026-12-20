import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import {
  getDeliveryPerformanceReport,
  getThroughputReport,
  getTradingMarginReport,
  getVmiBillingReconciliationReport,
} from "@/lib/db/queries/reports";
import { reportRangeFromParams } from "@/lib/reports/filters";

type ReportRow = Array<string | number>;
type ReportDefinition = { title: string; columns: string[]; rows: ReportRow[] };

function safePdfText(value: string | number): string {
  return String(value).replace(/[^\x20-\x7E]/g, "-");
}

function renderPdf(definition: ReportDefinition): Promise<Uint8Array> {
  return (async () => {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const pageWidth = 842;
    const pageHeight = 595;
    const margin = 42;
    const pageSize = 31;
    const rows = definition.rows.length ? definition.rows : [["No matching report records"]];
    const headers = definition.rows.length ? definition.columns : ["Result"];

    for (let offset = 0; offset < rows.length || offset === 0; offset += pageSize) {
      const page = pdf.addPage([pageWidth, pageHeight]);
      page.drawText(definition.title, { x: margin, y: pageHeight - 48, size: 17, font: bold, color: rgb(0.08, 0.16, 0.29) });
      page.drawText(`Generated ${new Date().toISOString()}  |  Page ${Math.floor(offset / pageSize) + 1}`, {
        x: margin, y: pageHeight - 66, size: 8, font: regular, color: rgb(0.35, 0.4, 0.47),
      });
      const contentWidth = pageWidth - margin * 2;
      const colWidth = contentWidth / headers.length;
      const headerY = pageHeight - 98;
      page.drawRectangle({ x: margin, y: headerY - 22, width: contentWidth, height: 22, color: rgb(0.91, 0.94, 0.97) });
      headers.forEach((header, index) => page.drawText(safePdfText(header).slice(0, 26), {
        x: margin + index * colWidth + 5, y: headerY - 15, size: 8, font: bold, color: rgb(0.08, 0.16, 0.29),
      }));
      const pageRows = rows.slice(offset, offset + pageSize);
      pageRows.forEach((row, rowIndex) => {
        const y = headerY - 40 - rowIndex * 13;
        row.forEach((cell, colIndex) => page.drawText(safePdfText(cell).slice(0, 32), {
          x: margin + colIndex * colWidth + 5, y, size: 7.5, font: regular, color: rgb(0.12, 0.15, 0.19),
        }));
        page.drawLine({ start: { x: margin, y: y - 3 }, end: { x: pageWidth - margin, y: y - 3 }, thickness: 0.25, color: rgb(0.86, 0.88, 0.91) });
      });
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
    console.error("Report PDF generation failed:", error);
    return NextResponse.json({ message: "The report PDF could not be generated." }, { status: 500 });
  }
}
