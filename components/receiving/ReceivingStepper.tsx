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
  { id: "location", label: "Location assignment", description: "Select storage positions" },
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
  const currentIndex = steps.findIndex((step) => step.id === current);
  const currentStep = steps[currentIndex] ?? steps[0];
  const progress = currentIndex + 1;

  return (
    <nav aria-label="Receiving progress" className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 sm:rounded-2xl sm:p-4">
      <div className="sm:hidden" role="group" aria-label={`Step ${progress} of ${steps.length}: ${currentStep.label}`}>
        <div className="flex items-baseline justify-between gap-3">
          <div className="min-w-0">
            <p className="font-heading text-body-lg font-bold text-on-surface">{currentStep.label}</p>
            <p className="mt-0.5 font-body text-body-md text-text-grey">{currentStep.description}</p>
          </div>
          <span className="shrink-0 font-label text-body-md font-semibold text-text-grey">Step {progress} of {steps.length}</span>
        </div>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-outline-variant/40"
          role="progressbar"
          aria-label="Receiving progress"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={progress}
          aria-valuetext={`Step ${progress} of ${steps.length}: ${currentStep.label}`}
        >
          <span className="block h-full rounded-full bg-primary" style={{ width: `${(progress / steps.length) * 100}%` }} />
        </div>
      </div>

      <ol className="hidden grid-cols-4 gap-2 sm:grid">
        {steps.map((step, index) => {
          // Completion is persisted workflow state, not merely having visited a
          // later route. This keeps skipped/invalid steps visibly upcoming.
          const isComplete = completed.includes(step.id);
          const isCurrent = step.id === current;
          const destination = links[step.id];
          const indicator = isComplete ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : index + 1;
          const content = (
            <>
              <span className={`flex size-10 shrink-0 items-center justify-center rounded-full border-2 font-heading text-body-md font-bold sm:mx-auto ${isCurrent ? "border-primary bg-primary text-white" : isComplete ? "border-status-available bg-status-available text-white" : "border-outline-variant bg-surface-light-grey text-text-grey"}`}>
                {indicator}
              </span>
              <span className="min-w-0 sm:block">
                <span className={`block text-left font-label text-body-md font-bold sm:mt-2 sm:text-center ${isCurrent ? "text-brand-navy" : "text-on-surface"}`}>{step.label}</span>
                <span className="mt-0.5 block text-left font-body text-body-md text-text-grey sm:text-center">{step.description}</span>
              </span>
            </>
          );

          return (
            <li key={step.id} className="relative min-w-0">
              {index > 0 && <span aria-hidden="true" className={`absolute left-5 top-5 h-0.5 w-[calc(100%-1.25rem)] sm:left-[-50%] sm:w-full ${completed.includes(steps[index - 1].id) ? "bg-status-available" : "bg-outline-variant/50"}`} />}
              {destination && isComplete ? (
                <Link href={destination} className="relative z-10 flex min-h-14 items-start gap-3 rounded-lg p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:block">
                  {content}
                </Link>
              ) : (
                <div aria-current={isCurrent ? "step" : undefined} className="relative z-10 flex min-h-14 items-start gap-3 p-1 sm:block">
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
