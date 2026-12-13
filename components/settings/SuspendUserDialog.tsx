// <ConfirmationDialog> (Danger styled) for the Suspend User flow.
//
// Traceability: specs/21-user-profile-and-settings/design.md §2.2 and
// tasks.md Task 21.8.

"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";

export function SuspendUserDialog({
  displayName,
  onCancel,
  onConfirm,
}: {
  displayName: string;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reason.trim()) {
      setError("A reason is required to suspend a user.");
      return;
    }
    setError(null);
    setSubmitting(true);
    const result = await onConfirm(reason.trim());
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error ?? "Failed to suspend user.");
    }
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="suspend-user-title"
      data-testid="suspend-user-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-navy/40 p-4"
    >
      <div className="w-full max-w-sm rounded-xl bg-surface p-6 shadow-elevation-2">
        <h2
          id="suspend-user-title"
          className="font-heading text-headline-md font-semibold text-status-held"
        >
          Suspend {displayName}?
        </h2>
        <p className="mt-2 font-body text-body-md text-text-secondary">
          This immediately revokes their access and active sessions. This action is logged.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-4 flex flex-col gap-3">
          <label
            htmlFor="suspend-reason"
            className="font-label text-label text-text-primary"
          >
            Reason
          </label>
          <textarea
            id="suspend-reason"
            data-testid="suspend-reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-body text-body-md text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
          />

          {error && (
            <p role="alert" className="font-body text-body-sm text-error">
              {error}
            </p>
          )}

          <div className="mt-2 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              data-testid="suspend-confirm"
              disabled={submitting}
            >
              {submitting ? "Suspending…" : "Suspend user"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
