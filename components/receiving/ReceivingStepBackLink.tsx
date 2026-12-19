import Link from "next/link";

export function ReceivingStepBackLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="mt-3 inline-flex min-h-12 items-center rounded-lg border border-outline-variant/60 bg-white px-4 text-sm font-bold text-brand-navy hover:bg-brand-blue/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
    >
      Back to previous step
    </Link>
  );
}
