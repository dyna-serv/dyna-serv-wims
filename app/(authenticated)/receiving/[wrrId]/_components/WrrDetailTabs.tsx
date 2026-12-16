"use client";

import React, { useEffect, useRef, useState } from "react";
import { Package, MapPin } from "@/components/ui/icons";
import type { WrrPutawayAllocationRow } from "@/lib/db/queries/receiving";
import { PutawayRoutingChecklist } from "./PutawayRoutingChecklist";

export function JumpToShipmentDetailsButton() {
  return (
    <a
      href="#incoming-shipment-details-heading"
      onClick={() => window.dispatchEvent(new Event("wrr:jump-to-details"))}
      className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant bg-surface-white px-4 font-label text-label font-bold text-brand-navy transition-colors active:scale-[0.98] hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
    >
      Jump to Incoming Shipment Details
    </a>
  );
}

interface WrrDetailTabsProps {
  wrrId: string;
  wrrNumber: string;
  itemsCount: number;
  allocations: WrrPutawayAllocationRow[];
  shipmentDetailsContent: React.ReactNode;
}

export function WrrDetailTabs({
  wrrId,
  wrrNumber,
  itemsCount,
  allocations,
  shipmentDetailsContent,
}: WrrDetailTabsProps) {
  const [activeTab, setActiveTab] = useState<"items" | "putaway">("items");
  const pendingDetailsJump = useRef(false);

  const hasAllocations = allocations.length > 0;

  useEffect(() => {
    const handleDetailsJump = () => {
      if (activeTab === "items") {
        pendingDetailsJump.current = false;
        return;
      }
      pendingDetailsJump.current = true;
      setActiveTab("items");
    };
    window.addEventListener("wrr:jump-to-details", handleDetailsJump);
    return () => window.removeEventListener("wrr:jump-to-details", handleDetailsJump);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "items" || !pendingDetailsJump.current) return;
    const heading = document.getElementById("incoming-shipment-details-heading");
    if (!heading) return;
    pendingDetailsJump.current = false;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  }, [activeTab]);

  return (
    <div className="mt-6 space-y-4">
      {/* Subtab Navigation Bar */}
      <div className="flex border-b border-outline-variant/30">
        <button
          type="button"
          onClick={() => setActiveTab("items")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 font-label text-body-md font-bold transition-colors focus:outline-hidden ${
            activeTab === "items"
              ? "border-primary text-primary"
              : "border-transparent text-text-grey hover:text-on-surface"
          }`}
        >
          <Package size={18} />
          <span>Shipment Line Items ({itemsCount})</span>
        </button>

        {hasAllocations && (
          <button
            type="button"
            onClick={() => setActiveTab("putaway")}
            className={`flex items-center gap-2 border-b-2 px-5 py-3 font-label text-body-md font-bold transition-colors focus:outline-hidden ${
              activeTab === "putaway"
                ? "border-primary text-primary"
                : "border-transparent text-text-grey hover:text-on-surface"
            }`}
          >
            <MapPin size={18} />
            <span>Putaway Routing Checklist ({allocations.length})</span>
          </button>
        )}
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === "items" && shipmentDetailsContent}
        {activeTab === "putaway" && (
          <PutawayRoutingChecklist
            wrrId={wrrId}
            wrrNumber={wrrNumber}
            allocations={allocations}
          />
        )}
      </div>
    </div>
  );
}
