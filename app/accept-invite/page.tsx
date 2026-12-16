"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { PhoneInputField } from "@/components/global/PhoneInputField";
import { AuthBrand } from "@/components/auth/AuthBrand";
import { PasswordField } from "@/components/auth/PasswordField";
import { PasswordRequirements } from "@/components/auth/PasswordRequirements";
import { getPublicPasswordRules } from "@/app/auth/actions";
import { completeInvitationAcceptance, establishInvitationSession } from "./actions";
import { createClient } from "@/lib/supabase/client";

export default function AcceptInvitePage() {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ displayName?: string; password?: string; confirmPassword?: string }>({});
  const [pending, setPending] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [completed, setCompleted] = useState<"pending" | "active" | null>(null);
  const [auditWarning, setAuditWarning] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [passwordRules, setPasswordRules] = useState<{ minLength: number; requireSpecialChars: boolean } | null>(null);
  const [passwordRulesChecked, setPasswordRulesChecked] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    async function establishInviteSession() {
      try {
        const params = new URLSearchParams(window.location.search);
        if (process.env.NODE_ENV !== "production" && params.get("preview") === "1") {
          setPreviewMode(true);
          setDisplayName("Preview Operator");
          setAuthenticated(true);
          return;
        }

        if (params.get("error_description") || params.get("error")) {
          throw new Error("The invitation link could not be opened.");
        }
        const code = params.get("code");
        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        }
        const tokenHash = params.get("token_hash");
        const tokenType = params.get("type");
        if (tokenType === "recovery") {
          window.location.replace(`/password-recovery${window.location.search}${window.location.hash}`);
          return;
        }
        if (tokenHash && (tokenType === "invite" || tokenType === "recovery")) {
          const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tokenType });
          if (verifyError) throw verifyError;
        }

        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");
        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (sessionError) throw sessionError;
        }

        const { data, error: userError } = await supabase.auth.getUser();
        if (!userError && !data.user) {
          if (active) setError("Open the invitation link from your email to set up your account. If it has expired, ask your administrator to resend it.");
          return;
        }
        if (userError || !data.user) throw userError ?? new Error("No invitation session found.");
        if (!active) return;

        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData.session) {
          const result = await establishInvitationSession({
            accessToken: sessionData.session.access_token,
            refreshToken: sessionData.session.refresh_token,
          });
          if (!result.ok) throw new Error(result.error);
        }

        const metadata = data.user.user_metadata;
        const name = metadata?.displayName || metadata?.display_name || metadata?.full_name || "";
        if (name) setDisplayName(name);
        setEmail(data.user.email ?? "");
        setAuthenticated(true);
        window.history.replaceState(null, "", "/accept-invite");
      } catch {
        if (active) setError("The invitation link could not be opened. Open the link from your email again, or ask your administrator to resend it.");
      } finally {
        if (active) setLoadingInitial(false);
      }
    }
    void establishInviteSession();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void getPublicPasswordRules().then((rules) => {
      if (active) setPasswordRules(rules);
    }).catch(() => {
      // The submit action remains authoritative if guidance cannot load.
    }).finally(() => {
      if (active) setPasswordRulesChecked(true);
    });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const nextErrors: { displayName?: string; password?: string; confirmPassword?: string } = {};
    if (!displayName.trim()) nextErrors.displayName = "Enter your full name.";
    if (!newPassword) nextErrors.password = "Enter a new password.";
    if (!confirmPassword) nextErrors.confirmPassword = "Confirm your new password.";
    else if (newPassword !== confirmPassword) nextErrors.confirmPassword = "Passwords do not match. Re-enter your password.";
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      if (nextErrors.displayName) nameRef.current?.focus();
      else if (nextErrors.password) passwordRef.current?.focus();
      else confirmationRef.current?.focus();
      return;
    }
    if (loadingInitial || !authenticated) {
      setError("Your invitation is still being checked. Open the link from your invitation email again if this message remains.");
      return;
    }
    if (previewMode) {
      setCompleted("pending");
      return;
    }

    setPending(true);
    try {
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth.getSession();
      const result = await completeInvitationAcceptance({
        displayName,
        phone,
        newPassword,
        confirmPassword,
        accessToken: sessionData.session?.access_token,
        refreshToken: sessionData.session?.refresh_token,
      });
      if (!result.ok) {
        const message = result.error;
        if (/password.*characters|password.*special|password policy/i.test(message)) setFieldErrors({ password: message });
        else if (/display name|full name/i.test(message)) setFieldErrors({ displayName: message });
        else setError(message);
        return;
      }
      // The server action confirms whether admin activation is already complete.
      const state = "status" in result && result.status === "active" ? "active" : "pending";
      setCompleted(state);
      setAuditWarning("auditRecorded" in result && !result.auditRecorded);
      if (!previewMode) {
        try {
          const { error: signOutError } = await supabase.auth.signOut();
          if (signOutError) setError("Your setup was saved, but this invitation session could not be closed. Select Go to sign in, then use your new password.");
        } catch {
          setError("Your setup was saved, but this invitation session could not be closed. Select Go to sign in, then use your new password.");
        }
      }
    } catch {
      setError("Account setup could not be completed. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const passwordsMatch = Boolean(confirmPassword && newPassword === confirmPassword);

  return (
    <main data-surface="office" className="min-h-screen bg-background px-4 py-8 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-5xl items-center justify-center py-4">
        <section aria-labelledby="invite-title" className="w-full max-w-lg rounded-xl border border-border bg-surface-white p-6 shadow-sm sm:p-8">
          <AuthBrand />
          <header className="mb-6 text-center">
            <h1 id="invite-title" className="font-heading text-headline-lg font-semibold text-heading">Set up your account</h1>
            <p className="mt-2 font-body text-base leading-6 text-text-secondary">An administrator invited you to use Dyna-Serv WIMS. Add your profile details and choose a password.</p>
          </header>

          {loadingInitial ? <p role="status" className="mb-5 rounded-lg border border-border bg-background px-4 py-3 font-body text-sm text-text-primary">Checking your invitation link…</p> : null}
          {error ? <p role="alert" className="mb-5 rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-sm text-error">{error}</p> : null}
          {previewMode ? <p role="status" className="mb-5 rounded-lg border border-status-pending/40 bg-status-pending/10 px-4 py-3 font-body text-sm text-text-primary">Preview only. This form will not create or change an account.</p> : null}

          {completed ? (
            <div className="space-y-5" aria-live="polite">
              <div role="status" className={`rounded-lg border px-4 py-4 ${auditWarning || completed === "pending" ? "border-status-pending/40 bg-status-pending/10" : "border-status-available/40 bg-status-available/10"}`}>
                <h2 className="font-heading text-base font-semibold text-text-primary">{previewMode ? "Preview complete" : auditWarning ? "Setup saved; confirmation needs follow-up" : completed === "active" ? "Account setup complete" : "Setup details saved"}</h2>
                <p className="mt-2 font-body text-sm leading-6 text-text-primary">{previewMode ? "No account changes were made." : auditWarning ? "Your password and profile details were saved, but we could not record the setup confirmation. Contact your administrator before continuing. You do not need to submit the form again." : completed === "active" ? "Your administrator has activated your access. You can now sign in." : "Your password and profile details were saved. An administrator must activate your access before you can sign in."}</p>
              </div>
              {!previewMode ? <a href={`/login?setup=${completed}`} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-navy px-4 font-label text-base font-semibold text-surface-white hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Return to sign in</a> : null}
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate aria-busy={pending} className="space-y-5">
              {email ? <p className="rounded-lg border border-border bg-background px-4 py-3 font-body text-sm text-text-primary"><span className="font-label font-semibold">Invited email</span><br /><span className="break-all">{email}</span></p> : null}

              <div className="space-y-1.5">
                <label htmlFor="accept-display-name" className="font-label text-sm font-semibold text-text-primary">Full name <span aria-hidden="true">*</span></label>
                <input ref={nameRef} id="accept-display-name" data-testid="accept-display-name-input" type="text" autoComplete="name" required maxLength={120} value={displayName} onChange={(event) => { setDisplayName(event.target.value); setFieldErrors((current) => ({ ...current, displayName: undefined })); }} aria-invalid={Boolean(fieldErrors.displayName) || undefined} aria-describedby={fieldErrors.displayName ? "accept-display-name-error" : "accept-display-name-help"} className="h-12 w-full rounded-lg border border-border bg-surface-white px-3.5 font-body text-base text-on-surface outline-hidden focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/30" />
                {fieldErrors.displayName ? <p id="accept-display-name-error" className="font-body text-sm text-error">{fieldErrors.displayName}</p> : <p id="accept-display-name-help" className="font-body text-sm text-text-secondary">This name appears on operational records and sign-offs.</p>}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="accept-phone" className="font-label text-sm font-semibold text-text-primary">Contact phone <span className="font-body font-normal text-text-secondary">(optional)</span></label>
                <PhoneInputField id="accept-phone" value={phone} onChange={setPhone} placeholder="917 123 4567" className="min-h-12 rounded-lg" inputClassName="h-12 text-base" />
              </div>

              <div className="space-y-5 border-t border-border pt-5">
                <div>
                  <PasswordField inputRef={passwordRef} id="accept-password" testId="accept-password-input" label="New password" value={newPassword} onChange={(value) => { setNewPassword(value); setFieldErrors((current) => ({ ...current, password: undefined })); }} autoComplete="new-password" error={fieldErrors.password} describedBy="accept-password-help" />
                  <div id="accept-password-help" className="mt-2"><PasswordRequirements rules={passwordRules} password={newPassword} checked={passwordRulesChecked} /></div>
                </div>
                <div>
                  <div className="space-y-1.5">
                    <PasswordField inputRef={confirmationRef} id="accept-confirm-password" testId="accept-confirm-password-input" label="Confirm password" value={confirmPassword} onChange={(value) => { setConfirmPassword(value); setFieldErrors((current) => ({ ...current, confirmPassword: undefined })); }} autoComplete="new-password" error={fieldErrors.confirmPassword} describedBy={passwordsMatch ? "accept-password-match" : undefined} />
                    {passwordsMatch ? <p id="accept-password-match" role="status" className="font-body text-sm text-status-success-strong">Passwords match.</p> : null}
                  </div>
                </div>
              </div>

              <button type="submit" data-testid="accept-invite-submit" disabled={loadingInitial || !authenticated || pending || !displayName.trim() || !newPassword || !confirmPassword} className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-brand-navy px-5 font-label text-base font-semibold text-surface-white transition hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60">
                {loadingInitial ? "Checking invitation…" : pending ? "Saving your setup…" : previewMode ? "Preview setup confirmation" : "Save account setup"}
              </button>
              {pending ? <p role="status" className="text-center font-body text-sm text-text-secondary">Saving your profile and password.</p> : null}
            </form>
          )}

          {!completed ? <p className="mt-7 border-t border-border pt-5 font-body text-sm leading-6 text-text-secondary">Your administrator has assigned your access. You cannot change your Organization or role here.</p> : null}
        </section>
      </div>
    </main>
  );
}
