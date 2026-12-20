"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FileText, Truck } from "@/components/ui/icons";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import { LogisticsRateMatrixTable } from "./LogisticsRateMatrixTable";
import { ContractTableClient, type ContractItem } from "../contracts/_components/ContractTableClient";
import type { VmiContractTermsRow } from "@/lib/db/queries/vmi-contracts";
import type { TradingPolicyRow } from "@/lib/db/queries/trading-policies";

interface ConfigurationTabProps {
  contracts: ContractItem[];
  vmiContractRows?: VmiContractTermsRow[];
  parties?: { id: string; name: string; code: string }[];
  policyRows?: TradingPolicyRow[];
  items?: { id: string; name: string; code: string }[];
  initialSubTab?: "contracts" | "logistics";
}

export function ConfigurationTab({
  contracts,
  initialSubTab = "contracts",
}: ConfigurationTabProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const subTab = initialSubTab;

  function changeSubTab(nextTab: "contracts" | "logistics") {
    const params = new URLSearchParams(searchParams.toString());
    params.set("section", "configuration");
    params.set("subtab", nextTab);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="space-y-6">
      {/* Configuration Sub-tabs */}
      <div className="border-b border-outline-variant/30 pb-4">
        <div className={tabListClassName} role="tablist" aria-label="Configuration views">
          <button
            type="button"
            onClick={() => changeSubTab("contracts")}
            role="tab"
            aria-selected={subTab === "contracts"}
            className={tabTriggerClassName(subTab === "contracts")}
          >
            <FileText size={16} /> Commercial Contracts (VMI &amp; Trading)
          </button>
          <button
            type="button"
            onClick={() => changeSubTab("logistics")}
            role="tab"
            aria-selected={subTab === "logistics"}
            className={tabTriggerClassName(subTab === "logistics")}
          >
            <Truck size={16} /> Logistics &amp; Delivery Matrix
          </button>
        </div>
      </div>

      {/* Sub-tab content */}
      {subTab === "contracts" && (
        <ContractTableClient initialContracts={contracts} />
      )}
      {subTab === "logistics" && (
        <LogisticsRateMatrixTable />
      )}
    </div>
  );
}

