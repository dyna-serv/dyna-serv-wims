"use client";

import { useState } from "react";
import { Printer, Download, ChevronDown, ChevronUp, FileText } from "@/components/ui/icons";
import { SoaStatusSelect, type SoaStatus } from "@/components/billing/SoaStatusSelect";
import { MasterDocumentHeader } from "@/components/print/MasterDocumentHeader";
import { DocumentPrintStyles } from "@/components/print/DocumentPrintStyles";
import { DEFAULT_DOCUMENT_TEMPLATE, type DocumentTemplate } from "@/lib/documents/document-template";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";

export interface SoaCategory {
  name: string;
  code: string;
  amount: number;
  sectionId: string;
}

export interface SoaData {
  soaNumber: string;
  customerName: string;
  customerCode: string;
  customerAddress: string;
  contractNumber: string;
  billingPeriod: string;
  billingPeriodStart: string;
  billingPeriodEnd: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: number;
  openingBalanceUsd: number;
  currentChargesUsd: number;
  debitAdjustmentsUsd: number;
  creditsUsd: number;
  paymentsAppliedUsd: number;
  outstandingBalanceUsd: number;
  status?: string;
  categories: SoaCategory[];
}

export interface DailyStorageRow {
  date: string;
  beg: number;
  inFg: number;
  inRaw: number;
  outFg: number;
  outRaw: number;
  end: number;
  rate: number;
  amount: number;
}

export interface DeliveryRow {
  date: string;
  dr: string;
  consignee: string;
  delCharge: number;
  docCharge: number;
  remarks: string;
}

export interface LoaRow {
  permit: string;
  scope: string;
  validFrom: string;
  validTo: string;
  rate: number;
}

export interface OtherChargeRow {
  name: string;
  code: string;
  amount: number;
  notes: string;
}

export interface ManpowerRow {
  role: string;
  hours: number;
  rate: number;
  amount: number;
  notes: string;
}

interface SoaDetailClientProps {
  soaData: SoaData;
  documentTemplate?: DocumentTemplate;
  cbmRows?: DailyStorageRow[];
  deliveryRows?: DeliveryRow[];
  loaRows?: LoaRow[];
  manpowerRows?: ManpowerRow[];
  otherChargeRows?: OtherChargeRow[];
}

// ── Utilities ──────────────────────────────────────────────────────────────────

