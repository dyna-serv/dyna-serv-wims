// `/settings/general` — Facility identity, localization, scanner engine,
// floor alerts, and the master document template.
//
// Rebuilt against specs/00-steering/settings-page-audit-2026-12-11.md:
//   A — `facility.timezone` / `dateFormat` / `timeClockFormat` now drive real
//       rendering through lib/user-settings/format.ts; the fictional "Default
//       Floor Intake Zone" control is gone (locations.zone is constrained to
//       storage|rcv|hold and no receiving code ever read the setting); the
//       daily report subscription is enabled now that
//       app/api/internal/daily-inventory-report backs it.
//   B — the timezone list comes from the runtime rather than three hardcoded
//       options, and every tab can be reset to its defaults.
//   C — components/ui primitives throughout (X1), one page>section>group
//       heading scale (X2), neutral section accents (X3), nothing below the
//       approved type scale (X4).
//   D — field-level validation (G10) and a sticky save bar whose result is
//       visible where the control is (G11, G12).

"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { DocumentPrintStyles } from "@/components/print/DocumentPrintStyles";

import { useMemo, useState } from "react";
import {
  Building2,
  Globe,
  ScanLine,
  BellRing,
  Printer,
  Barcode,
  Vibrate,
  Volume2,
  Play,
  Upload,
  RotateCcw,
  Trash2,
  AlignLeft,
  AlignCenter,
  Layout,
} from "@/components/ui/icons";
import type { GeneralSettingsData } from "@/lib/user-settings/defaults";
import { DEFAULT_GENERAL_SETTINGS } from "@/lib/user-settings/defaults";
import { generalSettingsSchema } from "@/lib/user-settings/settings-schemas";
import { saveGeneralSettings, uploadFacilityLogo } from "@/app/(authenticated)/settings/general/actions";
import { BRANDING_BUCKET, BRANDING_PATH_PREFIX } from "@/lib/user-settings/logo";
import { formatSample, type DateFormat, type TimeClockFormat } from "@/lib/user-settings/format";
import { MasterDocumentHeader } from "@/components/print/MasterDocumentHeader";
import { MasterDocumentFooter } from "@/components/print/MasterDocumentFooter";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { Text, Label } from "@/components/ui/Typography";
import { Alert } from "@/components/ui/Alert";
import { Modal, ModalBody } from "@/components/ui/Modal";
import {
  SettingsPageHeader,
  SettingsSection,
  SettingsGroup,
  SettingsFieldGrid,
} from "./SettingsLayoutPrimitives";
import { SettingsSaveBar } from "./SettingsSaveBar";
import settingsScope from "./UserSettingsScope.module.css";
import { useSettingsForm } from "./useSettingsForm";

