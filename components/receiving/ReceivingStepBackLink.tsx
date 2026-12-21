import Link from "next/link";

export function ReceivingStepBackLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="mt-3 inline-flex min-h-10 items-center rounded-lg border border-brand-navy bg-brand-navy px-4 text-sm font-bold text-white shadow-sm transition-colors hover:border-brand-blue hover:bg-brand-blue focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12"
    >
      Back
    </Link>
  );
}
