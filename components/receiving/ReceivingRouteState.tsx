import Link from "next/link";

export function ReceivingRouteError({ step, retry }: { step: string; retry: () => void }) {
  return (
    <main data-surface="floor" role="alert" className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col items-start justify-center gap-3 p-4 sm:items-center sm:p-8 sm:text-center">
      <h1 className="font-heading text-body-lg font-bold text-on-surface">{step} could not load</h1>
      <p className="font-body text-body-md text-text-grey">Check the pallet status in the Receiving queue before retrying.</p>
      <div className="mt-2 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <button type="button" onClick={retry} className="min-h-14 rounded-lg bg-primary px-5 font-label text-body-md font-bold text-white">Retry this step</button>
        <Link href="/receiving" className="inline-flex min-h-14 items-center justify-center rounded-lg border border-outline-variant px-5 font-label text-body-md font-bold text-on-surface">Receiving queue</Link>
      </div>
    </main>
  );
}

export function ReceivingRouteLoading({ step }: { step: string }) {
  return <div role="status" aria-live="polite" className="mx-auto flex min-h-[45vh] w-full max-w-2xl flex-col gap-4 p-4 sm:p-6"><span className="sr-only">Loading {step}…</span><div aria-hidden="true" className="h-4 w-28 animate-pulse motion-reduce:animate-none rounded bg-surface-light-grey" /><div aria-hidden="true" className="h-8 w-2/3 animate-pulse motion-reduce:animate-none rounded bg-surface-light-grey" /><div aria-hidden="true" className="h-20 w-full animate-pulse motion-reduce:animate-none rounded-xl bg-surface-light-grey" /><div aria-hidden="true" className="h-14 w-full animate-pulse motion-reduce:animate-none rounded-xl bg-surface-light-grey" /></div>;
}