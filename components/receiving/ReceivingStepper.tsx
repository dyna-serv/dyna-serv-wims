"use client";

import Link from "next/link";
import { Check } from "@/components/ui/icons";

export type ReceivingStepId = "grouping" | "location" | "qr" | "confirmation";

type Step = {
  id: ReceivingStepId;
  label: string;
  description: string;
};

const steps: Step[] = [
  { id: "grouping", label: "Pallet grouping", description: "Count contents" },
  { id: "location", label: "Location Assignment", description: "Select storage positions" },
  { id: "qr", label: "Pallet QR", description: "Generate and print label" },
  { id: "confirmation", label: "Confirmation", description: "Post placement" },
];

export function ReceivingStepper({
  current,
  completed = [],
  links = {},
}: {
  current: ReceivingStepId;
  completed?: ReceivingStepId[];
  links?: Partial<Record<ReceivingStepId, string>>;
}) {
  return (
    <nav aria-label="Receiving progress" className="rounded-2xl border border-outline-variant/40 bg-surface-white p-3 shadow-elevation-1 sm:p-4">
      <ol className="grid grid-cols-4 gap-1 sm:gap-2">
        {steps.map((step, index) => {
          // Completion is persisted workflow state, not merely having visited a
          // later route. This keeps skipped/invalid steps visibly upcoming.
          const isComplete = completed.includes(step.id);
          const isCurrent = step.id === current;
          const destination = links[step.id];
          const indicator = isComplete ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : index + 1;
          const content = (
            <>
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 font-heading text-xs font-bold transition-colors sm:mx-auto sm:h-10 sm:w-10 sm:text-body-md ${isCurrent ? "border-primary bg-primary text-white ring-2 ring-primary/15 sm:ring-4" : isComplete ? "border-status-available bg-status-available text-white" : "border-outline-variant bg-surface-light-grey text-text-grey"}`}>
                {indicator}
              </span>
              <span className="min-w-0">
                <span className={`mt-1 block break-words text-center font-label text-[10px] font-bold leading-tight sm:mt-2 sm:text-label ${isCurrent ? "text-brand-navy" : "text-on-surface"}`}>{step.label}</span>
                <span className="mt-0.5 hidden font-body text-body-xs text-text-grey sm:block sm:text-center">{step.description}</span>
              </span>
            </>
          );

          return (
            <li key={step.id} className="relative min-w-0">
              {index > 0 && <span aria-hidden="true" className={`absolute left-[-50%] top-3.5 h-0.5 w-full sm:top-5 ${isComplete || completed.includes(steps[index - 1].id) ? "bg-status-available" : "bg-outline-variant/50"}`} />}
              {destination && isComplete ? <Link href={destination} className="relative z-10 flex min-w-0 flex-col items-center rounded-xl p-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary">{content}</Link> : <div aria-current={isCurrent ? "step" : undefined} className="relative z-10 flex min-w-0 flex-col items-center p-1">{content}</div>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
