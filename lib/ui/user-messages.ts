export function enrollmentSaveFailure(record: "organization" | "material" | "location"): string {
  return `The ${record} could not be saved. Check your connection and try again.`;
}

export function enrollmentResultMessage(message: string, record: "organization" | "material" | "location"): string {
  if (message === "Forbidden") return `You do not have access to change this ${record}. Return to Data Management.`;
  if (message === "Not found") return `This ${record} is no longer available. Return to Data Management and refresh the list.`;
  if (message === "Conflict") return `This ${record} changed after you opened it. Reload and review the latest details before saving.`;
  return userFacingError(message, `The ${record} could not be saved. Review its details and try again.`);
}

export type SettingsArea = "general settings" | "security settings";

export function settingsSaveFailure(area: SettingsArea): string {
  const label = area === "general settings" ? "General settings" : "Security settings";
  return `${label} were not saved. Try again. If the problem continues, contact an administrator.`;
}

export function settingsValidationFailure(area: SettingsArea): string {
  const label = area === "general settings" ? "General settings" : "Security settings";
  return `${label} could not be saved. Review your entries and try again.`;
}

export function settingsAccessDenied(action: "view" | "change", area: SettingsArea): string {
  return `You do not have access to ${action} ${area}. Ask an administrator for access.`;
}

const MIGRATION_NEXT_ACTION = /\b(enter|select|choose|correct|review|check|refresh|reload|retry|try again|scan|upload|remove|reconnect|return|contact|ask|open|close|reopen|use|wait|save|sign in|sign out|resend|update|replace|pick)\b/i;
const MIGRATION_INTERNAL_DETAIL = /(?:\b(?:sql|uuid|rls|stack trace|exception|constraint|database query|provider response|capability code)\b|\b[a-z][a-z0-9]*_[a-z0-9_]+\b|\b[a-z]+\.[a-z]+\b|\[[^\]]+\])/i;

/** Keep server-returned feedback readable and add a recovery step when absent. */
export function userFacingError(message: unknown, fallback: string): string {
  if (typeof message !== "string" || !message.trim() || MIGRATION_INTERNAL_DETAIL.test(message)) return fallback;
  const clean = message.trim();
  if (/^(forbidden|unauthorized|not found|unknown error|failed|error)$/i.test(clean)) return fallback;
  return MIGRATION_NEXT_ACTION.test(clean) ? clean : `${clean} Review the highlighted details and try again.`;
}