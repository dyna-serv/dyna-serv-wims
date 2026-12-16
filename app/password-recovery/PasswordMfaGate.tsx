"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

type MfaState =
  | { kind: "ready" }
  | { kind: "challenge"; factors: Array<{ id: string; label: string; type: "totp" | "phone" }> }
  | { kind: "unsupported" };

export function PasswordMfaGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MfaState | null>(null);
  const [factor, setFactor] = useState("");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setError("");
    setState(null);
    try {
      const response = await fetch("/api/auth/password-recovery/mfa", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const result: MfaState = await response.json();
      if (result.kind === "challenge" && Array.isArray(result.factors) && result.factors.length) {
        setFactor(result.factors[0].id);
      } else if (result.kind !== "ready" && result.kind !== "unsupported") {
        throw new Error();
      }
      setState(result);
    } catch { setError("MFA status is unavailable. Try again or contact your administrator."); }
  }

  useEffect(() => { void load(); }, []);

  const selected = state?.kind === "challenge" ? state.factors.find((item) => item.id === factor) : undefined;

  async function sendCode() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password-recovery/mfa", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "send", factorId: factor }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.challengeId !== "string") {
        setError(result.error ?? "The code could not be sent. Try again."); return;
      }
      setChallengeId(result.challengeId);
      setCode("");
    } catch { setError("The code could not be sent. Try again."); }
    finally { setBusy(false); }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password-recovery/mfa", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ factorId: factor, code, challengeId }),
      });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "The code could not be verified. Try again."); return; }
      setCode("");
      await load();
    } catch { setError("The code could not be verified. Try again."); }
    finally { setBusy(false); }
  }

  if (state?.kind === "ready") return <>{children}</>;
  if (state?.kind === "unsupported") return <p role="alert" className="mt-4 rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-sm text-error">Contact your administrator to recover access to your MFA method.</p>;
  if (state?.kind === "challenge") return <form onSubmit={verify} className="mt-4 space-y-3">
    <p className="font-body text-sm leading-6 text-text-secondary">Verify your authenticator before changing your password.</p>
    {error ? <p role="alert" className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-sm text-error">{error}</p> : null}
    <label className="block font-label text-sm font-semibold text-text-primary">Authenticator
      <SearchableSelect value={factor} onChange={(event) => { setFactor(event.target.value); setChallengeId(""); setCode(""); setError(""); }} className="mt-1 block min-h-12 w-full rounded-lg border border-border bg-surface-white px-3 font-body text-base text-text-primary outline-hidden focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/30">
        {state.factors.map((item) => <option key={item.id} value={item.id}>{item.label} ({item.type === "phone" ? "Phone" : "TOTP"})</option>)}
      </SearchableSelect>
    </label>
    {selected?.type === "phone" && <button type="button" disabled={busy} onClick={() => void sendCode()} className="min-h-11 rounded-lg border border-border px-4 font-label font-semibold text-text-primary hover:bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
      {challengeId ? "Send another code" : "Send code"}
    </button>}
    <label className="block font-label text-sm font-semibold text-text-primary">Six-digit code
      <input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required aria-label="Six-digit authenticator code" className="mt-1 block min-h-12 w-full rounded-lg border border-border bg-surface-white px-3 font-body text-base text-text-primary outline-hidden focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/30" />
    </label>
    <button disabled={busy || (selected?.type === "phone" && !challengeId)} className="min-h-12 w-full rounded-lg bg-brand-navy px-4 font-label font-semibold text-surface-white hover:bg-brand-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">{busy ? "Verifying…" : "Verify code"}</button>
    {busy ? <p role="status" className="text-sm text-text-secondary">Working on your authenticator request…</p> : null}
  </form>;
  return error
    ? <div className="mt-4"><p role="alert" className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 font-body text-sm text-error">{error}</p><button type="button" onClick={() => void load()} className="mt-2 min-h-11 font-label font-semibold text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Try again</button></div>
    : <p role="status" className="mt-4 font-body text-sm text-text-secondary">Checking your authenticator status…</p>;
}
