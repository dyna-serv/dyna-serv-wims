import Link from "next/link";
import { notFound,redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { and,eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema/items";
import { receivingPalletDraftContents,receivingPalletDrafts } from "@/lib/db/schema/mixed_pallet_receiving";
import { splitReceivingPalletDraft } from "@/lib/actions/receiving-pallet-drafts";
import { SplitDraftForm } from "./SplitDraftForm";
import { getWrrDocument } from "@/lib/db/queries/receiving";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";

export default async function SplitReceivingPalletPage({params}:{params:Promise<{wrrId:string;draftId:string}>}){
  const {wrrId,draftId}=await params;
  const resolver=await createPageResolver();
  if((await requirePermission(resolver,"pallets.split")).kind!=="authorized" || (await requirePermission(resolver,"receiving.confirm")).kind!=="authorized") notFound();
  const wrr=await getWrrDocument(db,wrrId);
  if(!wrr) notFound();
  const draft=(await db.select({id:receivingPalletDrafts.id,palletId:receivingPalletDrafts.palletId,status:receivingPalletDrafts.status})
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id,draftId),eq(receivingPalletDrafts.wrrId,wrrId))).limit(1))[0];
  if(!draft||draft.status!=="staged") notFound();
  const rows=await db.select({wrrItemId:receivingPalletDraftContents.wrrItemId,lotNumber:receivingPalletDraftContents.lotNumber,cartonCount:receivingPalletDraftContents.cartonCount,spq:receivingPalletDraftContents.spqSnapshot,item:items.name,itemCode:items.code})
    .from(receivingPalletDraftContents).innerJoin(items,eq(items.id,receivingPalletDraftContents.itemId)).where(eq(receivingPalletDraftContents.draftId,draftId));
  const wrrRows = rows.filter((row): row is typeof row & { wrrItemId: string } => row.wrrItemId !== null);
  if(!rows.length||wrrRows.length !== rows.length||rows.reduce((sum,row)=>sum+row.cartonCount,0)<2) notFound();
  const requestId=randomUUID();
  async function save(formData:FormData){
    "use server";
    const actionResolver=await createPageResolver();
    let firstCartons;
    try{firstCartons=JSON.parse(String(formData.get("firstCartons")??"[]"));}catch{redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/split`);}
    const result=await splitReceivingPalletDraft(actionResolver,{draftId,requestId:String(formData.get("requestId")??""),firstCartons});
    if(result.ok) redirect(`/receiving/${wrrId}/receive/pallet/${result.firstDraftId}/place?split=1`);
    redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/split?error=${encodeURIComponent(result.code)}`);
  }
  return <main className="mx-auto min-h-screen max-w-xl bg-slate-50 px-4 pt-5 pb-28 text-slate-950">
    <PageBreadcrumb backHref="/receiving" backLabel="Receiving Queue" currentLabel={wrr.wrrNumber} monoCurrent className="mb-4" />
    <ReceivingStepper current="location" completed={["grouping"]} />
    <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/place`} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5">Back to location</Link>
    <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-slate-600">Location assignment · split pallets</p>
    <h1 className="mt-1 text-2xl font-bold">Split {draft.palletId}</h1>
    <p className="mt-2 text-sm text-slate-700">Use this when contents need different destinations or more than one physical Pallet ID. Each child label will receive its own Location assignment in Step 2, then its QR verification and confirmation.</p>
    <div className="mt-5"><SplitDraftForm rows={wrrRows} requestId={requestId} save={save}/></div>
  </main>;
}
