"use client";
import { ReceivingRouteError } from "@/components/receiving/ReceivingRouteState";
export default function ErrorBoundary({ error: _error, reset }: { error: Error & { digest?: string }; reset: () => void }) { return <ReceivingRouteError step="Pallet QR labels" retry={reset} />; }