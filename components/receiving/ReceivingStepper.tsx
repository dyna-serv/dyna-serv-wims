"use client";

import Link from "next/link";
import { Check } from "@/components/ui/icons";

export type ReceivingStepId = "grouping" | "location" | "qr" | "confirmation";

type Step = {
  id: string;
  label: string;
  description: string;
};

const receivingSteps: Step[] = [
  { id: "grouping", label: "Pallet grouping", description: "Count contents" },
  { id: "location", label: "Location assignment", description: "Select storage positions" },
  { id: "qr", label: "Pallet QR", description: "Generate and print label" },
  { id: "confirmation", label: "Confirmation", description: "Post placement" },
];

export function ReceivingStepper({
  current,
  completed = [],
  links = {},
  steps = receivingSteps,
  ariaLabel = "Receiving progress",
}: {
  current: string;
  completed?: string[];
  links?: Partial<Record<string, string>>;
  steps?: Step[];
  ariaLabel?: string;
}) {
  const currentIndex = steps.findIndex((step) => step.id === current);
  const currentStep = steps[currentIndex] ?? steps[0];
  const progress = currentIndex + 1;

  return (
    <nav aria-label={ariaLabel} className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 sm:rounded-2xl sm:p-4">
      <ol className="grid gap-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label={`Step ${progress} of ${steps.length}: ${currentStep.label}`}>
        {steps.map((step, index) => {
          // Completion is persisted workflow state, not merely having visited a
          // later route. This keeps skipped/invalid steps visibly upcoming.
          const isComplete = completed.includes(step.id);
          const isCurrent = step.id === current;
          const destination = links[step.id];
          const indicator = isComplete ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : index + 1;
          const content = (
            <>
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 font-heading text-xs font-bold sm:size-10 sm:text-body-md sm:mx-auto ${isCurrent ? "border-primary bg-primary text-white" : isComplete ? "border-status-available bg-status-available text-white" : "border-outline-variant bg-surface-light-grey text-text-grey"}`}>
                {indicator}
              </span>
              <span className="min-w-0 sm:block">
                <span className={`mt-1 block break-words text-center font-label text-[10px] font-bold leading-tight sm:mt-2 sm:text-body-md ${isCurrent ? "text-brand-navy" : "text-on-surface"}`}>{step.label}</span>
                <span className="mt-0.5 hidden font-body text-body-md text-text-grey sm:block sm:text-center">{step.description}</span>
              </span>
            </>
          );

          return (
            <li key={step.id} className="relative min-w-0">
              {index > 0 && <span aria-hidden="true" className={`absolute left-[-50%] top-3.5 h-0.5 w-full sm:top-5 ${completed.includes(steps[index - 1].id) ? "bg-status-available" : "bg-outline-variant/50"}`} />}
              {destination && isComplete ? (
                <Link href={destination} className="relative z-10 flex min-w-0 flex-col items-center rounded-lg p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                  {content}
                </Link>
              ) : (
                <div aria-current={isCurrent ? "step" : undefined} className="relative z-10 flex min-w-0 flex-col items-center p-1">
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
