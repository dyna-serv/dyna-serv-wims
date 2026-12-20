"use client";

import { useSearchParams } from "next/navigation";
import { ReceivingRouteError } from "@/components/receiving/ReceivingRouteState";

export default function ReceivingLocationStepError({ error: _error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const searchParams = useSearchParams();
  const isConfirmation = Boolean(searchParams.get("scannedPalletId") || searchParams.get("location"));
  return <ReceivingRouteError step={isConfirmation ? "Pallet confirmation" : "Location assignment"} retry={reset} />;
}