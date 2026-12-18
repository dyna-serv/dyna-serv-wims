// Shared draft/dirty/validation state for the Settings forms.
//
// Covers four audit findings in one place
// (specs/00-steering/settings-page-audit-2026-12-11.md):
//   G10 — field-level validation instead of one generic message
//   G11 — unsaved-changes guard and discard/reset
//   G12 — a save result the administrator can actually see
//   X1  — one behavior shared by General and Security instead of two copies

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ZodType } from "zod";
import { fieldErrorsFrom, summarizeFieldErrors, type FieldErrors } from "@/lib/user-settings/field-errors";
import {
  settingsAccessDenied,
  settingsSaveFailure,
  settingsValidationFailure,
  type SettingsArea,
} from "@/lib/ui/user-messages";

export type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; message: string }
  | { kind: "error"; message: string };

type SettingsSaveResult = { ok: true } | { ok: false; reason: "validation" | "access" };

export interface UseSettingsFormOptions<T> {
  initial: T;
  defaults: T;
  schema: ZodType<T>;
  save: (value: T) => Promise<SettingsSaveResult>;
  /** Shown on success — must describe a confirmed outcome, per the error-message writing guide. */
  successMessage: string;
  /** User-facing fallback; server-provided exception text is never displayed. */
  settingsArea: SettingsArea;
}

/** Structural comparison; settings objects are plain JSON, so this is exact. */
function isEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function useSettingsForm<T>({
  initial,
  defaults,
  schema,
  save,
  successMessage,
  settingsArea,
}: UseSettingsFormOptions<T>) {
  const [draft, setDraft] = useState<T>(initial);
  const [saved, setSaved] = useState<T>(initial);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const isDirty = useMemo(() => !isEqual(draft, saved), [draft, saved]);
  const isDefault = useMemo(() => isEqual(draft, defaults), [draft, defaults]);

  // Warn before a tab close / reload drops unsaved edits. In-app navigation
  // is guarded separately by SettingsNav, which can show a real dialog.
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      // Required by Chrome to actually show the prompt.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, []);

  /** Immutably updates one branch of the settings object. */
  const update = useCallback(<K extends keyof T>(key: K, value: Partial<T[K]>) => {
    const changedPaths = Object.keys(value).map((field) => `${String(key)}.${field}`);
    setDraft((current) => ({
      ...current,
      [key]: { ...(current[key] as object), ...(value as object) },
    }));
    // A field's previous validation result describes its old value. Remove
    // only errors for fields included in this update so neighboring errors
    // remain visible while the user corrects the form.
    setFieldErrors((current) => Object.fromEntries(
      Object.entries(current).filter(([path]) =>
        !changedPaths.some((changedPath) => path === changedPath || path.startsWith(`${changedPath}.`)),
      ),
    ));
    setStatus({ kind: "idle" });
  }, []);

  const replace = useCallback((next: T) => {
    setDraft(next);
    setStatus({ kind: "idle" });
  }, []);

  const discard = useCallback(() => {
    setDraft(saved);
    setFieldErrors({});
    setStatus({ kind: "idle" });
  }, [saved]);

  const resetToDefaults = useCallback(() => {
    setDraft(defaults);
    setFieldErrors({});
    setStatus({ kind: "idle" });
  }, [defaults]);

  const submit = useCallback(async () => {
    // Validate on the client first so field markers appear without a round
    // trip. The server re-validates with the same schema regardless — this is
    // a convenience, never the authority.
    const parsed = schema.safeParse(draft);
    if (!parsed.success) {
      const errors = fieldErrorsFrom(parsed.error);
      setFieldErrors(errors);
      setStatus({ kind: "error", message: summarizeFieldErrors(errors) });
      return false;
    }

    setFieldErrors({});
    setStatus({ kind: "saving" });
    try {
      const result = await save(parsed.data);
      if (result.ok) {
        setSaved(parsed.data);
        setDraft(parsed.data);
        setStatus({ kind: "saved", message: successMessage });
        return true;
      }
      const message = result.reason === "validation"
        ? settingsValidationFailure(settingsArea)
        : settingsAccessDenied("change", settingsArea);
      setStatus({ kind: "error", message });
      return false;
    } catch {
      setStatus({
        kind: "error",
        message: settingsSaveFailure(settingsArea),
      });
      return false;
    }
  }, [draft, save, schema, successMessage, settingsArea]);

  return {
    draft,
    setDraft: replace,
    update,
    isDirty,
    isDefault,
    status,
    fieldErrors,
    /** Message for one field, or undefined. */
    errorFor: (path: string) => fieldErrors[path],
    discard,
    resetToDefaults,
    submit,
  };
}
