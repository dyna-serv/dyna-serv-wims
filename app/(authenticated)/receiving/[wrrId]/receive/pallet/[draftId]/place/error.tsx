"use client";

import { useSearchParams } from "next/navigation";

export default function ReceivingLocationStepError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const searchParams = useSearchParams();
  const step = searchParams.get("scannedPalletId")
    ? "Step 4 of 4 · Confirmation"
    : searchParams.get("location") && searchParams.get("edit") !== "1"
      ? "Step 4 of 4 · Confirmation"
      : "Step 2 of 4 · Location";

  return (
    <main data-surface="floor" className="mx-auto flex min-h-[50vh] w-full max-w-2xl flex-col items-center justify-center gap-4 p-floor-padding text-center" role="alert">
      <h1 className="font-heading text-headline-md font-bold text-heading">{step}</h1>
      <p className="font-body text-body-md text-text-secondary">This step could not load.</p>
      <button type="button" onClick={reset} className="min-h-16 w-full rounded-full bg-primary px-6 font-label text-body-md font-bold text-surface-white active:bg-primary-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto">Retry Step</button>
    </main>
  );
}
