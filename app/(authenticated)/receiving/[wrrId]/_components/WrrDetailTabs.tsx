"use client";

import React, { useState } from "react";
import { Package, MapPin } from "@/components/ui/icons";
import { tabTriggerClassName } from "@/components/ui/tabStyles";
import type { WrrPutawayAllocationRow } from "@/lib/db/queries/receiving";
import { PutawayRoutingChecklist } from "./PutawayRoutingChecklist";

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

  const hasAllocations = allocations.length > 0;

  return (
    <div className="mt-6 space-y-4">
      {/* Subtab Navigation Bar */}
      <div className="flex border-b border-outline-variant/30">
        <button
          type="button"
          onClick={() => setActiveTab("items")}
          className={tabTriggerClassName(activeTab === "items", "py-3")}
        >
          <Package size={18} />
          <span>Shipment Line Items ({itemsCount})</span>
        </button>

        {hasAllocations && (
          <button
            type="button"
            onClick={() => setActiveTab("putaway")}
            className={tabTriggerClassName(activeTab === "putaway", "py-3")}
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