function usd(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function AppendixSection({
  title,
  children,
  id,
  pageBreakBefore,
}: {
  title: string;
  children: React.ReactNode;
  id: string;
  pageBreakBefore?: boolean;
}) {
  return (
    <div id={id} className={`mt-6 ${pageBreakBefore ? "print-page-break" : "print-avoid-break"}`}>
      <h3 className="font-mono text-[9px] leading-3 font-bold text-slate-600 uppercase tracking-widest mb-2 print:text-black print:mb-1">
        {title}
      </h3>
      <div className="border border-slate-300 overflow-x-auto print:overflow-visible print:border-slate-400">
        {children}
      </div>
    </div>
  );
}

function AppendixTable({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return (
    <table data-document-table className="w-full text-left border-collapse font-mono text-[10px] leading-4 print:text-[9pt]">
      <thead>
        <tr className="bg-slate-100 border-b border-slate-300 print:bg-slate-100">
          {headers.map((h) => (
            <th key={h} className="py-1.5 px-3 uppercase tracking-[0.08em] text-slate-700 font-bold whitespace-nowrap text-[9px] print:text-[9pt] print:py-1 print:px-1.5">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      {children}
    </table>
  );
}

function EmptyAppendixRow({ colSpan, message = "No source records for this period." }: { colSpan: number; message?: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-4 px-3 text-center text-slate-500">
        {message}
      </td>
    </tr>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────

export function SoaDetailClient({
  soaData,
  documentTemplate = DEFAULT_DOCUMENT_TEMPLATE,
  cbmRows,
  deliveryRows,
  loaRows,
  manpowerRows,
  otherChargeRows,
}: SoaDetailClientProps) {
  const [showAppendix, setShowAppendix] = useState(false);
  const status = soaData.status ?? "issued";

  const effectiveCbmRows = cbmRows ?? [];
  const effectiveDeliveryRows = deliveryRows ?? [];
  const effectiveLoaRows = loaRows ?? [];
  const effectiveManpowerRows = manpowerRows ?? [];
  const effectiveOtherChargeRows = otherChargeRows ?? [];

  const chargeLines = [
    { label: "Warehousing Charge", amount: soaData.categories.find((c) => c.sectionId === "section-7")?.amount ?? 0 },
    { label: "Documentation", amount: soaData.categories.find((c) => c.code === "DOC-FEE")?.amount ?? 0 },
    { label: "Delivery Charge", amount: soaData.categories.find((c) => c.sectionId === "section-2")?.amount ?? 0 },
    { label: "Handling and Stripping", amount: soaData.categories.find((c) => c.sectionId === "section-5")?.amount ?? 0 },
    { label: "Cargo Transfer Fee", amount: 0 },
    { label: "RTV", amount: 0 },
    { label: "Admin Fee", amount: soaData.categories.find((c) => c.code === "TRUCK-ADMIN")?.amount ?? 0 },
    { label: "Insurance", amount: 0 },
    { label: "Man Power (Permits and Special Handling)", amount: soaData.categories.find((c) => c.sectionId === "section-3")?.amount ?? 0 },
  ];

  const grandTotal = chargeLines.reduce((s, r) => s + r.amount, 0);

  return (
      <div data-document-root className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 print:p-0 print:m-0 print:max-w-none">
      <DocumentPrintStyles orientation="portrait" />

      {/* ── Print stylesheet ─────────────────────────────────────────────── */}
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm 12mm 12mm 12mm; }
          *, *:before, *:after {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          html, body {
            background: #fff !important;
            color: #000 !important;
            color-scheme: light !important;
            font-family: "Helvetica Neue", Helvetica, Arial, sans-serif !important;
            font-size: 9pt !important;
            line-height: 1.3 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .no-print { display: none !important; }
          /* The application can be viewed in dark mode, but financial PDFs
             are always a stable, light document. */
          html[data-theme="dark"], html[data-theme="dark"] body,
          html[data-theme="dark"] [data-print-document] {
            background: #fff !important;
            color: #000 !important;
            color-scheme: light !important;
          }
          .soa-letterhead-logo {
            background: #fff !important;
            isolation: isolate;
          }
          .soa-letterhead-logo img {
            display: block !important;
            background: #fff !important;
            image-rendering: auto;
          }
          [data-testid="desktop-sidebar"], [data-testid="floor-tab-bar"] {
            display: none !important;
            visibility: hidden !important;
          }
          #main-content {
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .print-page-break {
            break-before: page !important;
            page-break-before: always !important;
          }
          .print-avoid-break {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          div { overflow: visible !important; }
          table {
            border-collapse: collapse !important;
            width: 100% !important;
            page-break-inside: auto !important;
          }
          thead {
            display: table-header-group !important;
          }
          tbody {
            display: table-row-group !important;
          }
          tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          th {
            background: #f1f5f9 !important;
            color: #000 !important;
            border: 1px solid #475569 !important;
            padding: 2.5px 4px !important;
            font-weight: 700 !important;
            font-size: 9pt !important;
          }
          td {
            border: 1px solid #cbd5e1 !important;
            padding: 2px 4px !important;
            color: #000 !important;
            font-size: 9pt !important;
          }
          .soa-main-header { background: #1e293b !important; }
          .soa-main-header th { background: #1e293b !important; color: #ffffff !important; font-size: 9pt !important; padding: 4px 6px !important; }
          .soa-grand-total td { background: #e2e8f0 !important; font-weight: 800 !important; font-size: 9pt !important; }
          .soa-total-row td { background: #f1f5f9 !important; font-weight: 700 !important; font-size: 9pt !important; }
          .soa-document-meta td:last-child {
            border-right: 1px solid #cbd5e1 !important;
          }
        }
      `}</style>

      {/* ── Screen action bar ────────────────────────────────────────────── */}
      <div className="no-print mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <PageBreadcrumb
            backHref="/billing-pricing"
            backLabel="Billing & Pricing"
            currentLabel={soaData.soaNumber}
            monoCurrent
            className="mb-1"
          />
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-base leading-5 font-bold text-slate-900">
              Statement of Account &mdash; {soaData.soaNumber}
            </h1>
            <div className="flex items-center gap-2 bg-surface-white px-2.5 py-1 rounded-full border border-slate-200">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Status:</span>
              <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold uppercase text-slate-700">
                {status}
              </span>
            </div>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {soaData.customerName} &bull; {soaData.billingPeriod}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-xs"
          >
            <Printer size={14} /> Print SOA
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 transition-colors"
          >
            <Download size={14} /> Export PDF
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════
          PRINTABLE DOCUMENT
      ═══════════════════════════════════════════════════════════════════ */}
      <div data-print-document className="bg-white border border-slate-300 p-10 print:p-0 print:border-none shadow-xs print-avoid-break">

        {/* Master Document Uniform Header */}
        <MasterDocumentHeader
          documentTitle="Statement of Account"
          documentNumber={soaData.soaNumber}
          documentDate={soaData.issueDate}
          companyName={documentTemplate.companyName}
          logoUrl={documentTemplate.logoUrl}
          subtitle={documentTemplate.subtitle}
          facilityAddress={documentTemplate.facilityAddress}
          contactInfo={documentTemplate.contactInfo}
          taxOrPezaReg={documentTemplate.taxOrPezaReg}
          isoAccreditation={documentTemplate.isoAccreditation}
          headerAlignment={documentTemplate.headerAlignment}
          titleAlignment={documentTemplate.titleAlignment}
          orientation="portrait"
          showPrintButton={false}
        />

        {/* Bill To / Document Details */}
        <div className="grid grid-cols-2 gap-10 mt-5 text-xs print-avoid-break">
          <div>
            <p className="font-bold uppercase tracking-widest text-slate-400 text-[9px] mb-1.5">Bill To</p>
            <p className="font-bold text-slate-900 text-sm">{soaData.customerName}</p>
            <p className="text-slate-500 mt-1 whitespace-pre-line leading-relaxed">
              {soaData.customerAddress || "Address not recorded"}
            </p>
            <p className="text-slate-500 mt-1">Attn: Accounts Payable / Supply Chain Dept.</p>
          </div>
          <div>
            <p className="font-bold uppercase tracking-widest text-slate-400 text-[9px] mb-1.5">Document Details</p>
            <table className="soa-document-meta w-full text-xs" style={{borderCollapse:"collapse"}}>
              <tbody>
                {[
                  ["Billing Period", `${soaData.billingPeriodStart} – ${soaData.billingPeriodEnd}`],
                  ["Customer", soaData.contractNumber],
                  ["Status", status],
                  ["Terms", "Net 30 Days"],
                  ["Currency", "USD"],
                  ["Forex Rate", `1 USD = ₱${soaData.exchangeRate.toFixed(2)} PHP`],
                ].map(([label, value]) => (
                  <tr key={label}>
                    <td className="py-0.5 pr-4 text-slate-500 font-medium w-32" style={{border:"none"}}>{label}</td>
                    <td className="py-0.5 font-mono font-semibold text-slate-900 text-right" style={{border:"none"}}>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>


        {/* Charges table */}
        <div className="mt-7 border border-slate-300 print-avoid-break">
          <table data-document-table className="w-full text-left border-collapse text-sm">
            <thead className="soa-main-header" style={{backgroundColor:"#1e293b"}}>
              <tr>
                <th className="w-12 py-2.5 px-4 text-center text-xs uppercase tracking-widest font-bold" style={{ border: "1px solid #334155", color: "#ffffff" }}>No.</th>
                <th className="py-2.5 px-4 text-xs uppercase tracking-widest font-bold" style={{ border: "1px solid #334155", color: "#ffffff" }}>Charge Type</th>
                <th className="py-2.5 px-4 text-right text-xs uppercase tracking-widest font-bold" style={{ border: "1px solid #334155", color: "#ffffff" }}>Amount (USD)</th>
              </tr>
            </thead>
            <tbody>
              {chargeLines.map((line, idx) => (
                <tr key={line.label} className={`border-b border-slate-200 ${idx % 2 === 1 ? "bg-slate-50" : "bg-white"}`}>
                  <td className="py-2.5 px-4 text-center font-mono text-xs text-slate-400 font-semibold" style={{border:"1px solid #e2e8f0"}}>{idx + 1}</td>
                  <td className="py-2.5 px-4 text-slate-900" style={{border:"1px solid #e2e8f0"}}>{line.label}</td>
                  <td className={`py-2.5 px-4 text-right font-mono text-sm ${line.amount === 0 ? "text-slate-400" : "font-bold text-slate-900"}`} style={{border:"1px solid #e2e8f0"}}>{usd(line.amount)}</td>
                </tr>
              ))}
              <tr className="soa-grand-total" style={{backgroundColor:"#e2e8f0", borderTop:"2px solid #1e293b"}}>
                <td colSpan={2} className="py-3 px-4 text-right font-extrabold text-slate-900 uppercase tracking-wider text-sm" style={{border:"1px solid #94a3b8"}}>Grand Total</td>
                <td className="py-3 px-4 text-right font-mono font-extrabold text-slate-900 text-base" style={{border:"1px solid #94a3b8"}}>{usd(grandTotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Signatories — remittance details are intentionally excluded from SOAs. */}
        <div className="mt-7 border border-slate-300 p-4 text-xs print-avoid-break">
          <p className="font-bold uppercase tracking-widest text-slate-400 text-[9px] mb-3">Acknowledgement and Signatories</p>
          <div className="grid grid-cols-2 gap-6">
            <div>
              <p className="text-slate-400 mb-6">Prepared By:</p>
              <div className="border-b border-slate-900 pb-0.5 font-bold text-slate-500 text-xs">Not assigned</div>
              <p className="text-slate-400 text-[9px] mt-0.5">Prepared by</p>
            </div>
            <div>
              <p className="text-slate-400 mb-6">Approved By:</p>
              <div className="border-b border-slate-900 pb-0.5 font-bold text-slate-500 text-xs">Not assigned</div>
              <p className="text-slate-400 text-[9px] mt-0.5">Approved by</p>
            </div>
          </div>
        </div>

        {/* Conforme */}
        <div className="mt-5 border border-slate-300 p-4 print-avoid-break text-xs">
          <p className="font-bold uppercase tracking-widest text-slate-400 text-[9px] mb-4">Received and Accepted By (Conforme)</p>
          <div className="grid grid-cols-3 gap-8 text-center">
            {["Authorized Signature", "Printed Name and Title", "Date Received"].map((label) => (
              <div key={label}>
                <div className="border-b border-slate-800 h-8 mb-1" />
                <p className="text-slate-400 text-[9px]">{label}</p>
              </div>
            ))}
          </div>
        </div>

      </div>{/* end printable doc */}

      {/* ── Appendix toggle (screen-only) ────────────────────────────────── */}
      <div className="no-print mt-6">
        <button
          onClick={() => setShowAppendix((v) => !v)}
          className="inline-flex items-center gap-2 rounded border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-xs"
        >
          <FileText size={14} />
          {showAppendix ? "Hide Detailed Appendix" : "View Detailed Appendix"}
          {showAppendix ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        <p className="mt-1 text-xs text-slate-400">
          Daily storage schedules, delivery routing logs, and hourly manpower breakdowns
        </p>
      </div>

      {/* ── Appendix body (hidden on screen until toggled; always prints) ── */}
      <div className={`${showAppendix ? "" : "hidden"} print:block print-page-break`}>

        <AppendixSection id="section-2" title="Appendix A — Delivery and Distribution Detail Schedule">
          <AppendixTable headers={["Date", "DR Number", "Consignee / Destination", "Delivery ($)", "Doc Fee ($)", "Remarks"]}>
            <tbody>
              {effectiveDeliveryRows.length === 0 ? <EmptyAppendixRow colSpan={6} /> : effectiveDeliveryRows.map((d, i) => (
                <tr key={i} className={i % 2 === 1 ? "bg-slate-50" : ""}>
                  <td className="py-1.5 px-3 whitespace-nowrap">{d.date}</td>
                  <td className="py-1.5 px-3 font-bold whitespace-nowrap">{d.dr}</td>
                  <td className="py-1.5 px-3">{d.consignee}</td>
                  <td className="py-1.5 px-3 text-right">{usd(d.delCharge)}</td>
                  <td className="py-1.5 px-3 text-right">{usd(d.docCharge)}</td>
                  <td className="py-1.5 px-3 text-slate-500">{d.remarks}</td>
                </tr>
              ))}
              <tr className="soa-total-row bg-slate-100 border-t-2 border-slate-700">
                <td colSpan={3} className="py-2 px-3 text-right font-bold uppercase tracking-wide text-xs">Total Delivery and Documentation</td>
                <td className="py-2 px-3 text-right font-bold">{usd(effectiveDeliveryRows.reduce((s, r) => s + r.delCharge, 0))}</td>
                <td className="py-2 px-3 text-right font-bold">{usd(effectiveDeliveryRows.reduce((s, r) => s + r.docCharge, 0))}</td>
                <td className="py-2 px-3" />
              </tr>
            </tbody>
          </AppendixTable>
        </AppendixSection>

        <AppendixSection id="section-3" title="Appendix B — LOA Permit Detail Schedule">
          <AppendixTable headers={["Permit No.", "Scope", "Valid From", "Valid To", "Monthly Rate ($)"]}>
            <tbody>
              {effectiveLoaRows.length === 0 ? <EmptyAppendixRow colSpan={5} /> : effectiveLoaRows.map((l, i) => (
                <tr key={i} className={i % 2 === 1 ? "bg-slate-50" : ""}>
                  <td className="py-1.5 px-3 font-bold">{l.permit}</td>
                  <td className="py-1.5 px-3">{l.scope}</td>
                  <td className="py-1.5 px-3">{l.validFrom}</td>
                  <td className="py-1.5 px-3">{l.validTo}</td>
                  <td className="py-1.5 px-3 text-right font-bold">{usd(l.rate)}</td>
                </tr>
              ))}
              <tr className="soa-total-row bg-slate-100 border-t-2 border-slate-700">
                <td colSpan={4} className="py-2 px-3 text-right font-bold uppercase tracking-wide text-xs">Total LOA Permits</td>
                <td className="py-2 px-3 text-right font-bold">{usd(effectiveLoaRows.reduce((s, r) => s + r.rate, 0))}</td>
              </tr>
            </tbody>
          </AppendixTable>
        </AppendixSection>

        <AppendixSection id="section-4" title="Appendix C — Surety Bond and Other Contractual Fees">
          <AppendixTable headers={["Charge Description", "Code", "Amount ($)", "Notes"]}>
            <tbody>
              {effectiveOtherChargeRows.length === 0 ? <EmptyAppendixRow colSpan={4} /> : effectiveOtherChargeRows.map((o, i) => (
                <tr key={i} className={i % 2 === 1 ? "bg-slate-50" : ""}>
                  <td className="py-1.5 px-3 font-semibold">{o.name}</td>
                  <td className="py-1.5 px-3">{o.code}</td>
                  <td className="py-1.5 px-3 text-right font-bold">{usd(o.amount)}</td>
                  <td className="py-1.5 px-3 text-slate-500">{o.notes}</td>
                </tr>
              ))}
            </tbody>
          </AppendixTable>
        </AppendixSection>

        <AppendixSection id="section-5" title="Appendix D — Manpower Activity Schedule">
          <AppendixTable headers={["Role / Activity", "Hours", "Rate ($/hr)", "Amount ($)", "Task Log"]}>
            <tbody>
              {effectiveManpowerRows.length === 0 ? <EmptyAppendixRow colSpan={5} /> : effectiveManpowerRows.map((m, i) => (
                <tr key={i} className={i % 2 === 1 ? "bg-slate-50" : ""}>
                  <td className="py-1.5 px-3 font-semibold">{m.role}</td>
                  <td className="py-1.5 px-3 text-right">{m.hours.toFixed(2)}</td>
                  <td className="py-1.5 px-3 text-right">{usd(m.rate)}</td>
                  <td className="py-1.5 px-3 text-right font-bold">{usd(m.amount)}</td>
                  <td className="py-1.5 px-3 text-slate-500">{m.notes}</td>
                </tr>
              ))}
              <tr className="soa-total-row bg-slate-100 border-t-2 border-slate-700">
                <td colSpan={3} className="py-2 px-3 text-right font-bold uppercase tracking-wide text-xs">Total Manpower</td>
                <td className="py-2 px-3 text-right font-bold">{usd(effectiveManpowerRows.reduce((s, r) => s + r.amount, 0))}</td>
                <td className="py-2 px-3" />
              </tr>
            </tbody>
          </AppendixTable>
        </AppendixSection>

        <AppendixSection id="section-7" title="Appendix E — Daily Warehousing CBM Storage Calculation (30-Day Replay)" pageBreakBefore={true}>
          <AppendixTable headers={["Date", "Beg CBM", "+ In FG", "+ In Raw", "Out FG", "Out Raw", "End CBM", "Rate ($/CBM/day)", "Charge ($)"]}>
            <tbody>
              {effectiveCbmRows.length === 0 ? <EmptyAppendixRow colSpan={9} message="No daily storage ledger rows for this period." /> : effectiveCbmRows.map((r, i) => (
                <tr key={i} className={i % 2 === 1 ? "bg-slate-50" : ""}>
                  <td className="py-1 px-2 font-semibold whitespace-nowrap">{r.date}</td>
                  <td className="py-1 px-2 text-right">{usd(r.beg)}</td>
                  <td className="py-1 px-2 text-right">{r.inFg > 0 ? `+${usd(r.inFg)}` : "—"}</td>
                  <td className="py-1 px-2 text-right">{r.inRaw > 0 ? `+${usd(r.inRaw)}` : "—"}</td>
                  <td className="py-1 px-2 text-right">{r.outFg > 0 ? `−${usd(r.outFg)}` : "—"}</td>
                  <td className="py-1 px-2 text-right">{r.outRaw > 0 ? `−${usd(r.outRaw)}` : "—"}</td>
                  <td className="py-1 px-2 text-right font-bold">{usd(r.end)}</td>
                  <td className="py-1 px-2 text-right">${r.rate.toFixed(4)}</td>
                  <td className="py-1 px-2 text-right font-bold">{usd(r.amount)}</td>
                </tr>
              ))}
              <tr className="soa-total-row bg-slate-100 border-t-2 border-slate-700">
                <td colSpan={8} className="py-2 px-2 text-right font-bold uppercase tracking-wide text-xs">Total Warehousing Storage (30 Days)</td>
                <td className="py-2 px-2 text-right font-bold">{usd(effectiveCbmRows.reduce((s, r) => s + r.amount, 0))}</td>
              </tr>
            </tbody>
          </AppendixTable>
        </AppendixSection>

      </div>
    </div>
  );
}
