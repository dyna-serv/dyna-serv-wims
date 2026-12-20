// Turns a ZodError into per-field messages so a settings form can mark the
// control that actually failed.
//
// Before this, `saveGeneralSettings`/`saveSecuritySettings` returned only
// `error.issues[0]?.message` — one generic sentence for a form with dozens of
// inputs, leaving the administrator to hunt for the offending field. See
// specs/00-steering/settings-page-audit-2026-12-11.md finding G10.

import type { ZodError } from "zod";

/** Dotted path -> message, e.g. `{ "facility.contactEmail": "Enter a valid email." }`. */
export type FieldErrors = Record<string, string>;

function userMessage(issue: ZodError["issues"][number]): string {
  switch (issue.code) {
    case "too_small":
      if (issue.origin === "string") {
        return issue.minimum === 1
          ? "Enter a value for this field."
          : `Enter at least ${issue.minimum} characters.`;
      }
      if (issue.origin === "number") return `Enter a number of at least ${issue.minimum}.`;
      if (issue.origin === "array") return "Add the required entries before saving.";
      return "Add a value before saving.";
    case "too_big":
      if (issue.origin === "string") return `Use no more than ${issue.maximum} characters.`;
      if (issue.origin === "number") return `Enter a number no greater than ${issue.maximum}.`;
      if (issue.origin === "array") return `Use no more than ${issue.maximum} entries.`;
      return "Reduce this value before saving.";
    case "invalid_format":
      return issue.format === "email" ? "Enter a valid email address." : "Enter a value in the correct format.";
    case "invalid_type":
      return "Enter a valid value for this field.";
    case "invalid_value":
      return "Choose one of the available options.";
    case "custom":
      // Custom schema messages are written for the user (for example, the
      // timezone and IP address guidance), unlike Zod's generated text.
      return issue.message;
    default:
      return "Review this value and try again.";
  }
}

export function fieldErrorsFrom(error: ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const path = issue.path.join(".");
    // Keep the first message per path: later issues on the same field are
    // usually downstream consequences of the first.
    if (path && !errors[path]) {
      // Keep Zod-generated wording out of the interface. The input label
      // supplies the field name; this message gives the correction.
      errors[path] = userMessage(issue);
    }
  }
  return errors;
}

/** A short summary for the form-level banner when individual fields are marked. */
export function summarizeFieldErrors(errors: FieldErrors): string {
  const count = Object.keys(errors).length;
  if (count === 0) return "Review the highlighted settings and try again.";
  return count === 1
    ? "One setting needs attention. Review the highlighted field and save again."
    : `${count} settings need attention. Review the highlighted fields and save again.`;
}
