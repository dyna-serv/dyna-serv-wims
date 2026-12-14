"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { OwnProfile } from "@/app/(authenticated)/profile/actions";
import type { PasswordExpiryStatus } from "@/lib/user-settings/password-expiry";
import { changePassword } from "@/app/(authenticated)/profile/actions";
import { changePasswordSchema } from "@/lib/user-settings/schemas";
import { createClient } from "@/lib/supabase/client";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { KeyRound, ShieldCheck, Smartphone, CheckCircle2, AlertCircle, QrCode, Lock, Check } from "@/components/ui/icons";

/**
 * Surfaces the Settings > Security "Password Expiry Interval" policy to the
 * person who can act on it. Renders nothing when the policy is off ("Never
 * Expire"), when this account has no recorded password change (migration
 * 0083's NULL case), or when the credential is comfortably inside the window.
 */
function PasswordExpiryNotice({ status }: { status?: PasswordExpiryStatus }) {
  if (!status || (!status.expired && !status.expiringSoon)) return null;

  const expired = status.expired;
  const days = status.daysRemaining ?? 0;

  return (
    <div
      role={expired ? "alert" : "status"}
      data-testid="password-expiry-notice"
      className={`flex items-start gap-3 rounded-lg border p-4 ${
        expired
          ? "border-status-held/30 bg-status-held/5"
          : "border-status-pending/30 bg-status-pending/5"
      }`}
    >
      <AlertCircle
        className={`mt-0.5 h-5 w-5 shrink-0 ${expired ? "text-status-held" : "text-status-pending"}`}
      />
      <div className="min-w-0">
        <p className="font-heading text-body-md font-bold text-heading">
          {expired ? "Your password has expired" : "Your password expires soon"}
        </p>
        <p className="mt-1 font-body text-body-sm text-text-primary">
          {expired
            ? "Set a new password below to stay within your warehouse's password policy."
            : `Set a new password below within ${days} day${days === 1 ? "" : "s"} to stay within your warehouse's password policy.`}
        </p>
      </div>
    </div>
  );
}

function ChangePasswordForm() {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const parsed = changePasswordSchema.safeParse({ newPassword, confirmPassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid password");
      return;
    }

    setStatus("saving");
    const result = await changePassword(parsed.data);
    if (!result.ok) {
      setError(result.error);
      setStatus("idle");
      return;
    }
    setStatus("saved");
    setNewPassword("");
    setConfirmPassword("");
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <h3 className="font-heading text-subgroup-title text-text-primary flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-brand-navy" />
          Change Password
        </h3>
        <p className="mt-0.5 font-body text-body-sm text-text-secondary">
          Must be at least 8 characters. Ensure passwords contain mixed casing and numbers.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Input
            id="new-password"
            label="New Password"
            surface="floor"
            sizeVariant="floor"
            data-testid="new-password-input"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
              setStatus("idle");
            }}
            placeholder="Enter new password"
          />
        </div>

        <div>
          <Input
            id="confirm-password"
            label="Confirm New Password"
            surface="floor"
            sizeVariant="floor"
            data-testid="confirm-password-input"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              setStatus("idle");
            }}
            placeholder="Confirm new password"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl bg-error/5 p-3 text-body-sm font-medium text-error border border-error/25">
          <AlertCircle className="h-4 w-4 shrink-0 text-error" />
          <span>{error}</span>
        </div>
      )}
      {status === "saved" && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-success/5 p-3 text-body-sm font-medium text-status-success-strong border border-success/25">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
          <span>Password updated.</span>
        </div>
      )}

      <div className="flex justify-end pt-1">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          surface="floor"
          disabled={status === "saving"}
          data-testid="save-password"
        >
          <KeyRound className="h-4 w-4" />
          {status === "saving" ? "Updating..." : "Update Password"}
        </Button>
      </div>
    </form>
  );
}

interface MfaFactor {
  id: string;
  status: string;
}

