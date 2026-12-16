"use server";

import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

const emailSchema = z.string().trim().email("Enter an email address in the correct format.");
const RECOVERY_REQUEST_ERROR = "We couldn’t send a recovery link right now. Try again shortly, or ask your administrator for help.";

function recoveryRedirectUrl(): string | null {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  const baseUrl = configuredUrl || (process.env.NODE_ENV === "development" ? "http://localhost:3000" : null);
  if (!baseUrl) return null;

  try {
    const origin = new URL(baseUrl).origin;
    const callback = new URL("/auth/callback", origin);
    callback.searchParams.set("next", "/password-recovery");
    return callback.toString();
  } catch {
    return null;
  }
}

export async function requestPasswordRecovery(input: { email: string }): Promise<
  | { ok: true }
  | { ok: false; error: string; field?: "email" }
> {
  const parsed = emailSchema.safeParse(input.email);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid email address.", field: "email" };
  }

  const redirectTo = recoveryRedirectUrl();
  if (!redirectTo) return { ok: false, error: RECOVERY_REQUEST_ERROR };

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo });
    if (!error) return { ok: true };
    if (error.status === 429) {
      return { ok: false, error: "Too many recovery requests. Wait a few minutes, then try again." };
    }
    return { ok: false, error: RECOVERY_REQUEST_ERROR };
  } catch {
    return { ok: false, error: RECOVERY_REQUEST_ERROR };
  }
}
