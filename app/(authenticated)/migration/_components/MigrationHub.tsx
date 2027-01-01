import Link from "next/link";
import { Boxes, Building2, ClipboardList, PackageCheck, Truck } from "lucide-react";

export type MigrationHistoryRow = {
  id: string;
  type: string;
  organization: string;
  worksheets: string[];
  fileName: string;
  rows: number;
  imported: number;
  skipped: number;
  status: string;
  createdAt: string;
  importedBy: string;
  rollbackReview: string;
};

const importTypes = [
  { id: "organizations", title: "Organizations", description: "Add organization records from a worksheet.", Icon: Building2 },
  { id: "items", title: "Items", description: "Import item identity, category, and packaging details.", Icon: Boxes },
  { id: "incoming", title: "Incoming (IN)", description: "Bring in historical receiving records with original dates.", Icon: PackageCheck },
  { id: "outgoing", title: "Outgoing (OUT)", description: "Bring in historical dispatch records for ledger history.", Icon: Truck },
  { id: "opening_inventory", title: "Opening Inventory", description: "Seed verified current stock at a stated cut-off date.", Icon: ClipboardList },
] as const;

export function MigrationHub({ history, query, page, totalPages }: { history: MigrationHistoryRow[]; query: string; page: number; totalPages: number }) {
  const pageHref = (nextPage: number) => `/migration?q=${encodeURIComponent(query)}&page=${nextPage}`;
  return <div className="mx-auto max-w-container space-y-6 px-4 py-5 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="font-heading text-headline-md font-bold text-on-surface">Data Migration</h1><p className="mt-1 max-w-3xl font-body text-body-md text-text-grey">Choose one type of warehouse data to import. WIMS checks the file before any records are committed.</p></div>
    </header>
    <section aria-labelledby="migration-types-heading" className="space-y-3">
      <h2 id="migration-types-heading" className="font-heading text-title-md font-semibold text-on-surface">Choose an import type</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {importTypes.map(({ id, title, description, Icon }) => <article key={id} className="flex min-h-40 flex-col rounded-xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1">
          <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-navy text-white"><Icon size={20} aria-hidden="true" /></span><div><h3 className="font-heading text-title-sm font-semibold text-on-surface">{title}</h3><p className="mt-1 font-body text-body-sm text-text-grey">{description}</p></div></div>
          <Link href={`/migration/new?type=${id}`} className="mt-auto inline-flex min-h-11 items-center justify-center self-start rounded-lg bg-brand-blue px-4 text-center font-label text-label font-semibold text-white hover:bg-brand-blue/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue">Import {title}</Link>
        </article>)}
      </div>
    </section>
    <section aria-labelledby="migration-history-heading" className="overflow-hidden rounded-xl border border-outline-variant bg-surface-white shadow-elevation-1">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-outline-variant p-4 sm:p-5">
        <div><h2 id="migration-history-heading" className="font-heading text-title-md font-semibold text-on-surface">Migration History</h2><p className="mt-1 font-body text-body-sm text-text-grey">Staged and completed import batches.</p></div>
        <form action="/migration" className="flex w-full gap-2 sm:w-auto"><label className="sr-only" htmlFor="migration-search">Search batches</label><input id="migration-search" name="q" defaultValue={query} placeholder="Search filename or organization" className="min-h-11 min-w-0 flex-1 rounded-lg border border-outline px-3 font-body text-body-sm sm:w-72"/><button className="min-h-11 rounded-lg border border-outline px-4 font-label text-label font-semibold">Search</button></form>
      </div>
      {history.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1260px] text-left"><thead className="bg-surface-grey/50"><tr>{["Batch", "Import type", "Organization", "Worksheet(s)", "File", "Rows", "Imported", "Skipped", "Status", "Created", "Imported by", "Rollback review"].map((x) => <th key={x} className="px-4 py-3 font-label text-label font-semibold">{x}</th>)}</tr></thead><tbody className="divide-y divide-outline-variant">{history.map((row) => <tr key={row.id}><td className="px-4 py-3 font-mono text-body-sm">{row.id.slice(0, 8)}</td><td className="px-4 py-3 font-body text-body-sm">{row.type}</td><td className="px-4 py-3 font-body text-body-sm">{row.organization || (row.type === "Organizations" ? "Organization rows" : "Multiple organizations")}</td><td className="px-4 py-3 font-body text-body-sm">{row.worksheets.join(", ") || "—"}</td><td className="max-w-56 truncate px-4 py-3 font-body text-body-sm" title={row.fileName}>{row.fileName}</td><td className="px-4 py-3 font-body text-body-sm tabular-nums">{row.rows}</td><td className="px-4 py-3 font-body text-body-sm tabular-nums">{row.imported}</td><td className="px-4 py-3 font-body text-body-sm tabular-nums">{row.skipped}</td><td className="px-4 py-3 font-body text-body-sm">{row.status}</td><td className="whitespace-nowrap px-4 py-3 font-body text-body-sm">{row.createdAt}</td><td className="px-4 py-3 font-body text-body-sm">{row.importedBy}</td><td className="min-w-64 px-4 py-3 font-body text-body-sm">{row.rollbackReview}</td></tr>)}</tbody></table></div> : <p className="p-5 font-body text-body-sm text-text-grey">{query ? `No migration batches match “${query}”.` : "No migration batches have been created yet."}</p>}
      <div className="flex items-center justify-between border-t border-outline-variant px-4 py-3 font-body text-body-sm"><span>Page {page} of {Math.max(1, totalPages)}</span><div className="flex gap-2"><Link aria-disabled={page <= 1} className={`inline-flex min-h-10 items-center rounded-lg border border-outline px-3 font-semibold ${page <= 1 ? "pointer-events-none opacity-50" : ""}`} href={pageHref(Math.max(1, page - 1))}>Previous</Link><Link aria-disabled={page >= totalPages} className={`inline-flex min-h-10 items-center rounded-lg border border-outline px-3 font-semibold ${page >= totalPages ? "pointer-events-none opacity-50" : ""}`} href={pageHref(Math.min(Math.max(totalPages, 1), page + 1))}>Next</Link></div></div>
    </section>
  </div>;
}
