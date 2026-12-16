"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthBrand } from "@/components/auth/AuthBrand";
import { safeInternalPath } from "@/lib/auth/safe-internal-path";
import { PasswordField } from "@/components/auth/PasswordField";
import { signInAction } from "./actions";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "pending" | "success"; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const setup = params.get("setup");
    if (setup === "pending") setNotice({ kind: "pending", message: "Your setup details were saved. An administrator must activate your access before you can sign in." });
    else if (setup === "active") setNotice({ kind: "success", message: "Your account setup is complete. Sign in to continue." });

    const queryError = params.get("error_description") || params.get("error");
    if (queryError) setError("This account link could not be opened. Ask your administrator for a new invitation or request a new password reset.");

    const code = params.get("code");
    if (code) {
      const callback = new URL("/auth/callback", window.location.origin);
      callback.searchParams.set("code", code);
      callback.searchParams.set("next", params.get("type") === "recovery" ? "/password-recovery" : "/accept-invite");
      window.location.replace(`${callback.pathname}${callback.search}`);
      return;
    }

    const tokenHash = params.get("token_hash");
    const tokenType = params.get("type");
    if (tokenHash && (tokenType === "invite" || tokenType === "recovery")) {
      const callback = new URL("/auth/callback", window.location.origin);
      callback.search = params.toString();
      callback.searchParams.set("next", tokenType === "recovery" ? "/password-recovery" : "/accept-invite");
      window.location.replace(`${callback.pathname}${callback.search}`);
      return;
    }

    const hash = window.location.hash;
    if (hash && (hash.includes("type=invite") || hash.includes("type=recovery") || hash.includes("access_token"))) {
      const type = new URLSearchParams(hash.slice(1)).get("type");
      window.location.replace(`${type === "recovery" ? "/password-recovery" : "/accept-invite"}${hash}`);
      return;
    }

    // Keep valid existing invite-session routing. The server still decides authorization.
    try {
      const supabase = createClient();
      void supabase.auth.getSession().then(({ data: { session } }) => {
        if (!session?.user) return;
        void supabase.from("user_profiles").select("status, password_changed_at").eq("id", session.user.id).maybeSingle().then(({ data: profile }) => {
          if (profile?.status === "invited" && !profile.password_changed_at) window.location.replace("/accept-invite");
        });
      });
    } catch {
      // Sign-in remains available if the browser session check is unavailable.
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const nextErrors: { email?: string; password?: string } = {};
    if (!email.trim()) nextErrors.email = "Enter your email address.";
    else if (!emailRef.current?.validity.valid) nextErrors.email = "Enter an email address in the correct format.";
    if (!password) nextErrors.password = "Enter your password.";
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      if (nextErrors.email) emailRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }

    setPending(true);
    try {
      const result = await signInAction({ email, password });
      if (!result.ok) {
        setError(result.error);
        setPending(false);
        return;
      }
      window.location.replace(safeInternalPath(new URLSearchParams(window.location.search).get("next")));
    } catch {
      setError("Sign-in is unavailable right now. Try again shortly.");
      setPending(false);
    }
  }

  return (
    <main data-surface="office" className="flex min-h-screen items-center justify-center bg-background px-4 py-8 sm:px-6">
      <section aria-labelledby="login-title" className="w-full max-w-4xl rounded-3xl border border-border bg-surface-white p-6 shadow-[0_18px_45px_rgba(15,39,104,0.10)] sm:p-[clamp(40px,4.8vh,72px)]">
        <AuthBrand variant="featured" />
        <header className="mb-[clamp(24px,2.8vh,42px)] text-center">
          <h1 id="login-title" className="font-heading text-[clamp(36px,3.2vh,48px)] font-semibold leading-tight text-heading">Welcome</h1>
          <p className="mt-2 font-body text-[clamp(18px,2vh,28px)] leading-7 text-text-secondary sm:mt-3 sm:leading-9">Sign in to access warehouse operations.</p>
        </header>

        <div className="mx-auto w-full max-w-3xl">
          {notice ? <p role="status" className={`mb-5 rounded-lg border px-4 py-3 font-body text-base leading-6 text-text-primary ${notice.kind === "pending" ? "border-status-pending/40 bg-status-pending/10" : "border-status-available/40 bg-status-available/10"}`}>{notice.message}</p> : null}
          {error ? <p role="alert" className="mb-5 rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-base leading-6 text-error">{error}</p> : null}

          <form onSubmit={handleSubmit} noValidate aria-busy={pending} className="space-y-[clamp(24px,2.2vh,34px)]">
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="font-label text-[clamp(18px,1.7vh,24px)] font-semibold text-text-primary">Email <span aria-hidden="true">*</span></label>
              <input ref={emailRef} id="login-email" name="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(event) => { setEmail(event.target.value); setFieldErrors((current) => ({ ...current, email: undefined })); }} aria-invalid={Boolean(fieldErrors.email) || undefined} aria-describedby={fieldErrors.email ? "login-email-error" : undefined} className="h-[clamp(64px,6.4vh,96px)] w-full rounded-xl border border-border bg-surface-white px-4 font-body text-[clamp(18px,1.8vh,24px)] text-on-surface outline-hidden focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/30" />
              {fieldErrors.email ? <p id="login-email-error" className="font-body text-base text-error">{fieldErrors.email}</p> : null}
            </div>

            <div className="space-y-2">
              <PasswordField size="large" inputRef={passwordRef} id="login-password" label="Password" value={password} onChange={(value) => { setPassword(value); setFieldErrors((current) => ({ ...current, password: undefined })); }} autoComplete="current-password" error={fieldErrors.password} />
              <div className="flex min-h-11 items-center justify-end">
                <a href="/password-recovery" className="inline-flex min-h-11 items-center font-label text-[clamp(16px,1.4vh,20px)] font-semibold text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Forgot password?</a>
              </div>
            </div>

            <button type="submit" disabled={pending} className="inline-flex min-h-[clamp(64px,6.4vh,96px)] w-full items-center justify-center rounded-xl bg-brand-navy px-4 font-label text-[clamp(18px,2vh,28px)] font-bold uppercase tracking-[0.06em] text-surface-white transition hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60">
              {pending ? "Signing in…" : "Sign in"}
            </button>
            {pending ? <p role="status" className="text-center font-body text-base text-text-secondary">Checking your sign-in details.</p> : null}
          </form>

          <p className="mt-[clamp(24px,2.6vh,40px)] border-t border-border pt-[clamp(16px,2vh,30px)] text-center font-body text-[clamp(16px,1.5vh,22px)] leading-7 text-text-secondary">Authorized personnel only. Ask your administrator for an invitation if you need access.</p>
        </div>
      </section>
    </main>
  );
}
