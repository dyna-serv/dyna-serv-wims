"use client";

export function CancelPalletDraftForm({ draftId, action }: { draftId: string; action: (data: FormData) => Promise<void> }) {
  return (
    <form action={action} className="min-w-0 flex-1 sm:flex-none" onSubmit={(event) => {
      if (!window.confirm("Cancel this staged pallet? Its cartons will return to the WRR so you can rebuild it. Inventory will not change.")) {
        event.preventDefault();
      }
    }}>
      <input type="hidden" name="editDraftId" value={draftId} />
      <button type="submit" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-rose-300 px-2 text-center text-sm leading-tight font-bold text-rose-700 hover:bg-rose-50 sm:w-auto sm:px-3">
        Cancel pallet
      </button>
    </form>
  );
}
