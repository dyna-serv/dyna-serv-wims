"use client";

import { useRef, useState } from "react";
import {
  Camera,
  Shield,
  Smartphone,
  QrCode,
  LogOut,
  History,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Upload,
  User,
  BadgeAlert,
  Clock,
  MapPin,
  Wifi,
} from "@/components/ui/icons";
import type { OwnProfile } from "@/app/(authenticated)/profile/actions";
import { updateProfileDetails, disconnectCurrentDevice } from "@/app/(authenticated)/profile/actions";
import { EffectivePermissionsModal } from "./EffectivePermissionsModal";
import { PhoneInputField } from "@/components/global/PhoneInputField";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tooltip } from "@/components/ui/Tooltip";

export function AccountTab({ profile }: { profile: OwnProfile }) {
  const { formatTime } = useFormatSettings();
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [phone, setPhone] = useState(profile.phone);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(profile.avatarUrl);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [permissionsModalOpen, setPermissionsModalOpen] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setSaveStatus(null);

    const res = await updateProfileDetails({
      displayName,
      phone,
      employeeId: profile.employeeId,
      avatarUrl: profile.avatarUrl || undefined,
      avatarFile,
    });

    setIsSaving(false);
    if (res.ok) {
      setAvatarFile(null);
      setSaveStatus({ type: "success", message: "Profile details updated." });
    } else {
      setSaveStatus({ type: "error", message: res.error || "Failed to update profile." });
    }
  }

  function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    setAvatarError(null);
    if (file) {
      if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
        setAvatarError("Choose a JPG, PNG, or WebP photo.");
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        setAvatarError("Choose a photo that is 2 MB or smaller.");
        return;
      }
      setSaveStatus(null);
      setAvatarFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setAvatarPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  }

  async function handleDisconnect() {
    if (confirm("Disconnect this BYOD device and log out of the active shift session?")) {
      setIsDisconnecting(true);
      await disconnectCurrentDevice();
      window.location.href = "/login";
    }
  }

  return (
    <div className="space-y-8">
      {/* ── 1. Personal Identity & Credentials ─────────────────── */}
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 pb-6 border-b border-border">
          {/* Avatar Upload / Capture */}
          <div className="flex shrink-0 flex-col items-center gap-2">
            <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border-2 border-border bg-background text-text-primary shadow-xs">
              {avatarPreview ? (
                <img src={avatarPreview} alt={displayName} className="h-full w-full object-cover" />
              ) : (
                <span className="font-heading text-2xl font-bold text-brand-navy">
                  {displayName.substring(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              leftIcon={<Camera className="h-5 w-5" aria-hidden="true" />}
              onClick={() => avatarInput.current?.click()}
              disabled={isSaving}
            >
              Change photo
            </Button>
            <input
              ref={avatarInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Choose profile photo"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <p className="text-center font-body text-body-sm text-text-secondary">
              JPG, PNG or WebP, up to 2 MB.
            </p>
            {avatarFile && (
              <p role="status" className="text-center font-body text-body-sm text-text-secondary">
                Photo selected. Save identity changes to upload it.
              </p>
            )}
            {avatarError && (
              <p role="alert" className="text-center font-body text-body-sm text-error">
                {avatarError}
              </p>
            )}
          </div>

          {/* Quick Header Info */}
          <div className="space-y-1 text-center sm:text-left flex-1">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
              <h3 className="font-heading text-subgroup-title font-bold text-text-primary">{profile.displayName}</h3>
              <span className="rounded-md bg-brand-navy/10 px-2 py-0.5 font-mono text-body-sm font-bold text-brand-navy border border-brand-navy/20">
                {profile.employeeId}
              </span>
              <span className="rounded-full bg-success/5 px-2 py-0.5 font-label text-body-sm font-bold text-status-success-strong border border-success/25 flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-success/50" />
                Active Badge
              </span>
            </div>
            <p className="font-body text-body-sm text-text-secondary">{profile.email || "No email registered"}</p>
            <p className="font-body text-body-sm text-text-secondary">
              Avatar and ID badge are synchronized across floor scanning stations.
            </p>
          </div>
        </div>

        {/* Form Inputs Grid */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            id="account-display-name"
            label="Full Legal Name"
            required
            type="text"
            data-testid="display-name-input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            sizeVariant="floor"
            surface="floor"
          />

          <Input
            id="account-employee-id"
            label="Employee ID Badge (Read-Only)"
            type="text"
            readOnly
            disabled
            value={profile.employeeId}
            sizeVariant="floor"
            surface="floor"
          />

          <Input
            id="account-email"
            label="Email"
            type="email"
            readOnly
            disabled
            value={profile.email ?? "—"}
            sizeVariant="floor"
            surface="floor"
          />

          <div>
            <label htmlFor="account-contact" className="block font-label text-body-sm font-bold text-text-primary mb-1">
              Contact Phone Number
            </label>
            <PhoneInputField
              id="account-contact"
              aria-label="Contact phone number"
              data-testid="contact-phone-input"
              value={phone}
              onChange={(val) => setPhone(val)}
              placeholder="e.g. 917 123 4567"
            />
          </div>
        </div>

        {saveStatus && (
          <div
            role={saveStatus.type === "success" ? "status" : "alert"}
            className={`flex items-center gap-2 rounded-xl p-3 text-body-sm font-medium border ${
              saveStatus.type === "success"
                ? "bg-success/5 text-status-success-strong border-success/25"
                : "bg-error/5 text-error border-error/25"
            }`}
          >
            {saveStatus.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-error" />
            )}
            <span>{saveStatus.message}</span>
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            data-testid="save-display-name"
            variant="primary"
            size="sm"
            className="profile-compact-action font-bold tracking-wide uppercase"
            disabled={isSaving}
          >
            {isSaving ? "Saving..." : "Save Identity Changes"}
          </Button>
        </div>
      </form>

      {/* ── 2. Assigned System Roles & Effective Permissions ────── */}
      <section className="rounded-2xl border border-border/80 bg-background p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <h4 className="font-heading text-subgroup-title text-text-primary flex items-center gap-2">
              <Shield className="h-4 w-4 text-brand-navy" />
              Assigned Dynamic Roles &amp; Badges
            </h4>
            <p className="mt-0.5 font-body text-body-sm text-text-secondary">
              Active roles determine what warehouse operations and financial tiers you can access.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="profile-compact-action"
            onClick={() => setPermissionsModalOpen(true)}
          >
            <ExternalLink className="h-3.5 w-3.5 text-text-secondary" />
            View Effective Permissions
          </Button>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {profile.roles.map((role) => (
            <span
              key={role.key}
              className="inline-flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-1.5 font-label text-body-sm font-bold text-primary"
            >
              <span className="h-2 w-2 rounded-full bg-current" />
              {role.name}
            </span>
          ))}
        </div>
      </section>

      {/* ── 3. BYOD Device & Active Session Card ───────────────── */}
      <section className="rounded-2xl border border-border/80 bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h4 className="font-heading text-subgroup-title text-text-primary flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-primary" />
              BYOD Device &amp; Active Shift Session
            </h4>
            <p className="mt-0.5 font-body text-body-sm text-text-secondary">
              Hardware device fingerprinting and floor shift bindings for physical scan attribution.
            </p>
          </div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="profile-compact-action"
            onClick={handleDisconnect}
            disabled={isDisconnecting}
          >
            <LogOut className="h-3.5 w-3.5" />
            {isDisconnecting ? "Disconnecting..." : "Disconnect Device"}
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-body-sm">
          <div className="rounded-xl border border-border bg-background p-3 space-y-1">
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block font-mono">
              Session Device Alias
            </span>
            <p className="font-heading font-semibold text-text-primary flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-text-secondary" />
              {profile.session.deviceAlias}
            </p>
            <Tooltip content={profile.session.browserUserAgent}>
              <p tabIndex={0} className="truncate font-mono text-body-sm text-text-secondary focus-visible:outline-hidden">
                {profile.session.browserUserAgent}
              </p>
            </Tooltip>
          </div>

          <div className="rounded-xl border border-border bg-background p-3 space-y-1">
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block font-mono">
              Ephemeral Session UUID
            </span>
            <p className="font-mono font-bold text-brand-navy text-body-sm">
              {profile.session.sessionId}
            </p>
            <p className="font-body text-body-sm text-text-secondary flex items-center gap-1">
              <Wifi className="h-3 w-3 text-success" />
              {profile.session.ipAddress}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-background p-3 space-y-1 sm:col-span-2">
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block font-mono">
              Current Shift &amp; Zone Binding
            </span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-success" />
                <span className="font-heading font-bold text-text-primary">
                  {profile.session.shiftBinding}
                </span>
              </div>
              <span className="font-mono text-body-sm text-text-secondary">
                Logged in today at {profile.session.loginTime}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ── 4. My Personal Activity Log (Self-Service Audit) ────── */}
      <section className="min-w-0 rounded-2xl border border-border/80 bg-surface p-3 sm:p-5 space-y-4">
        <div className="flex min-w-0 flex-col gap-2 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h4 className="flex min-w-0 items-start gap-2 break-words font-heading text-base text-text-primary sm:text-subgroup-title">
              <History className="h-4 w-4 text-text-primary" />
              My Personal Activity Log (Self-Service Audit)
            </h4>
            <p className="mt-0.5 font-body text-body-sm text-text-secondary">
              Recent physical floor scans, intakes, picks, and system actions bound to your account.
            </p>
          </div>
          <span className="w-fit shrink-0 rounded-full bg-background px-2 py-0.5 font-mono text-xs font-bold text-text-secondary sm:text-body-sm">
            {profile.recentActivity.length} recent
          </span>
        </div>

        {profile.recentActivity.length === 0 ? (
          <p className="py-6 text-center text-body-sm text-text-secondary font-body">
            No personal activity records logged yet. Your physical floor scans, intakes, and profile changes will appear here.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {profile.recentActivity.map((act) => (
              <div key={act.id} className="flex min-w-0 flex-col gap-1 py-3 text-body-sm first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="break-words font-heading font-bold text-text-primary">
                      {act.action}
                    </span>
                    {act.entityId && (
                      <span className="max-w-full break-all rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-xs font-bold text-primary sm:text-body-sm">
                        {act.entityId}
                      </span>
                    )}
                  </div>
                  <p className="font-body text-text-secondary text-body-sm line-clamp-1">
                    {act.details}
                  </p>
                </div>
                <span className="mt-0.5 shrink-0 self-end font-mono text-xs text-text-secondary sm:self-auto sm:text-body-sm">
                  {formatTime(act.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Effective Permissions Dialog */}
      <EffectivePermissionsModal
        isOpen={permissionsModalOpen}
        onClose={() => setPermissionsModalOpen(false)}
        permissions={profile.effectivePermissions}
        userRoles={profile.roles}
      />
    </div>
  );
}
