import { redirect } from "next/navigation";

/** Older carton URLs now return to the pallet and lot inventory view. */
export default function RetiredCartonDetailPage() {
  redirect("/inventory?tab=pallet-monitoring");
}
