import { revalidatePath } from "next/cache";

/** Refresh every live consumer after canonical location/capacity configuration changes. */
export function revalidateLocationConsumers(): void {
  for (const path of ["/enrollment", "/master-data/locations", "/inventory", "/receiving", "/transfers", "/pick-lists", "/outgoing", "/dashboard", "/reports"]) {
    revalidatePath(path);
  }
  for (const path of [
    "/inventory/pallets/[palletId]",
    "/receiving/[wrrId]/receive",
    "/receiving/[wrrId]/receive/pallet/new",
    "/receiving/[wrrId]/receive/pallet/[draftId]/place",
    "/transfers/[transferId]",
    "/pick-lists/[pickListId]/pick",
    "/pick-lists/[pickListId]/dispatch",
  ]) {
    revalidatePath(path, "page");
  }
}
