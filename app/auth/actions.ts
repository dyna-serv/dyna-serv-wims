"use server";

import { getEffectiveSecuritySettings } from "@/app/(authenticated)/settings/security/actions";

/** Publicly displayable password requirements for invitation and recovery forms. */
export async function getPublicPasswordRules(): Promise<{
  minLength: number;
  requireSpecialChars: boolean;
}> {
  const settings = await getEffectiveSecuritySettings();
  return {
    minLength: settings.authRules.passwordMinLength,
    requireSpecialChars: settings.authRules.requireSpecialChars,
  };
}