function MfaSection({ mfaRequiredByPolicy }: { mfaRequiredByPolicy: boolean }) {
  const [factors, setFactors] = useState<MfaFactor[]>([]);
  const [enrolling, setEnrolling] = useState(false);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.mfa.listFactors().then(({ data }) => {
      if (data) {
        setFactors(data.totp.map((f) => ({ id: f.id, status: f.status })));
      }
    });
  }, [verified]);

  async function handleEnroll() {
    setError(null);
    setEnrolling(true);
    const supabase = createClient();
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: "totp",
    });
    setEnrolling(false);
    if (enrollError) {
      setError(enrollError.message);
      return;
    }
    setFactorId(data.id);
    setQrCode(data.totp.qr_code);
  }

  async function handleVerify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!factorId) return;
    setError(null);
    const supabase = createClient();
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId,
      code,
    });
    if (verifyError) {
      setError(verifyError.message);
      return;
    }
    setVerified(true);
    setQrCode(null);
    setFactorId(null);
    setCode("");
  }

  async function handleRemove(id: string) {
    setError(null);
    const supabase = createClient();
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (unenrollError) {
      setError(unenrollError.message);
      return;
    }
    setFactors((prev) => prev.filter((f) => f.id !== id));
  }

  return (
    <div className="border-t border-border pt-6 space-y-4">
      <div>
        <h3 className="font-heading text-subgroup-title text-text-primary flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-success" />
          Two-Factor Authentication (2FA)
        </h3>
        <p className="mt-0.5 font-body text-body-sm text-text-secondary">
          Enhance account protection with time-based one-time passwords (TOTP Authenticator app).
        </p>
      </div>

      {factors.length > 0 && (
        <ul className="space-y-2">
          {factors.map((factor) => (
            <li
              key={factor.id}
              className="flex items-center justify-between rounded-xl border border-border bg-background p-3 text-body-sm"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-success" />
                <span className="font-heading font-bold text-text-primary">
                  Authenticator App
                </span>
                <span className="rounded-md bg-success/10 px-1.5 py-0.5 font-mono text-body-sm font-bold text-status-success-strong">
                  {factor.status.toUpperCase()}
                </span>
              </div>
              {!mfaRequiredByPolicy && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRemove(factor.id)}
                  className="text-error hover:bg-error/5"
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {factors.length === 0 && !qrCode && (
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={handleEnroll}
          disabled={enrolling}
          data-testid="mfa-enroll"
        >
          <ShieldCheck className="h-4 w-4 text-success" />
          {enrolling ? "Starting..." : "Set Up Two-Factor Authentication"}
        </Button>
      )}

      {qrCode && (
        <form onSubmit={handleVerify} className="space-y-4 rounded-xl border border-border bg-background p-4 max-w-md">
          <div className="flex items-center gap-2 text-body-sm font-bold text-text-primary font-heading">
            <QrCode className="h-4 w-4 text-brand-navy" />
            Scan QR Code in Authenticator App
          </div>
          <div className="p-2 bg-surface rounded-lg border border-border inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrCode} alt="Scan with your authenticator app" className="h-36 w-36" />
          </div>
          <div>
            <Input
              id="mfa-code"
              label="Enter the 6-digit code"
              surface="floor"
              sizeVariant="floor"
              data-testid="mfa-code-input"
              type="text"
              inputMode="numeric"
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            surface="floor"
            data-testid="mfa-verify"
            fullWidth
          >
            <Check className="h-4 w-4" />
            Verify and Enable
          </Button>
        </form>
      )}

      {verified && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-success/5 p-3 text-body-sm font-medium text-status-success-strong border border-success/25">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
          <span>Two-factor authentication is on.</span>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl bg-error/5 p-3 text-body-sm font-medium text-error border border-error/25">
          <AlertCircle className="h-4 w-4 shrink-0 text-error" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

function ActiveSessionsList({ profile }: { profile: OwnProfile }) {
  return (
    <div className="border-t border-border pt-6 space-y-3">
      <div>
        <h3 className="font-heading text-subgroup-title text-text-primary flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-primary" />
          Active Device Session
        </h3>
        <p className="mt-0.5 font-body text-body-sm text-text-secondary">
          Current authenticated client and floor hardware binding status.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-4 text-body-sm">
        <div className="space-y-0.5">
          <span className="font-heading font-bold text-text-primary block">
            This Device — Current Session
          </span>
          <p className="font-mono text-body-sm text-text-secondary">
            Last sign-in: {profile.lastSignInAt ? new Date(profile.lastSignInAt).toLocaleString() : "Active Now"}
          </p>
        </div>
        <span className="rounded-full bg-success/5 px-2.5 py-0.5 font-mono text-body-sm font-bold text-status-success-strong border border-success/25 flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-success/50" />
          CONNECTED
        </span>
      </div>
    </div>
  );
}

export function SecurityTab({
  profile,
  mfaRequiredByPolicy = false,
  passwordExpiry,
}: {
  profile: OwnProfile;
  mfaRequiredByPolicy?: boolean;
  passwordExpiry?: PasswordExpiryStatus;
}) {
  return (
    <div className="space-y-6">
      <PasswordExpiryNotice status={passwordExpiry} />
      <ChangePasswordForm />
      <MfaSection mfaRequiredByPolicy={mfaRequiredByPolicy} />
      <ActiveSessionsList profile={profile} />
    </div>
  );
}
