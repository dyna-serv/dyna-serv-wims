export function enrollmentSaveFailure(record: "organization" | "material" | "location"): string {
  return `The ${record} could not be saved. Check your connection and try again.`;
}

export function enrollmentResultMessage(message: string, record: "organization" | "material" | "location"): string {
  if (message === "Forbidden") return `You do not have access to change this ${record}. Return to Data Management.`;
  if (message === "Not found") return `This ${record} is no longer available. Return to Data Management and refresh the list.`;
  if (message === "Conflict") return `This ${record} changed after you opened it. Reload and review the latest details before saving.`;
  return message;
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
