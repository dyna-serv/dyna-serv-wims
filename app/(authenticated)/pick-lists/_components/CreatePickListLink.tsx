import Link from "next/link";
import { Plus } from "@/components/ui/icons";

export function CreatePickListLink() {
  return (
    <Link href="/pick-lists/new" className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded bg-on-surface px-5 font-label text-body-md font-bold text-surface-white shadow-elevation-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy sm:w-auto">
      <Plus size={19} aria-hidden="true" />
      Create Pick List
    </Link>
  );
}
