"use client";

// Self-contained deactivation section for the item detail page.
// Importable from a Server Component.
//
// Traceability:
//   specs/06-party-and-item-enrollment/design.md §6

import { useActionState, useState } from "react";
import { deactivateItemAction } from "../_actions";
import { MASTER_DATA_DESTRUCTIVE_ACTION, MASTER_DATA_SECONDARY_ACTION } from "../../_components/presentation";

export function DeactivateItemSection({ itemId }: { itemId: string }) {
  const [state, formAction, isPending] = useActionState(
    deactivateItemAction,
    {},
  );
  const [confirmed, setConfirmed] = useState(false);

  if (state.ok) {
    return (
      <p role="status" className="font-body text-body-md text-status-available">
        Item deactivated. Refresh this page to see the updated status.
      </p>
    );
  }

  return (
    <div>
      {!confirmed ? (
        <button
          type="button"
          onClick={() => setConfirmed(true)}
          className="inline-flex min-h-11 items-center justify-center rounded-lg border border-status-held px-4 text-sm font-semibold text-status-held transition-colors hover:bg-status-held/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-status-held"
        >
          Deactivate Item
        </button>
      ) : (
        <form action={formAction} className="flex flex-wrap items-center gap-3 rounded-xl border border-status-held/30 bg-status-held/5 p-4">
          <input type="hidden" name="id" value={itemId} />
          <p className="font-body text-body-md text-on-surface">
            Deactivate this item? It will no longer appear in item selection
            lists for new transactions.
          </p>
          <button
            type="button"
            onClick={() => setConfirmed(false)}
            className={MASTER_DATA_SECONDARY_ACTION}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isPending}
            className={MASTER_DATA_DESTRUCTIVE_ACTION}
          >
            {isPending ? "Deactivating…" : "Confirm Deactivate"}
          </button>
        </form>
      )}
      {state.error && (
        <p role="alert" className="mt-2 font-body text-body-sm text-brand-red">
          {state.error}
        </p>
      )}
    </div>
  );
}
