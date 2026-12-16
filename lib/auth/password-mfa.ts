import type { SupabaseClient } from "@supabase/supabase-js";

export type PasswordMfaState =
  | { kind: "ready" }
  | { kind: "challenge"; factors: Array<{ id: string; label: string; type: "totp" | "phone" }> }
  | { kind: "unsupported" }
  | { kind: "unavailable" };

// Call after getUser() has validated the session. Factor enrollment is read
// from Auth on every password change, so an unverified factor cannot waive MFA.
export async function getPasswordMfaState(supabase: SupabaseClient): Promise<PasswordMfaState> {
  try {
    const [{ data: factors, error: factorError }, { data: aal, error: aalError }] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (factorError || aalError || !factors || !aal ||
        (aal.currentLevel !== "aal1" && aal.currentLevel !== "aal2")) return { kind: "unavailable" };
    const verified = factors.all.filter((factor) => factor.status === "verified");
    if (verified.length === 0) return { kind: "ready" };
    if (aal.currentLevel === "aal2") return { kind: "ready" };
    const supported = verified.filter((factor) => factor.factor_type === "totp" || factor.factor_type === "phone");
    if (!supported.length) return { kind: "unsupported" };
    return {
      kind: "challenge",
      factors: supported.map((factor, index) => ({
        id: factor.id,
        label: factor.friendly_name || `Authenticator ${index + 1}`,
        type: factor.factor_type as "totp" | "phone",
      })),
    };
  } catch {
    return { kind: "unavailable" };
  }
}
