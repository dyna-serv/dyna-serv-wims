"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";

export function CancelInviteDialog({
  displayName,
  email,
  onCancel,
  onConfirm,
}: {
  displayName: string;
  email: string | null;
  onCancel: () => void;
  onConfirm: () => Promise<{ ok: boolean; error?: string }>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirm() {
    setError(null);
    setSubmitting(true);
    try {
      const result = await onConfirm();
      if (!result.ok) setError(result.error ?? "Failed to cancel invitation.");
    } catch {
      setError("The invitation could not be cancelled. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="cancel-invite-title"
      data-testid="cancel-invite-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-navy/40 p-4"
    >
      <div className="w-full max-w-sm rounded-2xl bg-surface p-6 shadow-xl border border-border">
        <h2
          id="cancel-invite-title"
          className="font-heading text-body-md font-bold text-text-primary"
        >
          Cancel Invitation for {displayName}?
        </h2>
        <p className="mt-2 font-body text-body-sm text-text-secondary leading-relaxed">
          This will cancel pending account access for{" "}
          <strong className="text-text-primary">{email || displayName}</strong>.
          The account remains inactive and its history is retained. The existing invitation cannot activate this account.
        </p>

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-error/5 p-2.5 font-body text-body-sm text-error border border-error/25">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={submitting}
          >
            Keep Invitation
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="cancel-invite-confirm"
            onClick={handleConfirm}
            disabled={submitting}
          >
            {submitting ? "Cancelling…" : "Cancel Invitation"}
          </Button>
        </div>
      </div>
    </div>
  );
}
