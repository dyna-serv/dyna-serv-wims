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

export default async function SplitReceivingPalletPage({params}:{params:Promise<{wrrId:string;draftId:string}>}){
  const {wrrId,draftId}=await params;
  const resolver=await createPageResolver();
  if((await requirePermission(resolver,"pallets.split")).kind!=="authorized" || (await requirePermission(resolver,"receiving.confirm")).kind!=="authorized") notFound();
  const draft=(await db.select({id:receivingPalletDrafts.id,palletId:receivingPalletDrafts.palletId,status:receivingPalletDrafts.status})
    .from(receivingPalletDrafts).where(and(eq(receivingPalletDrafts.id,draftId),eq(receivingPalletDrafts.wrrId,wrrId))).limit(1))[0];
  if(!draft||draft.status!=="staged") notFound();
  const rows=await db.select({wrrItemId:receivingPalletDraftContents.wrrItemId,lotNumber:receivingPalletDraftContents.lotNumber,cartonCount:receivingPalletDraftContents.cartonCount,spq:receivingPalletDraftContents.spqSnapshot,item:items.name})
    .from(receivingPalletDraftContents).innerJoin(items,eq(items.id,receivingPalletDraftContents.itemId)).where(eq(receivingPalletDraftContents.draftId,draftId));
  if(!rows.length||rows.some((row)=>row.wrrItemId===null)||rows.reduce((sum,row)=>sum+row.cartonCount,0)<2) notFound();
  const splitRows=rows.map((row)=>({ ...row, wrrItemId: row.wrrItemId! }));
  const requestId=randomUUID();
  async function save(formData:FormData){
    "use server";
    const actionResolver=await createPageResolver();
    let firstCartons;
    try{firstCartons=JSON.parse(String(formData.get("firstCartons")??"[]"));}catch{redirect(`/receiving/${wrrId}/receive/pallet/${draftId}/split`);}
    const result=await splitReceivingPalletDraft(actionResolver,{draftId,requestId:String(formData.get("requestId")??""),firstCartons});
    if(result.ok) redirect(`/receiving/${wrrId}/receive?result=pallet_split&first=${encodeURIComponent(result.palletIds[0])}&second=${encodeURIComponent(result.palletIds[1])}`);
    redirect(`/receiving/${wrrId}/receive?result=split_error&reason=${encodeURIComponent(result.code)}`);
  }
  return <main data-surface="floor" className="mx-auto min-h-screen max-w-xl bg-background px-4 pt-5 pb-28 text-on-surface">
    <Link href={`/receiving/${wrrId}/receive/pallet/${draftId}/label`} className="inline-flex min-h-14 items-center text-body-md font-semibold text-primary">← Pallet label</Link>
    <p className="mt-3 text-body-md font-semibold uppercase tracking-wide text-on-surface">Pallet split · new labels</p>
    <h1 className="mt-1 text-2xl font-bold">Split {draft.palletId}</h1>
    <p className="mt-2 text-body-md text-on-surface">Use this when its contents need different destinations or more than one physical Pallet ID. The current label will be cancelled, and the carton counts must balance across both child pallets.</p>
    <div className="mt-5"><SplitDraftForm rows={splitRows} requestId={requestId} save={save}/></div>
  </main>;
}
