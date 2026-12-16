import { getPasswordMfaState } from "@/lib/auth/password-mfa";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { systemSettings } from "@/lib/db/schema";
import { createClient } from "@/lib/supabase/server";
import { changePasswordSchema } from "@/lib/user-settings/schemas";
import { DEFAULT_SECURITY_SETTINGS } from "@/lib/user-settings/defaults";
import { securitySettingsSchema } from "@/lib/user-settings/settings-schemas";

export async function changeAccountPassword(input: unknown): Promise<{ ok: true; sessionRevoked: boolean } | { ok: false; error: string; requiresMfa?: boolean }> {
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid password." };
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return { ok: false, error: "Sign in again to change your password." };

  const mfa = await getPasswordMfaState(supabase);
  if (mfa.kind === "challenge") return { ok: false, error: "Verify your authenticator before changing your password.", requiresMfa: true };
  if (mfa.kind === "unsupported") return { ok: false, error: "This MFA method requires administrator-assisted recovery." };
  if (mfa.kind !== "ready") return { ok: false, error: "MFA status is unavailable. Try again or contact your administrator." };

  let rules: typeof DEFAULT_SECURITY_SETTINGS.authRules;
  try {
    const [stored] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, "security")).limit(1);
    const policy = stored ? securitySettingsSchema.safeParse(stored.value) : null;
    if (policy && !policy.success) return { ok: false, error: "Password policy is unavailable. Try again or contact your administrator." };
    rules = policy?.success ? policy.data.authRules : DEFAULT_SECURITY_SETTINGS.authRules;
  } catch {
    return { ok: false, error: "Password policy is unavailable. Try again or contact your administrator." };
  }
  if (parsed.data.newPassword.length < rules.passwordMinLength) return { ok: false, error: `Password must be at least ${rules.passwordMinLength} characters.` };
  if (rules.requireSpecialChars && !/[\W_]/.test(parsed.data.newPassword)) return { ok: false, error: "Password must include at least one special character." };

  // The auth.users trigger records the credential change in the same transaction.
  const { error } = await supabase.auth.updateUser({ password: parsed.data.newPassword });
  if (error) {
    if (error.status === 429) return { ok: false, error: "Too many password attempts. Wait a few minutes, then try again." };
    return { ok: false, error: "Your new password could not be saved. Check the requirements above and try again." };
  }

  let sessionRevoked = false;
  try {
    const { error } = await supabase.auth.signOut({ scope: "others" });
    sessionRevoked = !error;
  } catch {
    sessionRevoked = false;
  }
  if (!sessionRevoked) console.error("[password-change] other session revocation failed");
  return { ok: true, sessionRevoked };
}
