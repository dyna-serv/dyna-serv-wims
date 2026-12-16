"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { PasswordMfaGate } from "./PasswordMfaGate";
import { PasswordField } from "@/components/auth/PasswordField";
import { PasswordRequirements } from "@/components/auth/PasswordRequirements";
import { getPublicPasswordRules } from "@/app/auth/actions";
import { requestPasswordRecovery } from "./actions";

export function PasswordRecoveryForm() {
  const [sessionState, setSessionState] = useState<"loading" | "ready" | "request">("loading");
  const [linkExpired, setLinkExpired] = useState(false);
  const [requestEmail, setRequestEmail] = useState("");
  const [requestError, setRequestError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [requestPending, setRequestPending] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function establishSession() {
      try {
        const supabase = createClient();
        const params = new URLSearchParams(window.location.search);
        const tokenType = params.get("type");
        if (tokenType === "invite") {
          window.location.replace(`/accept-invite${window.location.search}${window.location.hash}`);
          return;
        }
        const code = params.get("code");
        if (code) {
          const callback = new URL("/auth/callback", window.location.origin);
          callback.searchParams.set("code", code);
          callback.searchParams.set("next", "/password-recovery");
          window.location.replace(`${callback.pathname}${callback.search}`);
          return;
        }
        const tokenHash = params.get("token_hash");
        if (tokenHash && tokenType === "recovery") {
          const callback = new URL("/auth/callback", window.location.origin);
          callback.search = params.toString();
          callback.searchParams.set("next", "/password-recovery");
          window.location.replace(`${callback.pathname}${callback.search}`);
          return;
        }
        if (params.has("error") || params.has("error_description")) {
          if (active) { setLinkExpired(true); setSessionState("request"); }
          return;
        }
        const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        if (fragment.get("type") === "invite") {
          window.location.replace(`/accept-invite${window.location.hash}`);
          return;
        }
        const accessToken = fragment.get("access_token");
        const refreshToken = fragment.get("refresh_token");
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          window.history.replaceState(null, "", "/password-recovery");
          if (error) throw error;
        }
        const { data, error } = await supabase.auth.getUser();
        if (active) setSessionState(!error && data.user ? "ready" : "request");
      } catch {
        if (active) setSessionState("request");
      }
    }
    void establishSession();
    return () => { active = false; };
  }, []);
  const [success, setSuccess] = useState(false);
  const [revoked, setRevoked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [passwordRules, setPasswordRules] = useState<{ minLength: number; requireSpecialChars: boolean } | null>(null);
  const [passwordRulesChecked, setPasswordRulesChecked] = useState(false);
  const newPasswordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void getPublicPasswordRules().then((rules) => {
      if (active) setPasswordRules(rules);
    }).catch(() => {
      // Recovery submission continues to use authoritative server validation.
    }).finally(() => {
      if (active) setPasswordRulesChecked(true);
    });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    setFieldError("");
    setConfirmError("");
    if (!newPassword) {
      setFieldError("Enter a new password.");
      newPasswordRef.current?.focus();
      return;
    }
    if (!confirmPassword) {
      setConfirmError("Confirm your new password.");
      confirmPasswordRef.current?.focus();
      return;
    }
    if (newPassword !== confirmPassword) {
      setConfirmError("Passwords do not match. Re-enter your password.");
      confirmPasswordRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password-recovery", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ newPassword: data.get("newPassword"), confirmPassword: data.get("confirmPassword") }),
      });
      const result = await response.json();
      if (!response.ok) {
        const message = result.error ?? "Could not change your password. Try again.";
        if (/password.*characters|password.*special|password policy/i.test(message)) {
          setFieldError(message);
          newPasswordRef.current?.focus();
        }
        else if (/passwords?.*match/i.test(message)) {
          setConfirmError(message);
          confirmPasswordRef.current?.focus();
        }
        else setError(message);
        return;
      }
      setRevoked(result.sessionRevoked);
      setSuccess(true);
    } catch { setError("Could not change your password. Try again."); }
    finally { setBusy(false); }
  }

  async function requestRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequestError("");
    setEmailError("");
    const trimmed = requestEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError("Enter an email address in the correct format.");
      emailRef.current?.focus();
      return;
    }
    setRequestPending(true);
    try {
      const result = await requestPasswordRecovery({ email: trimmed });
      if (result.ok) setRequestSent(true);
      else if (result.field === "email") { setEmailError(result.error); emailRef.current?.focus(); }
      else setRequestError(result.error);
    } catch {
      setRequestError("We couldn’t send a recovery link right now. Try again shortly, or ask your administrator for help.");
    } finally { setRequestPending(false); }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password-recovery", { method: "DELETE" });
      if (!response.ok) { setError("Could not sign out. Try again."); return; }
      window.location.assign("/login");
    } catch { setError("Could not sign out. Try again."); }
    finally { setBusy(false); }
  }

  if (sessionState === "loading") return <p role="status" className="font-body text-base text-text-primary">Checking your recovery session…</p>;
  if (sessionState === "request") return <section aria-labelledby="recovery-title" className="w-full max-w-md rounded-xl border border-border bg-surface-white p-6 text-text-primary shadow-sm sm:p-8">
    <h1 id="recovery-title" className="font-heading text-headline-lg font-semibold text-heading">Reset your password</h1>
    {requestSent ? <p role="status" className="mt-3 font-body text-base leading-6">If an account matches this email, a recovery link will be sent. Check your inbox and spam folder. If it doesn’t arrive, ask your administrator for help.</p> : <>
      <p className="mt-3 font-body text-base leading-6 text-text-secondary">Enter your work email and we’ll send a recovery link if an account matches it.</p>
      {linkExpired ? <p role="status" className="mt-3 font-body text-sm leading-5 text-text-secondary">That recovery link is unavailable or expired. You can request a new one below.</p> : null}
      <form onSubmit={requestRecovery} noValidate aria-busy={requestPending} className="mt-6 space-y-4">
        {requestError ? <p role="alert" className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-sm text-error">{requestError}</p> : null}
        <div>
          <label htmlFor="recovery-email" className="mb-2 block font-label font-semibold text-text-primary">Email</label>
          <input ref={emailRef} id="recovery-email" name="email" type="email" autoComplete="email" inputMode="email" required value={requestEmail} onChange={(event) => { setRequestEmail(event.target.value); setEmailError(""); }} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "recovery-email-error" : undefined} className="min-h-12 w-full rounded-lg border border-border bg-surface-white px-4 font-body text-base text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
          {emailError ? <p id="recovery-email-error" className="mt-2 font-body text-sm text-error">{emailError}</p> : null}
        </div>
        <button disabled={requestPending} className="min-h-12 w-full rounded-lg bg-brand-navy px-4 font-label text-base font-semibold text-surface-white hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60">{requestPending ? "Sending link…" : "Send recovery link"}</button>
        {requestPending ? <p role="status" className="text-center font-body text-sm text-text-secondary">Requesting a recovery link.</p> : null}
      </form>
    </>}
    <p className="mt-6 border-t border-border pt-4 font-body text-sm text-text-secondary"><a href="/login" className="font-semibold text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Return to sign in</a></p>
  </section>;

  return <section aria-labelledby="recovery-title" className="w-full max-w-md rounded-xl border border-border bg-surface-white p-6 text-text-primary shadow-sm sm:p-8">
    <h1 id="recovery-title" className="font-heading text-headline-lg font-semibold text-heading">{success ? "Password changed" : "Change your password"}</h1>
    {success ? <>
      <p role="status" className="mt-3 font-body text-base leading-6">{revoked ? "Your password was changed. Sign in with your new password to continue." : "Your password was changed, but other sessions could not be signed out. Sign in again, then contact your administrator if you need help securing another session."}</p>
      <button type="button" onClick={signOut} disabled={busy} className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-navy px-4 font-label font-semibold text-surface-white hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60">{busy ? "Signing out…" : "Continue to sign in"}</button>
    </> : <>
      <p className="mt-2 font-body text-base leading-6 text-text-secondary">Choose a new password that meets your organization’s security requirements.</p>
      <PasswordMfaGate>
      <form onSubmit={submit} noValidate aria-busy={busy} className="mt-5 space-y-5">
        {error ? <p role="alert" className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-sm text-error">{error}</p> : null}
        <div>
          <PasswordField inputRef={newPasswordRef} id="recovery-new-password" name="newPassword" label="New password" value={newPassword} onChange={(value) => { setNewPassword(value); setFieldError(""); }} autoComplete="new-password" error={fieldError || undefined} describedBy="recovery-password-help" />
          <div id="recovery-password-help" className="mt-2"><PasswordRequirements rules={passwordRules} password={newPassword} checked={passwordRulesChecked} /></div>
        </div>
        <PasswordField inputRef={confirmPasswordRef} id="recovery-confirm-password" name="confirmPassword" label="Confirm password" value={confirmPassword} onChange={(value) => { setConfirmPassword(value); setConfirmError(""); }} autoComplete="new-password" error={confirmError || undefined} />
        <button disabled={busy} className="min-h-12 w-full rounded-lg bg-brand-navy px-4 font-label text-base font-semibold text-surface-white hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60">{busy ? "Saving password…" : "Change password"}</button>
        {busy ? <p role="status" className="text-center font-body text-sm text-text-secondary">Updating your password.</p> : null}
      </form>
      </PasswordMfaGate>
      <button type="button" disabled={busy} onClick={signOut} className="mt-3 min-h-11 w-full rounded-lg border border-border px-4 font-label font-semibold text-text-primary hover:bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">Sign out</button>
    </>}
    {error && success && <p role="alert" className="mt-3 font-body text-sm text-error">{error}</p>}
    {!success ? <p className="mt-6 border-t border-border pt-4 font-body text-sm text-text-secondary"><a href="/login" className="font-semibold text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Return to sign in</a></p> : null}
  </section>;
}
