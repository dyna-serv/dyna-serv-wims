"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { buildOpeningPallets } from "@/lib/actions/opening-stock-palletization";
import { userFacingError } from "@/lib/ui/user-messages";
import { MigrationPalletizeStep } from "./MigrationPalletizeStep";

export function MigrationPalletBuilder({ batchId }: { batchId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);

  function build(physicalContentsConfirmed?: boolean) {
    startTransition(async () => {
      const result = await buildOpeningPallets(batchId, physicalContentsConfirmed === true);
      if (!result.ok) {
        setMessage(userFacingError(result.error, "The pallet build could not be completed. Review its contents and locations, then try again."));
        return;
      }
      setMessage(
        `${result.palletCount} pallet${result.palletCount === 1 ? "" : "s"} confirmed. ${result.pendingQuantity.toLocaleString()} units remain pending. Print the generated Pallet IDs and place each label on its matching pallet.`,
      );
      setRevision((current) => current + 1);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {message && (
        <p role="status" className="rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-sm">
          {message}
        </p>
      )}
      <MigrationPalletizeStep
        key={revision}
        batchId={batchId}
        mode="builder"
        externalPending={pending}
        onBack={() => router.push("/migration")}
        onContinue={build}
        onMessage={setMessage}
      />
      {pending && <p aria-live="polite" className="font-body text-body-sm text-text-grey">Building confirmed pallets…</p>}
    </div>
  );
}
