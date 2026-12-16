"use client";

import { useMemo, useState } from "react";
import { BookOpen } from "@/components/ui/icons";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";
import { useShellAuthorizationContext } from "@/components/global/AuthenticatedShellBoundary";
import { PageGuideContent } from "@/components/help/PageGuideControl";
import { filterVisibleHelpGuides } from "@/lib/help/visibility";

export function HelpGuideLibrary() {
  const context = useShellAuthorizationContext();
  const [query, setQuery] = useState("");
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const guides = useMemo(
    () => context ? filterVisibleHelpGuides(context) : [],
    [context],
  );
  const matchingGuides = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return guides;
    return guides.filter((guide) =>
      [
        guide.title,
        guide.purpose,
        ...guide.steps,
        ...guide.cautions,
        guide.nextAction ?? "",
        ...guide.context.flatMap((entry) => [entry.term, entry.definition]),
      ]
        .some((value) => value.toLocaleLowerCase().includes(normalizedQuery)),
    );
  }, [guides, query]);
  const selectedGuide = matchingGuides.find((guide) => guide.id === selectedGuideId)
    ?? matchingGuides[0];

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(14rem,0.8fr)_minmax(0,1.2fr)]">
      <div className="min-w-0 space-y-3">
        <label htmlFor="profile-help-guide-search" className="block font-label text-body-md font-semibold text-text-primary">
          Find a guide
        </label>
        <AutosuggestSearchInput
          id="profile-help-guide-search"
          aria-label="Search pages, processes, or terms"
          value={query}
          onSearch={setQuery}
          suggestions={matchingGuides.map((guide) => ({
            id: guide.id,
            label: guide.title,
            description: guide.purpose,
          }))}
          onSuggestionSelect={(suggestion) => setSelectedGuideId(suggestion.id)}
          placeholder="Search pages, processes, or terms"
          inputClassName="min-h-14 w-full rounded-xl border border-border bg-surface pl-10 pr-10 font-body text-body-md text-text-primary placeholder:text-text-secondary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
        />

        <p className="font-body text-body-sm text-text-secondary" aria-live="polite">
          {matchingGuides.length} {matchingGuides.length === 1 ? "guide" : "guides"} available for your access.
        </p>
        {matchingGuides.length > 0 ? (
          <ul className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
            {matchingGuides.map((guide) => {
              const selected = guide.id === selectedGuide?.id;
              return (
                <li key={guide.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedGuideId(guide.id)}
                    className={`flex min-h-14 w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary/40 bg-primary/5" : "border-border bg-surface hover:bg-background"}`}
                  >
                    <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block font-label text-body-md font-bold text-text-primary">{guide.title}</span>
                      <span className="mt-0.5 block font-body text-body-sm text-text-secondary">{guide.purpose}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl border border-border bg-background p-4 font-body text-body-md text-text-secondary">
            No available guides match that search. Try another page or term.
          </p>
        )}
      </div>

      {selectedGuide ? (
        <article aria-label={selectedGuide.title} className="min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5">
          <h3 className="mb-4 font-heading text-subgroup-title font-bold text-text-primary">{selectedGuide.title}</h3>
          <PageGuideContent guide={selectedGuide} />
        </article>
      ) : (
        <div className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-border bg-background p-5 text-center font-body text-body-md text-text-secondary">
          Choose a guide to see its steps and definitions.
        </div>
      )}
    </div>
  );
}
