"use client";

export function JumpToShipmentDetailsButton() {
  return (
    <a
      href="#incoming-shipment-details-heading"
      className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant bg-surface-white px-4 font-label text-label font-bold text-brand-navy transition-colors active:scale-[0.98] hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
    >
      Jump to Incoming Shipment Details
    </a>
  );
}
