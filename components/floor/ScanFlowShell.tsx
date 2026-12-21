// Scan flow shell: scanner-ready input, current-item card, expected-versus-
// scanned counter, location override, bottom-third primary action.
// Presentational and server-authoritative: the parent passes all state in.
// Traceability: screen-change-plan-receiving-picking.md §4; ui-ux-design-plan.md §3.

"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock, CloudOff, MapPin, ScanLine } from "@/components/ui/icons";
import { FloorActionButton } from "./FloorActionButton";
import { ThreePartError, type ThreePartErrorIcon } from "./ThreePartError";
import { floorLabels } from "./scan-flow-copy";

export type ScanFlowLastResult =
  | { kind: "confirmed"; message: string; serverConfirmed: true }
  | { kind: "pending"; message: string }
  | { kind: "queued"; message: string }
  | { kind: "error"; what: string; why: string; next: string; icon?: ThreePartErrorIcon };

export interface ScanFlowShellProps {
  title: string;
  step?: string;
  flowHeader: { label: string; onExit: () => void };
  scanInput: {
    value?: string;
    onScan: (value: string) => void;
    placeholder: string;
    label: string;
    disabled?: boolean;
    /**
     * Every result must be a fresh object: the shell treats a changed
     * reference as "a new result arrived" and only then clears the input.
     */
    lastResult?: ScanFlowLastResult;
  };
  currentItem?: {
    title: string;
    subtitle?: string;
    details?: { label: string; value: string }[];
  };
  counter?: { expected: number; scanned: number; unit?: string };
  locationOverride?: { current: string | null; onOverride: () => void; label?: string };
  primaryAction?: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean };
  /** Replaces the built-in primary action zone (e.g. CommitmentConfirmation). */
  bottomZone?: ReactNode;
  children?: ReactNode;
}

type CounterState = "short" | "complete" | "over";

function counterState(scanned: number, expected: number): CounterState {
  if (scanned > expected) return "over";
  if (scanned === expected) return "complete";
  return "short";
}

const counterText: Record<CounterState, string> = {
  short: floorLabels.counterShort,
  complete: floorLabels.counterComplete,
  over: floorLabels.counterOver,
};

