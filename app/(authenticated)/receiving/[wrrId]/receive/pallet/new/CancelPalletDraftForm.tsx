"use client";

export function CancelPalletDraftForm({ draftId, action }: { draftId: string; action: (data: FormData) => Promise<void> }) {
  return (
    <form action={action} onSubmit={(event) => {
      if (!window.confirm("Cancel this staged pallet? Its cartons will return to the WRR so you can rebuild it. Inventory will not change.")) {
        event.preventDefault();
      }
    }}>
      <input type="hidden" name="editDraftId" value={draftId} />
      <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-rose-300 px-4 text-sm font-bold text-rose-700 hover:bg-rose-50">
        Cancel pallet
      </button>
    </form>
  );
}
