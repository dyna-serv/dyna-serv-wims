"use server";

import { randomUUID } from "node:crypto";

// Server Action backing the invitation-acceptance landing page.
//
// Traceability: specs/21-user-profile-and-settings/design.md §4.2
// ("The `21` module owns the accepting side: the UI that an invited user
// lands on to set their initial display name and preferences, confirm their
// password, and complete any required MFA enrollment... `21` does not allow
// the invited user to change their assigned role during the acceptance
// flow") and tasks.md Task 21.10.
//
// DELIBERATE SCOPE NOTE (flag for rbac-rls-reviewer): `02` design.md §8.2's
// "Activation flow" requires the caller to hold `users.activate` (default
// role `administrator`) — that is the ADMIN-triggered path for activating
// SOMEONE ELSE. This action is a narrower, distinct self-service path: an
// authenticated invitee completing initial setup. It does not check
// `users.activate` (an invitee does not hold that capability); instead it
// verifies the caller's server-authenticated identity and mutates only that
// user's own profile. Setup is allowed for `invited` and already-admin-
// activated `active` profiles only when `password_changed_at` is unset.
// `inactive` profiles cannot use this action to reactivate. The conditional
// profile update prevents replays and concurrent completion. Activation
// remains administrator-owned.

import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { displayNameSchema, changePasswordSchema } from "@/lib/user-settings/schemas";
import { getEffectiveSecuritySettings } from "@/app/(authenticated)/settings/security/actions";

export type ActionResult = { ok: true } | { ok: false; error: string };
export type InvitationCompletionResult =
  | { ok: true; status: "invited" | "active"; auditRecorded: boolean }
  | { ok: false; error: string };

/**
 * Persist a browser-established invite session into the SSR cookie jar.
 *
 * Supabase invite/recovery links can deliver their session in the URL
 * fragment. The browser client can consume that fragment, but the following
 * Server Action request may not yet have the same auth cookies. Establishing
 * the session server-side here makes the subsequent onboarding mutation use
 * the normal server-validated session path.
 */
