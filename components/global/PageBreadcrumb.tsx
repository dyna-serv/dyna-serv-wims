import Link from "next/link";
import { ChevronRight } from "@/components/ui/icons";

export function PageBreadcrumb({
  backHref,
  backLabel,
  currentLabel,
  monoCurrent = false,
  className = "",
}: {
  backHref: string;
  backLabel: string;
  currentLabel?: string;
  monoCurrent?: boolean;
  className?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className={`mb-5 ${className}`}>
      <ol className="inline-flex min-h-11 max-w-full min-w-0 items-center rounded-full border border-outline-variant/50 bg-surface-white p-1 shadow-elevation-1">
        {/*
          The back link is the only interactive element in the trail, so it
          carries the office touch-target minimum itself (44px —
          ui-ux-design-plan.md:264, :316). It was `h-9` (36px): the pill
          around it measured 44px, but the tappable area did not.
          `data-min-height-px` states the requirement for the test, which
          runs in jsdom and so cannot read a computed height.
        */}
        <li><Link href={backHref} data-min-height-px="44" className="inline-flex min-h-11 items-center rounded-full px-4 font-label text-body-md font-bold text-brand-navy transition-colors hover:bg-brand-blue/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">{backLabel}</Link></li>
        {currentLabel && <><li aria-hidden="true" className="shrink-0 px-1 text-text-grey"><ChevronRight size={18} strokeWidth={2} /></li><li aria-current="page" className={`min-w-0 max-w-[min(60vw,32rem)] truncate pr-4 font-label text-body-md font-bold text-on-surface ${monoCurrent ? "font-mono text-mono-md" : ""}`}>{currentLabel}</li></>}
      </ol>
    </nav>
  );
}
