"use server";

// Server Actions backing `/settings/general` — Facility, Scanner Engine, and Floor Alert configurations.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { auditLog, systemSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { withSettingsTimeout } from "@/lib/user-settings/with-timeout";
import { emitLowStockAlerts } from "@/lib/notifications/low-stock";
import { generalSettingsSchema } from "@/lib/user-settings/settings-schemas";
import { toIanaTimeZone } from "@/lib/user-settings/format";
import { DEFAULT_GENERAL_SETTINGS, type GeneralSettingsData } from "@/lib/user-settings/defaults";
import { createClient } from "@/lib/supabase/server";
import { BRANDING_BUCKET, brandingObjectPath, classifyLogoRef } from "@/lib/user-settings/logo";
import { randomUUID } from "node:crypto";
import { settingsAccessDenied } from "@/lib/ui/user-messages";

function mergeGeneralSettings(value: unknown): GeneralSettingsData {
  const stored = (value && typeof value === "object" ? value : {}) as Partial<GeneralSettingsData>;
  const facility = { ...DEFAULT_GENERAL_SETTINGS.facility, ...(stored.facility ?? {}) };
  return {
    ...DEFAULT_GENERAL_SETTINGS,
    ...stored,
    facility: {
      ...facility,
      // Rows written before the timezone picker became data-driven hold a
      // display label ("Asia/Manila (GMT+8)"). Normalize on read so every
      // consumer sees a real IANA id without needing a data migration.
      timezone: toIanaTimeZone(facility.timezone),
    },
    scanner: {
      ...DEFAULT_GENERAL_SETTINGS.scanner,
      ...(stored.scanner ?? {}),
      symbologies: {
        ...DEFAULT_GENERAL_SETTINGS.scanner.symbologies,
        ...(stored.scanner?.symbologies ?? {}),
      },
    },
    alerts: { ...DEFAULT_GENERAL_SETTINGS.alerts, ...(stored.alerts ?? {}) },
    printTemplate: { ...DEFAULT_GENERAL_SETTINGS.printTemplate, ...(stored.printTemplate ?? {}) },
  };
}

export async function getGeneralSettings(): Promise<{ ok: true; data: GeneralSettingsData } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.read");
  if (permission.kind !== "authorized") {
    return { ok: false, error: settingsAccessDenied("view", "general settings") };
  }

  const [stored] = await withSettingsTimeout(
    db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, "general")),
    [],
  );
  return { ok: true, data: mergeGeneralSettings(stored?.value) };
}

// `getEffectiveGeneralSettings()` was removed with its last caller. The app
// shell now reads only the three JSON paths it needs through
// lib/user-settings/shell-settings.ts, rather than pulling the whole settings
// row — including a possibly half-megabyte base64 logo — on every navigation
// (specs/00-steering/settings-page-audit-2026-12-11.md findings X7 and G9).
// Document rendering reads its own slice via lib/documents/document-template.ts.

export async function saveGeneralSettings(settings: GeneralSettingsData): Promise<
  { ok: true } | { ok: false; reason: "validation" | "access" }
> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.manage");
  if (permission.kind !== "authorized") {
    return { ok: false, reason: "access" };
  }

  const parsed = generalSettingsSchema.safeParse(settings);
  if (!parsed.success) {
    return { ok: false, reason: "validation" };
  }

  const [previous] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, "general"));

  await db.insert(systemSettings).values({ key: "general", value: parsed.data, updatedBy: permission.context.userId }).onConflictDoUpdate({
    target: systemSettings.key,
    set: { value: parsed.data, updatedAt: new Date(), updatedBy: permission.context.userId },
  });

  const previousLogo = classifyLogoRef(
    (previous?.value as { printTemplate?: { logoUrl?: string } } | undefined)?.printTemplate?.logoUrl,
  );
  const nextLogo = classifyLogoRef(parsed.data.printTemplate.logoUrl);
  if (previousLogo.kind === "storage" && (nextLogo.kind !== "storage" || nextLogo.path !== previousLogo.path)) {
    const supabase = await createClient();
    const { error } = await supabase.storage.from(BRANDING_BUCKET).remove([previousLogo.path]);
    if (error) console.error("Unable to remove the replaced facility logo", error);
  }

  // Record audit log
  try {
    await db.insert(auditLog).values({
      actorUserId: permission.context.userId,
      actorRole: permission.context.activeRoleKeys[0] ?? "administrator",
      action: "general_settings_updated",
      auditModule: "system_config",
      auditSeverity: "info",
      entityType: "system_preferences",
      entityId: permission.context.userId,
      diffData: {
        companyName: parsed.data.facility.companyName,
        facilityName: parsed.data.facility.facilityName,
        physicalAddress: parsed.data.facility.physicalAddress,
        timezone: parsed.data.facility.timezone,
        dateFormat: parsed.data.facility.dateFormat,
        scannerContinuous: parsed.data.scanner.continuousStream,
        lowStockUnits: parsed.data.alerts.lowStockThresholdUnits,
      },
      correlationId: `GEN-${Date.now()}`,
    });
  } catch {
    // ignore logging failure
  }

  revalidatePath("/settings/general");
  revalidatePath("/");
  await emitLowStockAlerts();
  return { ok: true };
}

/** Uploads a new facility logo to the branding-only public bucket. */
export async function uploadFacilityLogo(
  formData: FormData,
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.manage");
  if (permission.kind !== "authorized") {
    return { ok: false, error: settingsAccessDenied("change", "general settings") };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, error: "Choose a PNG or JPEG image before uploading." };
  }
  if (file.size > 1_048_576) {
    return { ok: false, error: "That image is over 1 MB. Upload a smaller PNG or JPEG file." };
  }
  if (file.type !== "image/png" && file.type !== "image/jpeg") {
    return { ok: false, error: "That file type is not supported. Choose a PNG or JPEG image." };
  }

  const path = brandingObjectPath(randomUUID(), file.name);
  const supabase = await createClient();
  const { error } = await supabase.storage.from(BRANDING_BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) {
    console.error("Unable to upload the facility logo", error);
    return { ok: false, error: "The facility logo could not be uploaded. Try again or choose another image." };
  }

  return { ok: true, path };
}