export function ScanFlowShell({
  title,
  step,
  flowHeader,
  scanInput,
  currentItem,
  counter,
  locationOverride,
  primaryAction,
  bottomZone,
  children,
}: ScanFlowShellProps) {
  const [draft, setDraft] = useState(scanInput.value ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  // Pessimistic scan: the submitted value stays visible as "Checking ..." until
  // the parent delivers a new non-pending result.
  const [submitted, setSubmitted] = useState<{
    value: string;
    resultAtSubmit: ScanFlowLastResult | undefined;
  } | null>(null);

  useEffect(() => {
    if (scanInput.value !== undefined) setDraft(scanInput.value);
  }, [scanInput.value]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || scanInput.disabled || checking) return;
    setSubmitted({ value: trimmed, resultAtSubmit: scanInput.lastResult });
    scanInput.onScan(trimmed);
  };

  const state = counter ? counterState(counter.scanned, counter.expected) : null;
  const unit = counter?.unit ?? "";
  const percent =
    counter && counter.expected > 0
      ? Math.min(100, Math.round((counter.scanned / counter.expected) * 100))
      : counter && counter.scanned > 0
        ? 100
        : 0;
  const result = scanInput.lastResult;
  const checking =
    submitted !== null && (result === submitted.resultAtSubmit || result?.kind === "pending");

  useEffect(() => {
    if (submitted && !checking) {
      setSubmitted(null);
      setDraft("");
      inputRef.current?.focus();
    }
  }, [submitted, checking]);

  return (
    <div
      data-scan-flow="active"
      data-testid="scan-flow-shell"
      data-surface="floor"
      className="flex min-h-dvh w-full min-w-0 flex-col bg-background"
    >
      <header className="flex w-full min-w-0 items-center justify-between gap-3 border-b border-border bg-surface p-4">
        <div className="min-w-0 flex-1">
          <h1 className="wrap-break-word font-heading text-headline-sm font-semibold text-heading">
            {title}
          </h1>
          {step ? (
            <p data-testid="scan-flow-step" className="wrap-break-word text-body-md text-text-primary">
              {step}
            </p>
          ) : null}
        </div>
        <div className="min-w-24 max-w-[40%] shrink-0">
          <FloorActionButton
            variant="secondary"
            label={flowHeader.label}
            onPress={flowHeader.onExit}
            testId="scan-flow-exit"
          />
        </div>
      </header>

      <main className="flex w-full min-w-0 flex-1 flex-col gap-4 p-4">
        <form onSubmit={submit} className="w-full min-w-0">
          <label
            htmlFor="scan-flow-input"
            className="mb-2 flex items-center gap-2 font-label text-body-md font-bold text-heading"
          >
            <ScanLine aria-hidden="true" className="h-5 w-5 shrink-0" />
            <span className="min-w-0 wrap-break-word">{scanInput.label}</span>
          </label>
          <input
            id="scan-flow-input"
            ref={inputRef}
            data-testid="scan-flow-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="done"
            // Scanner-ready on open (ui-ux-design-plan.md §3.2).
            autoFocus
            aria-label={scanInput.label}
            placeholder={scanInput.placeholder}
            disabled={scanInput.disabled}
            readOnly={checking}
            aria-busy={checking ? true : undefined}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="min-h-14 w-full min-w-0 rounded-lg border-2 border-text-secondary bg-surface px-4 font-mono placeholder:text-text-secondary text-mono-md text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 read-only:bg-background disabled:bg-border disabled:text-text-primary"
          />
        </form>

        <div
          role="status"
          aria-live="polite"
          data-testid="scan-flow-result"
          className="w-full min-w-0"
        >
          {checking && submitted ? (
            <p
              data-result-kind="pending"
              data-testid="scan-flow-checking"
              className="flex w-full min-w-0 items-start gap-2 rounded-2xl border-2 border-text-secondary bg-surface p-4 text-body-md text-text-primary"
            >
              <Clock aria-hidden="true" className="h-6 w-6 shrink-0 text-text-primary" />
              <span className="min-w-0 flex-1 wrap-break-word">
                {`Checking ${submitted.value}...`}
                <span aria-hidden="true" className="mt-2 block h-4 w-3/4 rounded-lg bg-surface-light-grey motion-safe:animate-pulse" />
              </span>
            </p>
          ) : null}
          {!checking && result && result.kind === "error" ? (
            <ThreePartError what={result.what} why={result.why} next={result.next} icon={result.icon} />
          ) : null}
          {!checking && result && result.kind !== "error" ? (
            <p
              data-result-kind={result.kind}
              className={`flex w-full min-w-0 items-start gap-2 rounded-2xl border-2 bg-surface p-4 text-body-md text-text-primary ${
                result.kind === "confirmed" ? "border-status-success-strong" : "border-text-secondary"
              }`}
            >
              {result.kind === "confirmed" ? (
                <CheckCircle2 aria-hidden="true" className="h-6 w-6 shrink-0 text-status-success-strong" />
              ) : result.kind === "queued" ? (
                <CloudOff aria-hidden="true" className="h-6 w-6 shrink-0 text-text-primary" />
              ) : (
                <Clock aria-hidden="true" className="h-6 w-6 shrink-0 text-text-primary" />
              )}
              <span className="min-w-0 wrap-break-word">{result.message}</span>
              {result.kind === "pending" && <span aria-hidden="true" className="h-4 w-12 shrink-0 rounded-lg bg-surface-light-grey motion-safe:animate-pulse" />}
            </p>
          ) : null}
        </div>

        {currentItem ? (
          <section
            aria-label={floorLabels.currentItem}
            data-surface="floor"
            data-testid="scan-flow-current-item"
            className="w-full min-w-0 rounded-2xl border border-border bg-surface p-4 shadow-elevation-2"
          >
            <h2 className="wrap-break-word font-heading text-headline-sm font-semibold text-heading">
              {currentItem.title}
            </h2>
            {currentItem.subtitle ? (
              <p className="wrap-break-word text-body-md text-text-primary">{currentItem.subtitle}</p>
            ) : null}
            {currentItem.details && currentItem.details.length > 0 ? (
              <dl className="mt-3 grid grid-cols-1 gap-2">
                {currentItem.details.map((detail) => (
                  <div key={detail.label} className="flex min-w-0 flex-wrap gap-x-2">
                    <dt className="text-body-md font-bold text-text-primary">{detail.label}</dt>
                    <dd className="min-w-0 wrap-break-word font-mono text-mono-md text-text-primary">
                      {detail.value}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </section>
        ) : null}

        {counter && state ? (
          <section
            data-surface="floor"
            data-testid="scan-flow-counter"
            data-counter-state={state}
            className="w-full min-w-0 rounded-2xl border border-border bg-surface p-4 shadow-elevation-2"
          >
            <p
              data-testid="scan-flow-counter-text"
              className="wrap-break-word font-heading text-data-display font-semibold text-heading"
            >
              {`${counter.scanned} of ${counter.expected}${unit ? ` ${unit}` : ""}`}
            </p>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={Math.max(1, counter.expected)}
              aria-valuenow={Math.max(0, Math.min(counter.scanned, Math.max(1, counter.expected)))}
              aria-valuetext={`${counter.scanned} of ${counter.expected}${unit ? ` ${unit}` : ""}, ${counterText[state]}`}
              aria-label={`${counter.scanned} of ${counter.expected}${unit ? ` ${unit}` : ""}`}
              className="my-3 h-3 w-full overflow-hidden rounded-full border border-border bg-background"
            >
              <div
                className={`h-full ${state === "complete" ? "bg-status-success-strong" : state === "over" ? "bg-status-warning-strong" : "bg-primary"}`}
                style={{ width: `${percent}%` }}
              />
            </div>
            <p
              data-testid="scan-flow-counter-state"
              className="flex items-center gap-2 font-label text-body-md font-bold text-text-primary"
            >
              {state === "complete" ? (
                <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-status-success-strong" />
              ) : state === "over" ? (
                <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0 text-status-warning-strong" />
              ) : (
                <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0 text-status-warning-strong" />
              )}
              <span>{counterText[state]}</span>
            </p>
          </section>
        ) : null}

        {locationOverride ? (
          <section
            data-surface="floor"
            data-testid="scan-flow-location"
            className="flex w-full min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-4 shadow-elevation-2"
          >
            <p className="flex min-w-0 items-center gap-2 text-body-md text-text-primary">
              <MapPin aria-hidden="true" className="h-5 w-5 shrink-0" />
              <span className="min-w-0 wrap-break-word">
                {floorLabels.location}:{" "}
                <span className="font-mono text-mono-md">
                  {locationOverride.current ?? floorLabels.locationNotSet}
                </span>
              </span>
            </p>
            <FloorActionButton
              variant="secondary"
              label={locationOverride.label ?? floorLabels.changeLocation}
              onPress={locationOverride.onOverride}
              testId="scan-flow-location-override"
            />
          </section>
        ) : null}

        {children}
      </main>

      {bottomZone ??
        (primaryAction ? (
          <div
            data-zone="bottom-third"
            className="sticky bottom-0 w-full min-w-0 border-t border-border bg-surface px-4 pt-4 pb-[env(safe-area-inset-bottom)]"
          >
            <div className="pb-4">
              <FloorActionButton
                variant="primary"
                label={primaryAction.label}
                onPress={primaryAction.onPress}
                disabled={primaryAction.disabled}
                busy={primaryAction.busy}
              />
            </div>
          </div>
        ) : null)}
    </div>
  );
}
