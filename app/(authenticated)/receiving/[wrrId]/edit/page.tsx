import { notFound, redirect } from "next/navigation";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { getActiveWrrOrganizations } from "@/lib/db/queries/items";
import { updateWrrHeader, updateWrrLines } from "@/lib/actions/receiving";
import { WrrHeaderFields } from "./_components/WrrHeaderFields";

export default async function EditWrrPage({ params }: { params: Promise<{ wrrId: string }> }) {
  const { wrrId } = await params;
  const resolver = await createPageResolver();
  if ((await requirePermission(resolver, "receiving.confirm")).kind !== "authorized") notFound();
  const [wrr, vendors] = await Promise.all([getWrrDocument(db, wrrId), getActiveWrrOrganizations(db)]);
  if (!wrr || wrr.status !== "staged_pending_arrival") notFound();
  const editableItems = wrr.items;

  async function save(formData: FormData) {
    "use server";
    const actionResolver = await createPageResolver();
    const result = await updateWrrHeader(actionResolver, wrrId, {
      vendorPartyId: String(formData.get("vendorPartyId") ?? ""),
      flowType: String(formData.get("flowType") ?? "") as "vmi" | "trading" | "supplies",
      commercialInvoiceNo: String(formData.get("commercialInvoiceNo") ?? "") || null,
      ipNumber: String(formData.get("ipNumber") ?? "") || null,
      mawbMblNumber: String(formData.get("mawbMblNumber") ?? "") || null,
    });
    if (result.ok) {
      const lines = editableItems.map((line) => ({
        id: line.id,
        lotNumber: String(formData.get(`line_${line.id}_lotNumber`) ?? "") || null,
        expectedCartonCount: Number(formData.get(`line_${line.id}_expectedCartonCount`) ?? 0) || null,
        expectedQty: Number(formData.get(`line_${line.id}_expectedQty`) ?? 0),
        unitCbm: Number(formData.get(`line_${line.id}_unitCbm`) ?? 0),
        uom: String(formData.get(`line_${line.id}_uom`) ?? ""),
        itemCode: String(formData.get(`line_${line.id}_itemCode`) ?? "") || null,
        customerItemCode: String(formData.get(`line_${line.id}_customerItemCode`) ?? "") || null,
        manufactureDate: String(formData.get(`line_${line.id}_manufactureDate`) ?? "") || null,
        expiryDate: String(formData.get(`line_${line.id}_expiryDate`) ?? "") || null,
        remarks: String(formData.get(`line_${line.id}_remarks`) ?? "") || null,
      }));
      const lineResult = await updateWrrLines(actionResolver, wrrId, lines);
      if (!lineResult.ok) redirect(`/receiving/${wrrId}/edit`);
    }
    redirect(result.ok ? `/receiving/${wrrId}` : `/receiving/${wrrId}/edit`);
  }

  return <div className="mx-auto w-full max-w-container px-4 sm:px-6">
    <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent />
    <div className="mx-auto w-full max-w-5xl">
      <h1 className="font-heading text-headline-md font-extrabold text-on-surface">Edit WRR</h1>
      <p className="mt-1 font-body text-body-md text-text-grey">You can edit a staged WRR before receiving starts. Expected lines are locked after scan labels are used.</p>
    <form action={save} className="mt-6 w-full space-y-4 rounded-xl bg-surface-white p-6 shadow-elevation-1">
      <WrrHeaderFields vendors={vendors} initialVendorPartyId={wrr.vendorPartyId} initialFlowType={wrr.flowType as "vmi" | "trading" | "supplies"} />
      <label className="block font-label text-label text-text-grey">Commercial Invoice No.<input name="commercialInvoiceNo" defaultValue={wrr.commercialInvoiceNo ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label>
      <label className="block font-label text-label text-text-grey">IP Number<input name="ipNumber" defaultValue={wrr.ipNumber ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label>
      <label className="block font-label text-label text-text-grey">MAWB / MBL Number<input name="mawbMblNumber" defaultValue={wrr.mawbMblNumber ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label>
      <div className="border-t border-outline-variant/30 pt-5"><h2 className="font-heading text-title-md font-bold text-on-surface">Expected Lines</h2><p className="mt-1 font-body text-body-sm text-text-grey">These values remain editable only while the WRR is staged. CIPL lots are expected references; they do not assign contents to a physical pallet.</p><div className="mt-4 space-y-4">{wrr.items.map((line, index) => <fieldset key={line.id} className="grid gap-3 rounded-lg border border-outline-variant/30 p-4 sm:grid-cols-2"><legend className="px-1 font-mono text-mono-md text-on-surface">Line {index + 1}</legend><p className="rounded border border-dashed border-outline-variant/50 bg-surface-light-grey px-3 py-2 font-body text-body-sm text-text-grey sm:col-span-2">{line.itemName ?? "Item not enrolled"} · {line.spq} units per carton</p><label className="block font-label text-label text-text-grey">Expected Lot (CIPL)<input name={`line_${line.id}_lotNumber`} defaultValue={line.lotNumber ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" placeholder="Not supplied" /></label><label className="block font-label text-label text-text-grey">Expected Cartons / Packages (CIPL)<input name={`line_${line.id}_expectedCartonCount`} type="number" min="1" defaultValue={line.expectedCartonCount ?? line.cartonCount ?? ""} required className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey">Expected Qty (Total Units)<input name={`line_${line.id}_expectedQty`} type="number" min="1" defaultValue={line.expectedQty} required className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /><span className="mt-1 block font-body text-body-xs text-text-grey">No carton labels are generated from a pre-alert.</span></label><label className="block font-label text-label text-text-grey">UOM<input name={`line_${line.id}_uom`} defaultValue={line.uom} required className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey">Unit CBM<input name={`line_${line.id}_unitCbm`} type="number" min="0.0001" step="0.0001" defaultValue={line.unitCbm} required className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey">{wrr.flowType === "trading" ? "DSGC Item Number" : "Item Code"}<input name={`line_${line.id}_itemCode`} defaultValue={line.supplierItemCode ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey">Customer Item Code<input name={`line_${line.id}_customerItemCode`} defaultValue={line.customerItemCode ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey">Manufacturing Date<input name={`line_${line.id}_manufactureDate`} type="date" defaultValue={line.manufactureDate ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey">Expiry Date<input name={`line_${line.id}_expiryDate`} type="date" defaultValue={line.expiryDate ?? ""} className="mt-1 h-11 w-full rounded border border-outline-variant/30 px-3 font-body text-body-md" /></label><label className="block font-label text-label text-text-grey sm:col-span-2">Remarks<textarea name={`line_${line.id}_remarks`} defaultValue={line.remarks ?? ""} rows={2} className="mt-1 w-full rounded border border-outline-variant/30 px-3 py-2 font-body text-body-md" /></label></fieldset>)}</div></div>
      <button type="submit" className="inline-flex h-11 items-center rounded bg-primary px-5 font-label text-label text-surface-white">Save WRR</button>
    </form>
    </div>
  </div>;
}
