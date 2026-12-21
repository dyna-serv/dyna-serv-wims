import Link from "next/link";
import { CheckCircle2, ClipboardList, PackageCheck } from "@/components/ui/icons";
import { BulkLotQrPrintButton } from "@/components/barcode/BulkLotQrPrintButton";
import { getMigratedLotQrLabels, getMigrationSummary } from "@/lib/actions/data-migration";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { MigrationPalletizationPanel } from "@/components/migration/MigrationPalletizationPanel";
import { commitMigrationPalletization, getMigrationPalletizationPlan } from "@/lib/actions/data-migration";

type MigrationSuccessPageProps = {
  searchParams: Promise<{ batch?: string; error?: string }>;
};

export default async function MigrationSuccessPage({ searchParams }: MigrationSuccessPageProps) {
  const params = await searchParams;
  const batchResult = params.batch ? await getMigrationSummary(params.batch) : null;
  if (!batchResult?.ok || batchResult.batch.status !== "committed") {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-3xl items-center justify-center px-4 py-12 lg:px-8">
        <section className="w-full rounded-3xl border border-warning/30 bg-surface-white p-8 text-center shadow-elevation-2 sm:p-12" role="status">
          <h1 className="font-heading text-headline-md font-bold text-on-surface">Migration status unavailable</h1>
          <p className="mx-auto mt-3 max-w-xl font-body text-body-md text-text-grey">We couldn&apos;t confirm that this opening balance batch was committed. Check its status in Migration Staging before continuing.</p>
          <Link href="/migration" className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-blue px-6 font-label text-label font-bold text-white hover:bg-brand-navy"><ClipboardList size={18} /> Open Migration Staging</Link>
        </section>
      </div>
    );
  }
  if (batchResult.batch.profileKey !== "ubot-vmi-v1") {
    redirect(`/migration/pallet-builder?batch=${encodeURIComponent(batchResult.batch.id)}`);
  }
  const rowSummary = "Opening balances are imported as item, lot, and location quantities. Confirm physical pallet contents before this stock is available for pallet-based picking.";
  const labelsResult = params.batch ? await getMigratedLotQrLabels(params.batch) : null;
  const labels = labelsResult?.ok ? labelsResult.labels : [];
  const palletizationResult = params.batch ? await getMigrationPalletizationPlan(params.batch) : null;
  const palletization = palletizationResult?.ok ? palletizationResult : null;

  async function confirmPalletization(formData: FormData) {
    "use server";
    const batchId = String(formData.get("batchId") ?? "");
    const result = await commitMigrationPalletization(batchId, String(formData.get("clientRequestId") ?? ""), formData.get("physicalContentsConfirmed") === "yes");
    if (!result.ok) redirect(`/migration/success?batch=${encodeURIComponent(batchId)}&error=${encodeURIComponent(result.error)}`);
    redirect(`/migration/success?batch=${encodeURIComponent(batchId)}&palletized=1`);
  }

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-3xl items-center justify-center px-4 py-12 lg:px-8">
      <section className="w-full rounded-3xl border border-success/25 bg-surface-white p-8 text-center shadow-elevation-2 sm:p-12" aria-labelledby="migration-success-title">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckCircle2 size={36} aria-hidden="true" />
        </span>
        <p className="mt-6 font-label text-label font-bold uppercase tracking-wide text-success">Migration complete</p>
        <h1 id="migration-success-title" className="mt-2 font-heading text-headline-md font-bold text-on-surface">Opening seed confirmed</h1>
        <p className="mx-auto mt-3 max-w-xl font-body text-body-md text-text-grey">{rowSummary}</p>
        {params.error && <p role="alert" className="mx-auto mt-4 max-w-2xl rounded-xl border border-error/40 bg-error/5 p-4 text-body-sm text-error">{params.error}</p>}
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/inventory" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-blue px-6 font-label text-label font-bold text-white hover:bg-brand-navy"><PackageCheck size={18} /> View inventory</Link>
          <Link href="/migration" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-brand-blue px-6 font-label text-label font-bold text-brand-blue hover:bg-brand-blue/10"><ClipboardList size={18} /> Back to migration</Link>
        </div>
        {labels.length > 0 && (
          <div className="mt-6">
            <BulkLotQrPrintButton labels={labels} />
            <p className="mt-2 font-body text-body-xs text-text-grey">Print one unique QR label for every migrated lot in a single print job.</p>
          </div>
        )}
        {palletization ? <MigrationPalletizationPanel batchId={params.batch!} rows={palletization.rows} palletIds={palletization.palletIds}
          complete={palletization.complete} blockedReason={palletization.blockedReason} clientRequestId={randomUUID()} commit={confirmPalletization} />
          : <p role="status" className="mt-6 rounded-xl border border-outline-variant p-4 text-body-sm text-text-grey">{palletizationResult && !palletizationResult.ok ? palletizationResult.error : "Turnover palletization is unavailable right now."}</p>}
        <PageBreadcrumb
          backHref="/"
          backLabel="Dashboard"
          currentLabel="Migration Complete"
          className="mt-6 mb-0"
        />
      </section>
    </div>
  );
}
