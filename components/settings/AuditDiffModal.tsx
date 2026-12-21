"use client";

import { X, GitCommit, FileCode, Check } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import type { SystemAuditEvent } from "@/app/(authenticated)/settings/security/actions";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

interface AuditDiffModalProps {
  event: SystemAuditEvent | null;
  onClose: () => void;
}

export function AuditDiffModal({ event, onClose }: AuditDiffModalProps) {
  const { formatDateTime } = useFormatSettings();

  if (!event) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/50 animate-in fade-in duration-150">
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-surface shadow-2xl border border-border flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-background px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div data-icon-tile className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-navy text-white">
              <FileCode className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-heading text-body-md font-bold text-text-primary">{event.action}</h3>
                <span className="rounded bg-background px-1.5 py-0.2 font-mono text-body-sm font-bold text-text-secondary uppercase">
                  {event.module}
                </span>
              </div>
              <p className="font-body text-body-sm text-text-secondary">
                Actor: <strong className="text-text-primary">{event.actor}</strong> · {formatDateTime(event.timestamp)}
              </p>
            </div>
          </div>
          <Tooltip content="Close audit details">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close audit details"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </Button>
          </Tooltip>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-body-sm">
          <div>
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block font-mono mb-1">
              Event Target &amp; Description
            </span>
            <p className="font-body text-text-primary bg-background p-3 rounded-xl border border-border/80">
              {event.rawDetails}
            </p>
          </div>

          <div>
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block font-mono mb-1">
              Device &amp; Network Context
            </span>
            <p className="font-mono text-text-secondary bg-background p-2.5 rounded-lg border border-border">
              {event.deviceContext}
            </p>
          </div>

          {/* Delta / Changes Diff */}
          <div>
            <span className="text-body-sm font-bold uppercase tracking-wider text-text-secondary block font-mono mb-2">
              State Mutation Delta (Before vs. After)
            </span>

            {event.changesDelta ? (
              <div className="space-y-2">
                {Object.entries(event.changesDelta).map(([field, delta]) => (
                  <div key={field} className="rounded-xl border border-border overflow-hidden text-body-sm">
                    <div className="bg-background px-3 py-1.5 font-mono font-bold text-text-primary border-b border-border">
                      Field: {field}
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-border bg-background">
                      <div className="p-3">
                        <span className="font-mono text-body-sm font-bold text-error uppercase block mb-1">
                          - Before Mutation
                        </span>
                        <pre className="font-mono text-body-sm text-text-primary whitespace-pre-wrap">
                          {typeof delta.before === "object" ? JSON.stringify(delta.before, null, 2) : String(delta.before ?? "null")}
                        </pre>
                      </div>
                      <div className="p-3 bg-success/5/40">
                        <span className="font-mono text-body-sm font-bold text-status-success-strong uppercase block mb-1">
                          + After Mutation
                        </span>
                        <pre className="font-mono text-body-sm text-status-success-strong whitespace-pre-wrap">
                          {typeof delta.after === "object" ? JSON.stringify(delta.after, null, 2) : String(delta.after ?? "null")}
                        </pre>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-text-secondary italic">No state mutation delta recorded for this event.</p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-border bg-background px-6 py-3 flex justify-end">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onClose}
          >
            Close Viewer
          </Button>
        </div>
      </div>
    </div>
  );
}
