"use server";

import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { hardDeleteMasterRecord } from "@/lib/actions/master-data-hard-delete";

export type HardDeleteFormState = { ok?: boolean; error?: string; blockers?: string[] };

export async function hardDeleteMasterRecordAction(
  target: "organization" | "material" | "location",
  _previous: HardDeleteFormState,
  formData: FormData,
): Promise<HardDeleteFormState> {
  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return { error: "This record is no longer available. Refresh the list and try again." };
  }
  if (reason.length < 8 || reason.length > 500) {
    return { error: "Enter a reason between 8 and 500 characters." };
  }
  try {
    const result = await hardDeleteMasterRecord(await createPageResolver(), target, id, reason);
    if (!result.ok) return { error: result.error, blockers: result.blockers };
    revalidatePath("/enrollment");
    revalidatePath("/master-data/parties");
    revalidatePath("/master-data/items");
    revalidatePath("/master-data/locations");
    return { ok: true };
  } catch (error) {
    console.error("Master data hard delete failed", error);
    return { error: "The record could not be deleted. Refresh the list and try again. If the problem continues, contact support." };
  }
}
