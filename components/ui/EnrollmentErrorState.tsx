"use client";

import Link from "next/link";
import { Alert } from "@/components/ui/Alert";

export function EnrollmentErrorState({ reset }: { reset: () => void }) {
  return (
    <section className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="font-heading text-headline-md font-semibold text-on-surface">Data Management</h1>
      <Alert variant="error" title="This data could not be loaded" description="Try again to retrieve the latest records." />
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white">Try again</button>
        <Link href="/enrollment" className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-4 text-primary">Data Management</Link>
      </div>
    </section>
  );
}
