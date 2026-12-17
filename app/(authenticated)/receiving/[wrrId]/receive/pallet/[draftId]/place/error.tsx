"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";

export default function ReceivingLocationStepError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { wrrId } = useParams<{ wrrId: string }>();
  const searchParams = useSearchParams();
  const step = searchParams.get("scannedPalletId")
    ? "Step 4 of 4 · Confirmation"
    : searchParams.get("location") && searchParams.get("edit") !== "1"
      ? "Step 3 of 4 · Pallet QR"
      : "Step 2 of 4 · Location";

  return (
    <main data-surface="floor" className="mx-auto flex min-h-[50vh] w-full max-w-2xl flex-col items-center justify-center gap-4 p-floor-padding text-center" role="alert">
      <h1 className="font-heading text-headline-md font-bold text-heading">{step}</h1>
      <p className="font-body text-body-md text-text-secondary">This step could not load. Try again to continue.</p>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <button type="button" onClick={reset} className="min-h-16 rounded-full bg-primary px-6 font-label text-body-md font-bold text-surface-white active:bg-primary-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">Try again</button>
        <Link href={`/receiving/${wrrId}/receive`} className="inline-flex min-h-14 items-center justify-center rounded-full border-2 border-primary px-6 font-label text-body-md font-bold text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">Back to receiving</Link>
      </div>
    </main>
  );
}
