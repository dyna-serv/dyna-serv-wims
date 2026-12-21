// TypeScript definitions for Warehouse Reports & Financial Settlement Hub

import type { MovementPeriodComparison } from "@/components/analytics/types";

export type DateHorizon = "7D" | "30D" | "90D" | "custom";

export type FacilityZone = "all" | string;

export type FlowSegment = "all" | "vmi" | "trading" | "supplies";

export type IntervalType = "daily" | "weekly" | "monthly";

export type HeatmapMetricType = "pickActivity" | "inventoryAging" | "varianceRate";

export type ReportCategory = "Financial" | "Inventory" | "Operations" | "Settlement";

export type ReportFormat = "PDF" | "CSV" | "XLSX";

export interface CustomReportPreviewRow {
  name: string;
  flow: string;
  cbm: number | null;
  valuation: number | null;
  marginPct: number | null;
  volumeQty: number | null;
  otifPct: number | null;
  dwellDays: number | null;
  accrualUsd: number | null;
}

export type ReportStatus = "Ready" | "Processing" | "Failed";

export interface VmiBillingRow {
  id: string;
  clientName: string;
  clientCode: string;
  cbmThresholdType: "none" | "minimum_billable" | "included_allowance";
  cbmThresholdCbm: number | null;
  occupiedCbm: number;
  contractedRatePerCbmDay: number;
  mtdAccruedStorage: number;
  unbilledDays: number;
  billingStatus: "No Data" | "Ready to Invoice" | "Draft Generated" | "Issued" | "Paid" | "Credit Balance";
  currentPeriodNumber: string | null;
  currentPeriodTotalUsd: number | null;
  soaBalanceUsd: number | null;
  dailyLedgerRows: Array<{
    date: string;
    beginningCbm: number;
    inboundCbm: number;
    outboundCbm: number;
    billedBalanceCbm: number;
    appliedRateUsd: number;
    storageAmountUsd: number;
  }>;
  contactPerson: string;
  currency: string;
}

export interface TradingMarginRow {
  period: string;
  grossRevenue: number;
  cogs: number;
  marginPct: number;
  targetMarginPct: number;
}

export interface TradingCategoryPerformance {
  category: string;
  unitsSold: number;
  grossRevenue: number;
  cogs: number;
  netMargin: number;
  marginPct: number;
  deltaVsSlaPct: number;
}

export interface MovementThroughputDatum {
  label: string;
  inboundQty: number;
  outboundQty: number;
  vmiQty?: number;
  tradingQty?: number;
  suppliesQty?: number;
}

export interface DeliverySlaDatum {
  period: string;
  conformanceRate: number;
}

export interface LocationOccupancyDatum {
  zone: string;
  percentage: number;
  cbm: number;
  color: string;
}

export interface ReportArchiveItem {
  id: string;
  reportName: string;
  category: ReportCategory;
  dateRangeCovered: string;
  generatedBy: {
    name: string;
    role: string;
    avatarUrl?: string;
  };
  generatedAt: string;
  fileSizeFormatted: string;
  format: ReportFormat;
  status: ReportStatus;
  downloadUrl?: string;
}

export interface PreBuiltTemplate {
  id: string;
  title: string;
  description: string;
  category: ReportCategory;
  lastRunDate: string;
  scheduleFrequency: string;
  supportedFormats: ReportFormat[];
  recordCount: number;
  estimatedGenerationSec: number;
}

export interface ReportFilterState {
  facility: FacilityZone;
  horizon: DateHorizon;
  startDate: string;
  endDate: string;
  flow: FlowSegment;
}