/** Zones the runtime knows, newest browsers first; a small list is the fallback. */
function useTimeZoneOptions(current: string) {
  return useMemo(() => {
    let zones: string[] = [];
    try {
      const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
        .supportedValuesOf;
      if (typeof supported === "function") zones = supported("timeZone");
    } catch {
      zones = [];
    }
    if (zones.length === 0) {
      zones = ["Asia/Manila", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Tokyo", "Asia/Shanghai", "UTC"];
    }
    // Keep a previously saved zone selectable even if this runtime omits it.
    if (current && !zones.includes(current)) zones = [current, ...zones];
    return zones.map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") }));
  }, [current]);
}

const DATE_FORMAT_OPTIONS: Array<{ value: DateFormat; label: string }> = [
  { value: "YYYY-MM-DD", label: "2026-12-31 (YYYY-MM-DD)" },
  { value: "DD/MM/YYYY", label: "31/12/2026 (DD/MM/YYYY)" },
  { value: "MM/DD/YYYY", label: "12/31/2026 (MM/DD/YYYY)" },
];

const CLOCK_OPTIONS: Array<{ value: TimeClockFormat; label: string }> = [
  { value: "12h", label: "12-hour (2:45 PM)" },
  { value: "24h", label: "24-hour (14:45)" },
];

const SYMBOLOGIES = [
  { id: "code128", label: "Code 128", hint: "Pallet and WRR labels" },
  { id: "qrCode", label: "QR Code", hint: "Location and shift codes" },
  { id: "dataMatrix", label: "DataMatrix", hint: "Electronics component reels" },
  { id: "gs1128", label: "GS1-128", hint: "CIPL and outer box labels" },
] as const;

export function GeneralSettingsForm({ initialSettings, canEdit = true }: { initialSettings: GeneralSettingsData; canEdit?: boolean }) {
  const form = useSettingsForm<GeneralSettingsData>({
    initial: initialSettings,
    defaults: DEFAULT_GENERAL_SETTINGS,
    schema: generalSettingsSchema as never,
    save: saveGeneralSettings,
    successMessage: "General settings saved. They apply to new scans, alerts, and printed documents right away.",
    settingsArea: "general settings",
  });

  const { draft, update, errorFor } = form;
  const hasFieldError = (...prefixes: string[]) =>
    Object.keys(form.fieldErrors).some((path) => prefixes.some((prefix) => path.startsWith(prefix)));
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [hapticTested, setHapticTested] = useState(false);
  const [audioTested, setAudioTested] = useState(false);
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);

  const timeZoneOptions = useTimeZoneOptions(draft.facility.timezone);
  const preview = formatSample({
    timezone: draft.facility.timezone,
    dateFormat: draft.facility.dateFormat,
    timeClockFormat: draft.facility.timeClockFormat,
  });

  async function handleLogoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setLogoError(null);
    setLogoUploading(true);
    const formData = new FormData();
    formData.append("file", file);
    const result = await uploadFacilityLogo(formData);
    setLogoUploading(false);
    if (result.ok) {
      update("printTemplate", { logoUrl: result.path });
    } else {
      setLogoError(result.error);
    }
    event.target.value = "";
  }

  const logoPreviewUrl = draft.printTemplate.logoUrl?.startsWith(BRANDING_PATH_PREFIX)
    ? process.env.NEXT_PUBLIC_SUPABASE_URL
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BRANDING_BUCKET}/${draft.printTemplate.logoUrl}`
      : null
    : draft.printTemplate.logoUrl;

  function testAudioAlertTone() {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.2);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
      setAudioTested(true);
      setTimeout(() => setAudioTested(false), 2000);
    } catch {
      // Audio is unavailable in this environment; the toggle still saves.
    }
  }

  function testHapticPulse() {
    if (typeof window !== "undefined" && "vibrate" in navigator) navigator.vibrate([100, 50, 100]);
    setHapticTested(true);
    setTimeout(() => setHapticTested(false), 2000);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
      data-user-settings-surface="office"
      className={`${settingsScope.scope} mx-auto w-full min-w-0 max-w-4xl space-y-8`}
    >
      {!canEdit ? (
        <Alert
          variant="info"
          title="General settings are read-only"
          description="You can view these settings, but cannot change them. Ask an administrator for access."
        />
      ) : null}
      <fieldset disabled={!canEdit} className="contents">
      <SettingsPageHeader
        title="General"
        description="Your warehouse's identity, how dates and times are shown, the handheld scanner engine, floor alerts, and the template behind every printed document."
      />

      {/* ── Facility & company identity ─────────────────────────── */}
      <SettingsSection
        title="Company & facility identity"
        forceOpen={hasFieldError("facility.")}
        description="Your registered corporate details. These print on every WRR, pick list, acknowledgement receipt, and statement of account."
        icon={<Building2 className="h-5 w-5" aria-hidden="true" />}
      >
        <SettingsFieldGrid>
          <Input
            label="Registered company name"
            value={draft.facility.companyName}
            onChange={(e) => update("facility", { companyName: e.target.value })}
            error={errorFor("facility.companyName")}
            placeholder="Dyna-Serv Global Corporation"
          />
          <Input
            label="Warehouse facility name"
            value={draft.facility.facilityName}
            onChange={(e) => update("facility", { facilityName: e.target.value })}
            error={errorFor("facility.facilityName")}
            placeholder="Main Logistics & Distribution Hub"
          />
          <div className="sm:col-span-2">
            <Input
              label="Physical warehouse address"
              helperText="Street, barangay, city, province, postal code."
              value={draft.facility.physicalAddress}
              onChange={(e) => update("facility", { physicalAddress: e.target.value })}
              error={errorFor("facility.physicalAddress")}
            />
          </div>
          <Input
            label="Operational contact phone"
            type="tel"
            value={draft.facility.contactPhone}
            onChange={(e) => update("facility", { contactPhone: e.target.value })}
            placeholder="+63 (49) 541-2345 / +63 917 555 8899"
            error={errorFor("facility.contactPhone")}
          />
          <Input
            label="Official operational email"
            type="email"
            value={draft.facility.contactEmail}
            onChange={(e) => update("facility", { contactEmail: e.target.value })}
            error={errorFor("facility.contactEmail")}
            placeholder="warehouse.ops@dyna-serv.com"
          />
          <Input
            label="Company tax ID / TIN"
            helperText="Printed in document headers unless the template below overrides it."
            value={draft.facility.tinNumber}
            onChange={(e) => update("facility", { tinNumber: e.target.value })}
            error={errorFor("facility.tinNumber")}
            placeholder="000-123-456-000"
            className="font-mono"
          />
        </SettingsFieldGrid>
      </SettingsSection>

      {/* ── Localization ────────────────────────────────────────── */}
      <SettingsSection
        title="Dates, times & timezone"
        forceOpen={hasFieldError("facility.")}
        description="How every timestamp in the application is written and which clock it is written in."
        icon={<Globe className="h-5 w-5" aria-hidden="true" />}
      >
        <SettingsFieldGrid>
          <Select
            label="Operational timezone"
            helperText="Timestamps are shown in this zone wherever the application formats them."
            value={draft.facility.timezone}
            onChange={(e) => update("facility", { timezone: e.target.value })}
            error={errorFor("facility.timezone")}
            options={timeZoneOptions}
          />
          <Select
            label="Date format"
            value={draft.facility.dateFormat}
            onChange={(e) => update("facility", { dateFormat: e.target.value as DateFormat })}
            error={errorFor("facility.dateFormat")}
            options={DATE_FORMAT_OPTIONS}
          />
          <Select
            label="Clock format"
            value={draft.facility.timeClockFormat}
            onChange={(e) => update("facility", { timeClockFormat: e.target.value as TimeClockFormat })}
            error={errorFor("facility.timeClockFormat")}
            options={CLOCK_OPTIONS}
          />
          <div className="flex flex-col justify-end">
            <Label>Preview</Label>
            <div
              data-testid="localization-preview"
              className="mt-1.5 flex h-10 items-center rounded-lg border border-border bg-background px-3.5 font-mono text-body-sm text-text-primary"
            >
              {preview}
            </div>
          </div>
        </SettingsFieldGrid>
      </SettingsSection>

      {/* ── Scanner engine ──────────────────────────────────────── */}
      <SettingsSection
        title="Handheld scanner engine"
        forceOpen={hasFieldError("scanner.")}
        description="The in-browser camera decoder used on the floor: capture behavior, which symbologies are decoded, and scan feedback."
        icon={<ScanLine className="h-5 w-5" aria-hidden="true" />}
      >
        <SettingsGroup title="Capture behavior">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-surface p-4">
              <Text weight="semibold">Scan behavior</Text>
              <Text size="sm" variant="secondary">The mobile scanner pauses after each accepted scan to prevent duplicates.</Text>
            </div>
            <Switch
              label="Torch on by default"
              description="Open the scanner with the device light already on."
              checked={draft.scanner.torchDefault}
              onChange={(e) => update("scanner", { torchDefault: e.target.checked })}
            />
            <Switch
              label="Tap to focus"
              description="Let the operator tap the viewfinder to refocus."
              checked={draft.scanner.tapToFocus}
              onChange={(e) => update("scanner", { tapToFocus: e.target.checked })}
            />
          </div>
        </SettingsGroup>

        <SettingsGroup
          title="Active symbologies"
          forceOpen={hasFieldError("scanner.symbologies")}
          hint="Turning off an unused symbology speeds up decoding on older handsets."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {SYMBOLOGIES.filter((symbology) => symbology.id !== "gs1128").map((symbology) => (
              <label
                key={symbology.id}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3 hover:bg-background"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Barcode className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  <span className="min-w-0">
                    <Text as="span" size="sm" weight="semibold" className="block">
                      {symbology.label}
                    </Text>
                    <Text as="span" size="sm" variant="secondary" className="block">
                      {symbology.hint}
                    </Text>
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label={symbology.label}
                  checked={draft.scanner.symbologies[symbology.id]}
                  onChange={(e) =>
                    update("scanner", {
                      symbologies: { ...draft.scanner.symbologies, [symbology.id]: e.target.checked },
                    })
                  }
                  className="h-5 w-5 shrink-0 accent-primary"
                />
              </label>
            ))}
          </div>
          <Text size="sm" variant="secondary">GS1-128 has no separate mobile scanner control. Code 128 decoding is limited to supported workflows.</Text>
          {errorFor("scanner.symbologies") ? (
            <Text size="sm" variant="error" role="alert">
              {errorFor("scanner.symbologies")}
            </Text>
          ) : null}
        </SettingsGroup>

        <SettingsGroup title="Scan feedback" hint="Confirms a read without the operator looking at the screen.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
              <Switch
                label={
                  <span className="flex items-center gap-2">
                    <Vibrate className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                    Haptic buzz
                  </span>
                }
                description="Vibrates on a valid barcode match."
                checked={draft.scanner.hapticFeedback}
                onChange={(e) => update("scanner", { hapticFeedback: e.target.checked })}
              />
              <Button type="button" variant="secondary" size="sm" onClick={testHapticPulse}>
                <Play className="h-3 w-3" aria-hidden="true" />
                {hapticTested ? "Pulsed" : "Test"}
              </Button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
              <Switch
                label={
                  <span className="flex items-center gap-2">
                    <Volume2 className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                    Audible alert tone
                  </span>
                }
                description="Dual-tone beep on an invalid or quarantined lot."
                checked={draft.scanner.audioAlertTone}
                onChange={(e) => update("scanner", { audioAlertTone: e.target.checked })}
              />
              <Button type="button" variant="secondary" size="sm" onClick={testAudioAlertTone}>
                <Play className="h-3 w-3" aria-hidden="true" />
                {audioTested ? "Playing" : "Test"}
              </Button>
            </div>
          </div>
        </SettingsGroup>
      </SettingsSection>

      {/* ── Alerts ──────────────────────────────────────────────── */}
      <SettingsSection
        title="Notifications & floor alerts"
        forceOpen={hasFieldError("alerts.")}
        description="When the system raises a low-stock or quarantine alert, and who hears about it. An item's own reorder level always wins when one is set."
        icon={<BellRing className="h-5 w-5" aria-hidden="true" />}
      >
        <SettingsGroup title="Low-stock thresholds" hint="Used for any item without its own reorder level." forceOpen={hasFieldError("alerts.lowStockThreshold")}>
          <SettingsFieldGrid>
            <Input
              label="Unit threshold (pieces)"
              type="number"
              min={0}
              value={draft.alerts.lowStockThresholdUnits}
              onChange={(e) =>
                update("alerts", { lowStockThresholdUnits: Number.parseInt(e.target.value, 10) || 0 })
              }
              error={errorFor("alerts.lowStockThresholdUnits")}
              className="font-mono"
            />
            <Input
              label="Capacity threshold (CBM)"
              type="number"
              step="0.1"
              min={0}
              value={draft.alerts.lowStockThresholdCbm}
              onChange={(e) =>
                update("alerts", { lowStockThresholdCbm: Number.parseFloat(e.target.value) || 0 })
              }
              error={errorFor("alerts.lowStockThresholdCbm")}
              className="font-mono"
            />
          </SettingsFieldGrid>
        </SettingsGroup>

        <SettingsGroup title="Delivery" forceOpen={hasFieldError("alerts.subscriptionEmail")}>
          <div className="space-y-3">
            <Switch
              label="Email low-stock alerts"
              description="Sends a message whenever a new in-app low-stock alert is created."
              checked={draft.alerts.emailAlertsEnabled}
              onChange={(e) => update("alerts", { emailAlertsEnabled: e.target.checked })}
            />
            <Switch
              label="Alert supervisors on QC quarantine"
              description="Notifies shift supervisors the moment a lot is placed on quarantine hold."
              checked={draft.alerts.qcQuarantineAlerts}
              onChange={(e) => update("alerts", { qcQuarantineAlerts: e.target.checked })}
            />
            <Switch
              label="Daily inventory & valuation report"
              description="Emails the previous day's figures with a link to the full Master Inventory PDF."
              checked={draft.alerts.dailyPdfReportSubscription}
              onChange={(e) => update("alerts", { dailyPdfReportSubscription: e.target.checked })}
            />
            <div className="max-w-md">
              <Input
                id="settings-subscription-email"
                label="Alert recipient"
                type="email"
                helperText="Receives the low-stock emails and the daily report."
                value={draft.alerts.subscriptionEmail}
                onChange={(e) => update("alerts", { subscriptionEmail: e.target.value })}
                error={errorFor("alerts.subscriptionEmail")}
              />
            </div>
          </div>
        </SettingsGroup>
      </SettingsSection>

      {/* ── Document template ───────────────────────────────────── */}
      <SettingsSection
        title="Master document template"
        forceOpen={hasFieldError("printTemplate.")}
        description="The shared masthead and footer behind every printable slip, WRR, pick list, and statement of account."
        icon={<Printer className="h-5 w-5" aria-hidden="true" />}
        actions={
          <div className="flex items-center rounded-lg border border-border bg-background p-1">
            {(["portrait", "landscape"] as const).map((orientation) => (
              <button
                key={orientation}
                type="button"
                onClick={() => update("printTemplate", { previewOrientation: orientation })}
                aria-pressed={draft.printTemplate.previewOrientation === orientation}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-label text-body-sm font-semibold transition-colors ${
                  draft.printTemplate.previewOrientation === orientation
                    ? "bg-surface text-heading shadow-elevation-1"
                    : "text-text-secondary hover:text-heading"
                }`}
              >
                <Layout
                  size={13}
                  className={orientation === "portrait" ? "rotate-90" : undefined}
                  aria-hidden="true"
                />
                <span className="capitalize">{orientation}</span>
              </button>
            ))}
          </div>
        }
      >
        <SettingsGroup title="Brand logo" hint="Shown at the top of every printed document." forceOpen={hasFieldError("printTemplate.logoUrl")}>
          {logoError ? (
            <Alert variant="error" title="That logo could not be used" description={logoError} />
          ) : null}
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-background p-4">
            <div className="flex h-12 w-28 shrink-0 items-center justify-center rounded-md border border-border bg-surface p-1">
              {logoPreviewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoPreviewUrl}
                  alt="Current document logo"
                  className="h-full w-auto max-h-10 max-w-full object-contain"
                />
              ) : (
                <Text size="sm" variant="secondary">
                  No logo
                </Text>
              )}
            </div>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-4 font-label text-body-sm font-semibold text-white hover:bg-primary-hover">
                <Upload size={13} aria-hidden="true" />
                <span>{logoUploading ? "Uploading…" : "Upload image"}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(event) => void handleLogoUpload(event)}
                  disabled={logoUploading}
                  className="sr-only"
                />
              </label>
              {draft.printTemplate.logoUrl !== DEFAULT_GENERAL_SETTINGS.printTemplate.logoUrl ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    update("printTemplate", { logoUrl: DEFAULT_GENERAL_SETTINGS.printTemplate.logoUrl })
                  }
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  Use default
                </Button>
              ) : null}
              {draft.printTemplate.logoUrl ? (
                <Button type="button" variant="ghost" onClick={() => update("printTemplate", { logoUrl: "" })}>
                  <Trash2 size={12} aria-hidden="true" />
                  Text only
                </Button>
              ) : null}
            </div>
          </div>
          <Input
            label="Or use an image path"
            helperText="Uploaded PNG and JPEG images are stored in the branding bucket, up to 1 MB. A path such as /logo-hd.png stays bundled."
            value={draft.printTemplate.logoUrl ?? ""}
            onChange={(e) => update("printTemplate", { logoUrl: e.target.value })}
            error={errorFor("printTemplate.logoUrl")}
            placeholder="/logo-hd.png"
            className="font-mono"
          />
        </SettingsGroup>

        <SettingsGroup title="Header content" forceOpen={hasFieldError("printTemplate.")}>
          <SettingsFieldGrid>
            <Input
              label="Corporate header title"
              value={draft.printTemplate.companyName}
              onChange={(e) => update("printTemplate", { companyName: e.target.value })}
              error={errorFor("printTemplate.companyName")}
            />
            <Input
              label="Subtitle / department"
              value={draft.printTemplate.subtitle}
              onChange={(e) => update("printTemplate", { subtitle: e.target.value })}
              error={errorFor("printTemplate.subtitle")}
            />
            <div className="sm:col-span-2">
              <Input
                label="Facility address on documents"
                value={draft.printTemplate.facilityAddress}
                onChange={(e) => update("printTemplate", { facilityAddress: e.target.value })}
                error={errorFor("printTemplate.facilityAddress")}
              />
            </div>
            <Input
              label="Contact line"
              value={draft.printTemplate.contactInfo}
              onChange={(e) => update("printTemplate", { contactInfo: e.target.value })}
              error={errorFor("printTemplate.contactInfo")}
            />
            <Input
              label="PEZA registration / tax ID"
              helperText="Leave blank to print the company TIN from the identity section above."
              value={draft.printTemplate.taxOrPezaReg ?? ""}
              onChange={(e) => update("printTemplate", { taxOrPezaReg: e.target.value })}
              error={errorFor("printTemplate.taxOrPezaReg")}
              placeholder="PEZA Reg. 01-1234"
            />
            <Input
              label="ISO accreditation"
              helperText="Leave blank for a cleaner header."
              value={draft.printTemplate.isoAccreditation ?? ""}
              onChange={(e) => update("printTemplate", { isoAccreditation: e.target.value })}
              error={errorFor("printTemplate.isoAccreditation")}
              placeholder="ISO 9001:2015 Certified"
            />
          </SettingsFieldGrid>
        </SettingsGroup>

        <SettingsGroup title="Layout & footer">
          <SettingsFieldGrid>
            <AlignmentToggle
              label="Header position"
              value={draft.printTemplate.headerAlignment ?? "left"}
              leftLabel="Left (split)"
              centerLabel="Centered"
              onChange={(value) => update("printTemplate", { headerAlignment: value })}
            />
            <AlignmentToggle
              label="Document title position"
              value={draft.printTemplate.titleAlignment ?? "left"}
              leftLabel="Left"
              centerLabel="Centered"
              onChange={(value) => update("printTemplate", { titleAlignment: value })}
            />
          </SettingsFieldGrid>
          <div className="grid gap-3 sm:grid-cols-2">
            <Switch
              label="Signature blocks"
              description="Prints handover lines for floor receiver, QC inspector, and supervisor."
              checked={draft.printTemplate.showSignatures ?? true}
              onChange={(e) => update("printTemplate", { showSignatures: e.target.checked })}
            />
            <Switch
              label="Legal / retention notice"
              description="Adds the standard retention statement to the document footer."
              checked={draft.printTemplate.showDisclaimer ?? false}
              onChange={(e) => update("printTemplate", { showDisclaimer: e.target.checked })}
            />
          </div>
        </SettingsGroup>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-3">
          <Text size="sm" variant="secondary">
            {draft.printTemplate.previewOrientation === "portrait" ? "8.5 × 11 in portrait" : "11 × 8.5 in landscape"} — sample data.
          </Text>
          <Button type="button" variant="secondary" size="lg" onClick={() => setLivePreviewOpen(true)}>
            Show live preview
          </Button>
        </div>
          <Modal
            isOpen={livePreviewOpen}
            onClose={() => setLivePreviewOpen(false)}
            title="Live document preview"
            description={`${draft.printTemplate.previewOrientation === "portrait" ? "Portrait" : "Landscape"} sample using the current unsaved template settings.`}
            size="full"
            surface="office"
            className="max-w-[min(95vw,1200px)]"
          >
            <ModalBody className="p-3 sm:p-6">
          <DocumentPrintStyles orientation={draft.printTemplate.previewOrientation} />
          <Text size="sm" variant="secondary" className="mb-3">
            On a smaller screen, scroll within the preview to review the full page.
          </Text>
          <div role="region" aria-label="Document preview" tabIndex={0} className="flex max-w-full justify-start overflow-auto rounded-lg border border-border bg-background p-3 focus-visible:outline-2 focus-visible:outline-primary sm:justify-center sm:p-6">
            <div
              data-pdf-template-preview
              data-document-root
              className={`mx-auto w-full rounded-md border border-border bg-surface p-4 shadow-elevation-1 sm:p-6 ${draft.printTemplate.previewOrientation === "portrait" ? "min-w-[36rem] " : "min-w-[48rem] "} ${
                draft.printTemplate.previewOrientation === "portrait"
                  ? "aspect-[8.5/11] max-w-[36rem]"
                  : "aspect-[11/8.5] max-w-3xl"
              }`}
            >
              <MasterDocumentHeader
                documentTitle="WAREHOUSE RECEIVING REPORT (WRR)"
                documentNumber="WRR-2026-10-0042"
                documentDate={new Date()}
                status="VERIFIED"
                warehouseName={draft.facility.facilityName}
                companyName={draft.printTemplate.companyName}
                logoUrl={logoPreviewUrl ?? undefined}
                subtitle={draft.printTemplate.subtitle}
                facilityAddress={draft.printTemplate.facilityAddress}
                contactInfo={draft.printTemplate.contactInfo}
                taxOrPezaReg={
                  draft.printTemplate.taxOrPezaReg?.trim()
                    ? draft.printTemplate.taxOrPezaReg
                    : draft.facility.tinNumber
                      ? `TIN ${draft.facility.tinNumber}`
                      : ""
                }
                isoAccreditation={draft.printTemplate.isoAccreditation}
                headerAlignment={draft.printTemplate.headerAlignment ?? "left"}
                titleAlignment={draft.printTemplate.titleAlignment ?? "left"}
                orientation={draft.printTemplate.previewOrientation}
                showPrintButton={false}
              />

              <div className="space-y-2.5 pt-1.5">
                <div className="grid grid-cols-2 gap-2.5 text-[9px]">
                  <div className="rounded border border-border bg-background p-2">
                    <span className="block text-[8px] font-bold uppercase text-text-secondary">
                      Organization / Principal
                    </span>
                    <strong className="text-[9px] text-heading">UNIVERSAL COMPONENTS ASIA LTD.</strong>
                  </div>
                  <div className="rounded border border-border bg-background p-2">
                    <span className="block text-[8px] font-bold uppercase text-text-secondary">
                      Inventory Model &amp; Terms
                    </span>
                    <strong className="text-[9px] text-heading">VMI Bonded Storage</strong>
                  </div>
                </div>

                <div className="overflow-hidden border border-border">
                  <table data-document-table className="w-full table-fixed text-left text-[9px]">
                    <colgroup>
                      <col className="w-[15%]" />
                      <col className="w-[33%]" />
                      <col className="w-[20%]" />
                      <col className="w-[18%]" />
                      <col className="w-[14%]" />
                    </colgroup>
                    <thead className="bg-background text-[8px] font-bold uppercase tracking-wider text-text-primary">
                      <tr>
                        <th className="p-2">Item code</th>
                        <th className="p-2">Description</th>
                        <th className="p-2">Lot number</th>
                        <th className="p-2 text-right">Quantity</th>
                        <th className="p-2 text-right">Volume (CBM)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono text-[9px]">
                      <tr>
                        <td className="p-2 font-bold text-heading">RES-10K-0805</td>
                        <td className="p-2 font-body text-text-primary">SMD Resistor 10K Ohm 0805 Reel</td>
                        <td className="p-2 text-text-secondary">LOT-20261013-01</td>
                        <td className="p-2 text-right font-bold">5,000 PCS</td>
                        <td className="p-2 text-right">0.024</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-bold text-heading">CAP-100U-16V</td>
                        <td className="p-2 font-body text-text-primary">Aluminum Electrolytic Capacitor</td>
                        <td className="p-2 text-text-secondary">LOT-20261013-02</td>
                        <td className="p-2 text-right font-bold">2,500 PCS</td>
                        <td className="p-2 text-right">0.048</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <MasterDocumentFooter
                  showSignatures={draft.printTemplate.showSignatures ?? true}
                  showDisclaimer={draft.printTemplate.showDisclaimer ?? false}
                />
              </div>
            </div>
          </div>
            </ModalBody>
          </Modal>
      </SettingsSection>

      {canEdit ? <SettingsSaveBar
        status={form.status}
        isDirty={form.isDirty}
        isDefault={form.isDefault}
        onSave={() => void form.submit()}
        onDiscard={form.discard}
        onResetDefaults={form.resetToDefaults}
        saveLabel="Save general settings"
      /> : null}
      </fieldset>
    </form>
  );
}

function AlignmentToggle({
  label,
  value,
  leftLabel,
  centerLabel,
  onChange,
}: {
  label: string;
  value: "left" | "center";
  leftLabel: string;
  centerLabel: string;
  onChange: (value: "left" | "center") => void;
}) {
  const options = [
    { key: "left" as const, label: leftLabel, Icon: AlignLeft },
    { key: "center" as const, label: centerLabel, Icon: AlignCenter },
  ];
  return (
    <div>
      <Label>{label}</Label>
      <div className="mt-1.5 flex items-center rounded-lg border border-border bg-background p-1">
        {options.map(({ key, label: optionLabel, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={value === key}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-label text-body-sm font-semibold transition-colors ${
              value === key ? "bg-surface text-heading shadow-elevation-1" : "text-text-secondary hover:text-heading"
            }`}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{optionLabel}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
