"use client";

import { useFormStatus } from "react-dom";

export function PalletSubmitButton({
  label,
  pendingLabel,
  disabled = false,
}: {
  label: string;
  pendingLabel: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-4 pb-[env(safe-area-inset-bottom)] print:hidden">
      <button
        type="submit"
        disabled={disabled || pending}
        aria-busy={pending}
        className="mx-auto flex min-h-16 w-full max-w-xl items-center justify-center gap-3 rounded-full bg-primary px-4 text-lg font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
      >
        {pending && <span aria-hidden="true" className="h-5 w-12 rounded bg-white/30 motion-safe:animate-pulse" />}
        <span role="status">{pending ? pendingLabel : label}</span>
      </button>
    </div>
  );
}