export async function establishInvitationSession(input: {
  accessToken: string;
  refreshToken: string;
}): Promise<ActionResult> {
  if (!input.accessToken || !input.refreshToken) {
    return { ok: false, error: "Your invitation session is incomplete. Open the latest invitation link again." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.setSession({
    access_token: input.accessToken,
    refresh_token: input.refreshToken,
  });
  if (error) {
    return { ok: false, error: "Your invitation link has expired or is invalid. Ask your administrator to resend it." };
  }

  const { data, error: userError } = await supabase.auth.getUser();
  if (userError || !data.user) {
    return { ok: false, error: "Your invitation link has expired or is invalid. Ask your administrator to resend it." };
  }

  return { ok: true };
}

export async function completeInvitationAcceptance(input: {
  displayName: string;
  phone?: string;
  newPassword: string;
  confirmPassword: string;
  accessToken?: string;
  refreshToken?: string;
}): Promise<InvitationCompletionResult> {
  const nameParsed = displayNameSchema.safeParse({ displayName: input.displayName });
  if (!nameParsed.success) {
    return { ok: false, error: nameParsed.error.issues[0]?.message ?? "Invalid display name" };
  }
  const passwordParsed = changePasswordSchema.safeParse(input);
  if (!passwordParsed.success) {
    return { ok: false, error: passwordParsed.error.issues[0]?.message ?? "Invalid password" };
  }

  const securitySettings = await getEffectiveSecuritySettings();
  if (passwordParsed.data.newPassword.length < securitySettings.authRules.passwordMinLength) {
    return { ok: false, error: `Password must be at least ${securitySettings.authRules.passwordMinLength} characters.` };
  }
  if (securitySettings.authRules.requireSpecialChars && !/[\W_]/.test(passwordParsed.data.newPassword)) {
    return { ok: false, error: "Password must include at least one special character." };
  }

  const supabase = await createClient();
  let { data, error } = await supabase.auth.getUser();

  // The invite/recovery session may exist only in the browser client's
  // storage when this Server Action is called. If so, validate the current
  // browser session with Supabase and establish it in the SSR cookie jar
  // before continuing. The identity still comes from Supabase's validated
  // getUser() response, never from a client-supplied user id.
  if ((!data.user || error) && input.accessToken && input.refreshToken) {
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: input.accessToken,
      refresh_token: input.refreshToken,
    });
    if (!sessionError) {
      ({ data, error } = await supabase.auth.getUser());
    }
  }

  if (error || !data.user) {
    return { ok: false, error: "Your invitation link has expired or is invalid. Ask your administrator to resend it." };
  }
  if (!data.user.invited_at) {
    return { ok: false, error: "Your invitation link has expired or is invalid. Ask your administrator to resend it." };
  }

  const admin = createServiceRoleClient();
  const { data: profile, error: profileError } = await admin
    .from("user_profiles")
    .select("id, status, password_changed_at")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.status === "inactive") {
    return { ok: false, error: "This invitation has already been used or is not valid." };
  }

  if (profile.status !== "invited" && profile.status !== "active") {
    return { ok: false, error: "This invitation has already been used or is not valid." };
  }

  if (profile.password_changed_at) {
    return { ok: false, error: "Your account setup is already complete. Sign in or ask your administrator for help." };
  }

  const { error: passwordError } = await supabase.auth.updateUser({
    password: passwordParsed.data.newPassword,
    data: {
      displayName: nameParsed.data.displayName,
      phone: input.phone || undefined,
    },
  });
  if (passwordError) {
    if (passwordError.status === 429) {
      return { ok: false, error: "Too many password attempts. Wait a few minutes, then try again." };
    }
    return { ok: false, error: "Your password could not be saved. Check the requirements above and try again. If the problem continues, ask your administrator for help." };
  }

  const now = new Date().toISOString();
  const { data: completedProfile, error: profileUpdateError } = await admin
    .from("user_profiles")
    .update({
      display_name: nameParsed.data.displayName,
      // Accepting an invite sets the account's first password, so this is
      // where its Settings > Security expiry clock starts (migration 0083).
      password_changed_at: now,
      updated_at: now,
    })
    .eq("id", data.user.id)
    .eq("status", profile.status)
    .is("password_changed_at", null)
    .select("id, status")
    .maybeSingle();
  if (profileUpdateError || !completedProfile) {
    return { ok: false, error: "Your password was updated, but account setup could not be saved. Please try again or contact your administrator." };
  }

  // Record a profile update. Activation and its security event remain owned
  // by the administrator workflow in spec 02.
  let auditRecorded = true;
  try {
    const now = new Date().toISOString();
    const { data: assignments } = await admin
      .from("user_roles")
      .select("role_id")
      .eq("user_id", data.user.id)
      .is("revoked_at", null)
      .lte("valid_from", now)
      .or(`valid_until.is.null,valid_until.gt.${now}`);
    const roleIds = [...new Set((assignments ?? []).map((assignment) => assignment.role_id))];
    let actorRole = "invited_user";
    if (roleIds.length) {
      const { data: roleRows } = await admin
        .from("roles")
        .select("key")
        .in("id", roleIds)
        .eq("is_active", true);
      actorRole = roleRows?.[0]?.key ?? actorRole;
    }
    const { error: auditError } = await admin.from("audit_log").insert({
      actor_user_id: data.user.id,
      actor_role: actorRole,
      action: "profile_updated",
      audit_module: "rbac_admin",
      audit_severity: "info",
      entity_type: "user_profiles",
      entity_id: data.user.id,
      diff_data: {
        displayName: nameParsed.data.displayName,
        phone: input.phone || "—",
      },
      correlation_id: randomUUID(),
    });
    if (auditError) {
      auditRecorded = false;
      console.error("[auth-invite] profile audit insert failed", { code: auditError.code ?? "unknown" });
    }
  } catch {
    // The profile is already saved; keep the confirmed setup result truthful
    // and record the audit failure for operational follow-up.
    auditRecorded = false;
    console.error("[auth-invite] profile audit insert failed");
  }

  return { ok: true, status: completedProfile.status, auditRecorded };
}
