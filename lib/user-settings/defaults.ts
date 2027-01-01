// Built-in defaults for the two `system_settings` rows.
//
// These live outside the `"use server"` action modules on purpose: a
// `"use server"` file may only export async functions, so the forms could not
// import the default objects they need for "Reset to defaults"
// (specs/00-steering/settings-page-audit-2026-12-11.md finding G11). The
// action modules import from here, so there is still exactly one source of
// truth per key.

import { DEFAULT_DOCUMENT_TEMPLATE, type DocumentTemplate } from "@/lib/documents/document-template-shape";
import type { DateFormat, TimeClockFormat } from "@/lib/user-settings/format";

export interface GeneralSettingsData {
  facility: {
    companyName: string;
    facilityName: string;
    physicalAddress: string;
    contactPhone: string;
    contactEmail: string;
    tinNumber: string;
    timezone: string;
    dateFormat: DateFormat;
    timeClockFormat: TimeClockFormat;
  };
  scanner: {
    continuousStream: boolean;
    torchDefault: boolean;
    tapToFocus: boolean;
    symbologies: {
      code128: boolean;
      qrCode: boolean;
      dataMatrix: boolean;
      gs1128: boolean;
    };
    hapticFeedback: boolean;
    audioAlertTone: boolean;
  };
  alerts: {
    lowStockThresholdUnits: number;
    lowStockThresholdCbm: number;
    emailAlertsEnabled: boolean;
    qcQuarantineAlerts: boolean;
    dailyPdfReportSubscription: boolean;
    subscriptionEmail: string;
  };
  printTemplate: DocumentTemplate;
}

export interface SecuritySettingsData {
  network: {
    wifiEnforcementEnabled: boolean;
    allowedIpRanges: string[];
  };
  authRules: {
    passwordMinLength: number;
    requireSpecialChars: boolean;
    passwordExpiryDays: number;
    mfaPolicy: "optional" | "enforced" | "role_gated";
  };
  sessionConfig: {
    mobileIdleTimeoutMinutes: number;
    desktopIdleTimeoutMinutes: number;
  };
}

export const DEFAULT_GENERAL_SETTINGS: GeneralSettingsData = {
  facility: {
    companyName: "Dyna-Serv Logistics Philippines Inc.",
    facilityName: "Main Warehouse & Logistics Hub — Biñan",
    physicalAddress: "Lot 14 Block 3, Laguna Technopark Special Economic Zone, Biñan, Laguna 4024, Philippines",
    contactPhone: "+63 (49) 541-2345 / +63 917 555 8899",
    contactEmail: "warehouse.ops@dyna-serv.com",
    tinNumber: "008-765-432-000",
    timezone: "Asia/Manila",
    dateFormat: "YYYY-MM-DD",
    timeClockFormat: "12h",
  },
  scanner: {
    continuousStream: true,
    torchDefault: false,
    tapToFocus: true,
    symbologies: {
      code128: true,
      qrCode: true,
      dataMatrix: true,
      gs1128: true,
    },
    hapticFeedback: true,
    audioAlertTone: true,
  },
  alerts: {
    lowStockThresholdUnits: 50,
    lowStockThresholdCbm: 5.0,
    emailAlertsEnabled: true,
    qcQuarantineAlerts: true,
    dailyPdfReportSubscription: false,
    subscriptionEmail: "operations@dyna-serv.example",
  },
  printTemplate: {
    companyName: DEFAULT_DOCUMENT_TEMPLATE.companyName,
    subtitle: "",
    facilityAddress: "Lot 14 Block 3, Laguna Technopark Special Economic Zone, Biñan, Laguna 4024",
    contactInfo: "",
    logoUrl: "/logo-hd.png",
    taxOrPezaReg: "",
    isoAccreditation: "",
    headerAlignment: "left",
    titleAlignment: "left",
    showSignatures: true,
    showDisclaimer: DEFAULT_DOCUMENT_TEMPLATE.showDisclaimer,
    previewOrientation: "portrait",
  },
};

export const DEFAULT_SECURITY_SETTINGS: SecuritySettingsData = {
  network: {
    // Do not block floor work on a fresh deployment before an administrator
    // has configured the real warehouse egress ranges. Vercel/mobile traffic
    // cannot match these example private CIDRs, which otherwise makes every
    // receiving scan fail with `network_restricted` by default. Once saved in
    // Security & BYOD Governance, the administrator's policy remains the
    // authoritative enforcement setting.
    wifiEnforcementEnabled: false,
    allowedIpRanges: ["192.168.10.0/24", "10.200.0.0/16", "172.16.50.0/24"],
  },
  authRules: {
    passwordMinLength: 10,
    requireSpecialChars: true,
    // Passwords do not expire by default. Administrators may still opt into
    // an expiry interval through Security settings when the warehouse needs it.
    passwordExpiryDays: 0,
    mfaPolicy: "role_gated",
  },
  sessionConfig: {
    mobileIdleTimeoutMinutes: 15,
    desktopIdleTimeoutMinutes: 60,
  },
};
