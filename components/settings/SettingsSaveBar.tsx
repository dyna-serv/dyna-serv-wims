// Sticky save bar for the Settings forms.
//
// Addresses specs/00-steering/settings-page-audit-2026-12-11.md findings G11
// and G12: the save control used to sit at the bottom of a ~1200-line form
// with its result banner rendered above it, so after saving the confirmation
// was off-screen, and there was no way to discard or reset.
//
// Copy follows specs/00-steering/error-message-writing-guide.md — success
// states describe a confirmed outcome, never an in-progress one.

"use client";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Typography";
import { CheckCircle2, AlertCircle, Loader2, Save, RotateCcw, Undo2 } from "@/components/ui/icons";
import type { SaveStatus } from "./useSettingsForm";
import { SettingsFieldTooltip } from "./SettingsLayoutPrimitives";

export function SettingsSaveBar({
  status,
  isDirty,
  isDefault,
  onSave,
  onDiscard,
  onResetDefaults,
  saveLabel = "Save changes",
}: {
  status: SaveStatus;
  isDirty: boolean;
  isDefault: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onResetDefaults: () => void;
  saveLabel?: string;
}) {
  const saving = status.kind === "saving";
  const hasStatus = status.kind !== "idle" || isDirty;

  return (
    <div className="sticky bottom-0 z-20 mt-2 border-t border-border bg-surface py-3">
      <div className="flex flex-col gap-3">
        <div className={`flex min-w-0 items-center gap-2 ${hasStatus ? "min-h-11" : "min-h-0"}`} aria-live="polite">
          {status.kind === "saved" && (
            <>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <Text size="sm" variant="success">
                {status.message}
              </Text>
            </>
          )}
          {status.kind === "error" && (
            <>
              <AlertCircle className="h-4 w-4 shrink-0 text-error" aria-hidden="true" />
              <Text size="sm" variant="error" role="alert">
                {status.message}
              </Text>
            </>
          )}
          {status.kind === "saving" && (
            <>
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
              <Text size="sm" variant="secondary">
                Saving…
              </Text>
            </>
          )}
          {status.kind === "idle" && isDirty && (
            <Text size="sm" variant="secondary">
              You have unsaved changes.
            </Text>
          )}
        </div>

        <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 xl:w-auto xl:grid-cols-[repeat(3,minmax(0,14rem))] xl:justify-end">
          <div className="relative h-12 min-w-0 w-full">
            <Button
              type="button"
              size="md"
              variant="secondary"
              onClick={onResetDefaults}
              disabled={saving || isDefault}
              className="h-12 min-w-0 w-full pr-16"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset to defaults
            </Button>
            <span className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center">
              <SettingsFieldTooltip
                label="Reset to defaults"
                content="Replace every field on this tab with its built-in default. Save to apply the defaults."
              />
            </span>
          </div>
          <Button type="button" size="md" variant="secondary" onClick={onDiscard} disabled={saving || !isDirty} className="h-12 min-w-0 w-full">
            <Undo2 className="h-4 w-4" aria-hidden="true" />
            Discard changes
          </Button>
          <Button type="submit" size="md" variant="primary" onClick={onSave} disabled={saving || !isDirty} className="settings-save-button h-12 min-w-0 w-full sm:col-span-2 xl:col-span-1">
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? "Saving…" : saveLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
