"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BookOpen, X } from "@/components/ui/icons";
import { Tooltip } from "@/components/ui/Tooltip";
import type { PageGuide } from "@/lib/help/catalog";

export function PageGuideContent({ guide }: { guide: PageGuide }) {
  const sectionId = useId();
  return (
    <div className="space-y-4 font-body text-body-sm text-text-primary">
      <section aria-labelledby={`${sectionId}-purpose`}>
        <h3 id={`${sectionId}-purpose`} className="font-label font-bold text-text-primary">What this page is for</h3>
        <p className="mt-1 text-text-secondary">{guide.purpose}</p>
      </section>

      {guide.steps.length > 0 && (
        <section aria-labelledby={`${sectionId}-steps`}>
          <h3 id={`${sectionId}-steps`} className="font-label font-bold text-text-primary">Steps</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-text-secondary">
            {guide.steps.map((step, index) => <li key={`${guide.id}-step-${index}`}>{step}</li>)}
          </ol>
        </section>
      )}

      {guide.cautions.length > 0 && (
        <section aria-labelledby={`${sectionId}-cautions`}>
          <h3 id={`${sectionId}-cautions`} className="font-label font-bold text-text-primary">Keep in mind</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-text-secondary">
            {guide.cautions.map((caution, index) => <li key={`${guide.id}-caution-${index}`}>{caution}</li>)}
          </ul>
        </section>
      )}

      {guide.context.length > 0 && (
        <section aria-labelledby={`${sectionId}-terms`}>
          <h3 id={`${sectionId}-terms`} className="font-label font-bold text-text-primary">Terms used on this page</h3>
          <dl className="mt-1 space-y-2">
            {guide.context.map((definition) => (
              <div key={definition.concept}>
                <dt className="font-semibold">{definition.term}</dt>
                <dd className="text-text-secondary">{definition.definition}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {guide.nextAction && (
        <p className="border-t border-border pt-3 text-text-secondary">
          <span className="font-semibold text-text-primary">Next: </span>{guide.nextAction}
        </p>
      )}
    </div>
  );
}

export function PageGuideControl({
  guide,
  floor = false,
}: {
  guide: PageGuide;
  floor?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (isOpen) headingRef.current?.focus();
  }, [isOpen]);

  function closeGuide() {
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  const pageGuideButton = (
    <button
      ref={triggerRef}
      type="button"
      aria-label="Page guide"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-controls={panelId}
      onClick={() => setIsOpen((open) => !open)}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border border-border/80 bg-surface text-text-secondary shadow-xs transition-[color,background-color,border-color,box-shadow,transform] duration-200 hover:border-primary/40 hover:bg-primary/8 hover:text-primary hover:shadow-elevation-1 active:scale-[0.98] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-offset-0 focus-visible:ring-primary ${floor ? "h-10 w-10 rounded-lg" : "h-11 w-11"}`}
    >
      <BookOpen size={18} aria-hidden="true" />
      <span className="sr-only">Page guide</span>
    </button>
  );

  return (
    <div className="relative shrink-0">
      {floor ? pageGuideButton : <Tooltip content="Page guide">{pageGuideButton}</Tooltip>}

      {isOpen && (
        <div
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={`${panelId}-title`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              closeGuide();
            }
          }}
          className="absolute right-0 top-full z-50 mt-2 flex max-h-[min(75dvh,36rem)] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-3"
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <p className="font-label text-label font-semibold text-text-secondary">Page Guide</p>
              <h2 id={`${panelId}-title`} ref={headingRef} tabIndex={-1} className="mt-0.5 font-heading text-subgroup-title font-bold text-text-primary focus:outline-hidden">
                {guide.title}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close page guide"
              onClick={closeGuide}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-secondary hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-y-auto p-4">
            <PageGuideContent guide={guide} />
          </div>
        </div>
      )}
    </div>
  );
}
