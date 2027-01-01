import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { parties } from "@/lib/db/schema/parties";
import { getPickList, getPickListItems, getExpiryAcknowledgementLines } from "@/lib/db/queries/withdrawals";
import { PickListPrintButton } from "./_components/PickListPrintButton";
import { MasterDocumentHeader } from "@/components/print/MasterDocumentHeader";
import { DocumentPrintStyles } from "@/components/print/DocumentPrintStyles";
import { getDocumentTemplate } from "@/lib/documents/document-template";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI (Vendor Managed Inventory)",
  trading: "Trading Inventory",
  supplies: "Internal Supplies",
};

export default async function PickListPrintPage({
  params,
}: {
  params: Promise<{ pickListId: string }>;
}) {
  const { pickListId } = await params;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "pick_list.read");
  if (permission.kind !== "authorized") notFound();

  const pickList = await getPickList(db, pickListId);
  if (!pickList) notFound();

  const [lines, partyRows, expiryAcknowledgementLines] = await Promise.all([
    getPickListItems(db, pickListId),
    db
      .select({ name: parties.name, address1: parties.address1, address2: parties.address2 })
      .from(parties)
    .where(eq(parties.id, pickList.endCustomerPartyId))
      .limit(1),
    getExpiryAcknowledgementLines(db, pickListId, "generation"),
  ]);
  const expiryAcknowledged = (line: (typeof lines)[number]) => expiryAcknowledgementLines.some((value) => {
    if (!value || typeof value !== "object") return false;
    const snapshot = value as Record<string, unknown>;
    return snapshot.lotId === line.lotId && snapshot.locationId === line.locationId && snapshot.qty === line.qty;
  });

  const party = partyRows[0];
  const template = await getDocumentTemplate(db);
  const totalBoxes = lines.reduce((total, line) => total + line.numberOfBoxes, 0);
  const totalPieces = lines.reduce((total, line) => total + line.qty, 0);
  const showPrices = pickList.flowType !== "supplies";
  const priceTotals = new Map<string, number>();
  for (const line of lines) {
    if (line.unitPrice) priceTotals.set(line.currency || "PHP", (priceTotals.get(line.currency || "PHP") ?? 0) + Number(line.unitPrice) * line.qty);
  }

  return (
    <main data-document-root className="mx-auto w-full max-w-7xl bg-surface-white pb-10 print:max-w-none print:p-0">
      <DocumentPrintStyles orientation="landscape" />
      {/* Print media rules */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media print {
              [data-testid="desktop-sidebar"], [data-testid="floor-tab-bar"], .print-hide {
                display: none !important;
              }
              body {
                background: #FFFFFF !important;
                color: #000000 !important;
              }
              main {
                padding: 0 !important;
                margin: 0 !important;
                max-width: none !important;
                width: 100% !important;
              }
              @page {
                size: A4 landscape;
                margin: 8mm;
              }
              table {
                width: 100% !important;
                page-break-inside: auto;
              }
              thead {
                display: table-header-group !important;
              }
              tfoot {
                display: table-footer-group !important;
              }
              tr {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
              .avoid-break {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
            }
          `,
        }}
      />

      {/* Screen Toolbar */}
      <div className="print-hide mb-6 flex items-center justify-between gap-4 rounded-xl border border-outline-variant/30 bg-surface-light-grey p-4 shadow-elevation-1">
        <PageBreadcrumb
          backHref="/inventory?tab=pick-lists"
          backLabel="Pick Lists"
          currentLabel={pickList.pickListNumber}
          monoCurrent
          className="mb-0"
        />
        <PickListPrintButton />
      </div>

      {/* Standardized Pick List Document Container */}
      <article className="rounded-xl border border-slate-300 bg-surface-white p-6 shadow-elevation-2 print:border-0 print:p-0 print:shadow-none">
        {/* Master Document Uniform Header */}
        <MasterDocumentHeader
          documentTitle="Official Warehouse Pick List"
          documentNumber={pickList.pickListNumber}
          documentDate={pickList.createdAt}
          companyName={template.companyName}
          logoUrl={template.logoUrl}
          subtitle={template.subtitle}
          facilityAddress={template.facilityAddress}
          contactInfo={template.contactInfo}
          taxOrPezaReg={template.taxOrPezaReg}
          isoAccreditation={template.isoAccreditation}
          headerAlignment={template.headerAlignment}
          titleAlignment={template.titleAlignment}
          orientation="landscape"
          showPrintButton={false}
        />

        <header className="border-b-2 border-slate-800 pb-3">

          {/* Delivery & Shipment Info Grid */}
          <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 font-mono text-[11px] sm:grid-cols-4">
            <div className="col-span-2">
              <p className="text-[9px] font-bold uppercase text-slate-500">Delivery To ({pickList.flowType === "vmi" ? "End Customer" : "Customer"})</p>
              <p className="mt-0.5 font-bold text-slate-900">{party?.name ?? pickList.endCustomerPartyId}</p>
              <p className="text-[10px] text-slate-500 truncate">
                {[party?.address1, party?.address2].filter(Boolean).join(", ") || "Address on file"}
              </p>
            </div>
            <div>
              <p className="text-[9px] font-bold uppercase text-slate-500">Inventory Model</p>
              <p className="mt-0.5 font-bold text-slate-900">
                {FLOW_LABELS[pickList.flowType] ?? pickList.flowType.toUpperCase()}
              </p>
            </div>
            <div>
              <p className="text-[9px] font-bold uppercase text-slate-500">Pick List Status</p>
              <p className="mt-0.5 font-bold uppercase text-brand-navy">{pickList.status}</p>
            </div>
          </div>
        </header>

        {pickList.flowType === "vmi" && (
          <p className="mt-2 font-body text-text-secondary">Unit prices are per-release reference values only. Authoritative billing is the period VMI statement.</p>
        )}

        {/* Pick List Line Items Table */}
        <section className="mt-4">
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="font-heading text-xs font-bold uppercase tracking-wider text-slate-800">
              Items to Pick ({lines.length} Lines)
            </h2>
            <span className="font-mono text-[10px] uppercase font-bold text-slate-500">
              Total Boxes: {totalBoxes.toLocaleString()} &bull; Total PCS: {totalPieces.toLocaleString()}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table data-document-table className="w-full min-w-[1080px] border-collapse border border-slate-300 font-mono text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-[10px]">
                  <th data-document-compact-no-wrap className="border border-slate-300 px-1 py-1.5 text-center text-[8px] uppercase font-bold tracking-normal text-slate-700 min-w-[3.5rem] whitespace-nowrap">
                    Check
                  </th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700 w-8">#</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Customer Item Code</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Item Code</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Description</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Lot Number</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Mfg Date</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Expiry Date</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left uppercase font-bold tracking-wider text-slate-700">Expiry Condition at Generation</th>
                  <th data-document-compact-no-wrap className="border border-slate-300 px-1 py-1.5 text-left uppercase font-bold tracking-normal text-slate-700 whitespace-nowrap" style={{ minWidth: "44pt" }}>Location</th>
                  <th data-document-compact-no-wrap className="border border-slate-300 px-1 py-1.5 text-right uppercase font-bold tracking-normal text-slate-700 whitespace-nowrap" style={{ minWidth: "36pt" }}>SPQ</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right uppercase font-bold tracking-wider text-slate-700">Boxes</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right uppercase font-bold tracking-wider text-slate-700">Qty (PCS)</th>
                  {showPrices && <th className="border border-slate-300 px-2 py-1.5 text-right uppercase font-bold tracking-wider text-slate-700">Unit Price</th>}
                  {showPrices && <th className="border border-slate-300 px-2 py-1.5 text-right uppercase font-bold tracking-wider text-slate-700">Line Total</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {lines.map((line, index) => {
                  return (
                    <tr key={line.id} className="hover:bg-slate-50">
                      {/* Physical Floor Verification Checkbox Box */}
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        <div className="mx-auto h-3.5 w-3.5 rounded border border-slate-500 bg-surface-white" />
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-500 font-bold">{index + 1}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-bold text-slate-900">{line.customerItemCode ?? "—"}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-600">{line.itemCode}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-800 max-w-[200px] truncate">{line.itemDescription ?? "—"}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-bold text-slate-900">{line.lotNumber}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{line.manufactureDate ?? "—"}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{line.expiryDate ?? "—"}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{expiryAcknowledged(line) ? "Past expiry — acknowledged by warehouse staff" : "—"}</td>
                      <td data-document-compact-no-wrap className="border border-slate-300 px-1 py-1.5 font-bold text-brand-navy whitespace-nowrap" style={{ minWidth: "44pt" }}>{line.locationLabel}</td>
                      <td data-document-compact-no-wrap className="border border-slate-300 px-1 py-1.5 text-right font-bold text-brand-navy whitespace-nowrap" style={{ minWidth: "36pt" }}>{line.spq.toLocaleString()}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-bold text-slate-900">
                        {line.numberOfBoxes.toLocaleString()}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-bold text-brand-navy">
                        {line.qty.toLocaleString()}
                      </td>
                      {showPrices && <td className="border border-slate-300 px-2 py-1.5 text-right">{line.unitPrice ? `${line.currency} ${Number(line.unitPrice).toFixed(4)}` : "—"}</td>}
                      {showPrices && <td className="border border-slate-300 px-2 py-1.5 text-right font-bold">{line.unitPrice ? `${line.currency} ${(Number(line.unitPrice) * line.qty).toFixed(2)}` : "—"}</td>}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-800 bg-slate-100 font-bold">
                <tr>
                  <td colSpan={11} className="border border-slate-300 px-2 py-1.5 text-right text-[10px] uppercase text-slate-800">
                    Total Pick Allocation:
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right text-brand-navy">
                    {totalBoxes.toLocaleString()} boxes
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right text-brand-navy">
                    {totalPieces.toLocaleString()} pcs
                  </td>
                  {showPrices && <td className="border border-slate-300 px-2 py-1.5 text-right">—</td>}
                  {showPrices && <td className="border border-slate-300 px-2 py-1.5 text-right text-brand-navy">{[...priceTotals.entries()].map(([currency, total]) => `${currency} ${total.toFixed(2)}`).join(" / ") || "—"}</td>}
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Avoid breaking across pages for summary and sign-offs */}
        <div className="avoid-break mt-6">
          {/* Document Footer & Triple Sign-Off Authorization */}
          <footer className="grid grid-cols-3 gap-4 border-t border-slate-300 pt-4 font-mono text-[10px]">
            <div className="rounded-lg border border-slate-300 bg-slate-50/50 p-3">
              <p className="uppercase font-bold text-slate-700">Prepared By (Supervisor):</p>
              <div className="mt-8 border-b border-dashed border-slate-400" />
              <div className="mt-1 flex justify-between text-slate-500">
                <span>Signature</span>
                <span>Date</span>
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-slate-50/50 p-3">
              <p className="uppercase font-bold text-slate-700">Picked By (Floor Staff):</p>
              <div className="mt-8 border-b border-dashed border-slate-400" />
              <div className="mt-1 flex justify-between text-slate-500">
                <span>Signature</span>
                <span>Date</span>
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-slate-50/50 p-3">
              <p className="uppercase font-bold text-brand-navy">Dispatched &amp; Verified By:</p>
              <div className="mt-8 border-b border-dashed border-slate-400" />
              <div className="mt-1 flex justify-between text-slate-500">
                <span>Signature</span>
                <span>Date</span>
              </div>
            </div>
          </footer>
        </div>
      </article>
    </main>
  );
}
