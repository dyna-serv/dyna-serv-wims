"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useOptionalUserPreferences } from "@/lib/user-settings/preferences";

export interface ScannerSettings {
  continuousStream: boolean;
  torchDefault: boolean;
  tapToFocus: boolean;
  symbologies: { code128: boolean; qrCode: boolean; dataMatrix: boolean; gs1128: boolean };
  hapticFeedback: boolean;
  audioAlertTone: boolean;
}

const defaultScannerSettings: ScannerSettings = {
  continuousStream: true,
  torchDefault: false,
  tapToFocus: true,
  symbologies: { code128: true, qrCode: true, dataMatrix: true, gs1128: true },
  hapticFeedback: true,
  audioAlertTone: true,
};

const ScannerSettingsContext = createContext<ScannerSettings>(defaultScannerSettings);

export function ScannerSettingsProvider({ settings, children }: { settings: ScannerSettings; children: ReactNode }) {
  const personal = useOptionalUserPreferences()?.preferences.scanner;
  const effective = useMemo<ScannerSettings>(() => ({
    ...settings,
    hapticFeedback: personal?.hapticFeedback ?? settings.hapticFeedback,
    audioAlertTone: personal?.audioAlertTone ?? settings.audioAlertTone,
    torchDefault: personal?.torchDefault ?? settings.torchDefault,
    tapToFocus: personal?.tapToFocus ?? settings.tapToFocus,
  }), [settings, personal]);
  return <ScannerSettingsContext.Provider value={effective}>{children}</ScannerSettingsContext.Provider>;
}

export function useScannerSettings() {
  return useContext(ScannerSettingsContext);
}
