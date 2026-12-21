"use client";

import { X, ShieldCheck, Check, Lock } from "@/components/ui/icons";
import type { PermissionCapability } from "@/app/(authenticated)/profile/actions";
import { Button } from "@/components/ui/Button";

interface EffectivePermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  permissions: PermissionCapability[];
  userRoles: Array<{ key: string; name: string; color?: string }>;
}

export function EffectivePermissionsModal({
  isOpen,
  onClose,
  permissions,
  userRoles,
}: EffectivePermissionsModalProps) {
  if (!isOpen) return null;

  // Group permissions by module
  const grouped = permissions.reduce<Record<string, PermissionCapability[]>>((acc, perm) => {
    acc[perm.module] = acc[perm.module] || [];
    acc[perm.module].push(perm);
    return acc;
  }, {});

  const modules = Object.keys(grouped);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/50 animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-surface shadow-2xl border border-border">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-background px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div data-icon-tile className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-navy text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-body-md font-bold text-text-primary">
                My Effective Platform Permissions
              </h3>
              <p className="font-body text-body-sm text-text-secondary">
                Authorized capabilities calculated additively from your assigned roles.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close effective permissions"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Body */}
        <div className="max-h-[65vh] overflow-y-auto p-6 space-y-6">
          {/* Active Roles Summary */}
          <div>
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block mb-2 font-label">
              Active Assigned Roles
            </span>
            <div className="flex flex-wrap gap-2">
              {userRoles.map((role) => (
                <span
                  key={role.key}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-body-sm font-bold border ${role.color || "bg-background text-text-primary border-border"}`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {role.name}
                </span>
              ))}
            </div>
          </div>

          {/* Module-by-Module Capabilities */}
          <div>
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block mb-3 font-label">
              Authorized Capabilities Matrix ({permissions.length} total grants)
            </span>

            {modules.length === 0 ? (
              <div className="rounded-xl border border-border p-6 text-center">
                <Lock className="mx-auto mb-2 h-6 w-6 text-text-secondary" />
                <p className="font-heading text-body-sm font-bold text-text-primary">Standard Floor View Access</p>
                <p className="mt-0.5 text-body-sm text-text-secondary">
                  You have essential floor scanning, receiving intake, and picking permissions.
                </p>
              </div>
            ) : (
              <div className="grid gap-3">
                {modules.map((modName) => (
                  <div
                    key={modName}
                    className="rounded-xl border border-border/80 bg-background/50 p-4"
                  >
                    <h4 className="font-heading text-eyebrow uppercase text-brand-navy mb-2 flex items-center justify-between">
                      <span>{modName}</span>
                      <span className="text-body-sm font-normal text-text-secondary lowercase">
                        {grouped[modName].length} capabilities
                      </span>
                    </h4>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {grouped[modName].map((perm, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2 rounded-lg bg-surface p-2 border border-border text-body-sm"
                        >
                          <Check className="h-4 w-4 shrink-0 text-success mt-0.5" />
                          <div>
                            <span className="font-mono font-bold text-text-primary uppercase">
                              {perm.action}
                            </span>
                            <span className="text-text-secondary mx-1">·</span>
                            <span className="font-mono text-text-secondary">{perm.resource}</span>
                            <p className="text-body-sm text-text-secondary mt-0.5">
                              {perm.description}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border bg-background px-6 py-3">
          <span className="text-body-sm text-text-secondary font-body">
            Permissions are managed by your System Administrator.
          </span>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
