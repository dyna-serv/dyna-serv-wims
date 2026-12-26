import Link from "next/link";
import { Plus } from "@/components/ui/icons";

export function CreatePickListLink({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/pick-lists/new" className={`inline-flex ${compact ? "h-9 w-auto rounded-md px-3 text-label-sm" : "min-h-12 w-full rounded px-5 text-body-md sm:w-auto"} items-center justify-center gap-1.5 bg-on-surface font-label font-bold text-surface-white shadow-elevation-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy`}>
      <Plus size={compact ? 15 : 19} aria-hidden="true" />
      Create Pick List
    </Link>
  );
}
