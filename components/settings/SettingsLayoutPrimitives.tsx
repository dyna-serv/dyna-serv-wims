// Shared structure for every Settings tab, so the area reads as one system.
//
// Addresses specs/00-steering/settings-page-audit-2026-12-11.md findings:
//   X1 — one token system (components/ui primitives) instead of raw slate
//        markup in General/Security and tokens in Team
//   X2 — a real page > section > group heading scale; only Security had an h1
//   X3 — section accents carry meaning (neutral by default) rather than six
//        unrelated decorative colors
//   X4 — no type below the approved scale (`body-sm` is the floor, 14px)
//
// Hierarchy, top to bottom:
//   SettingsPageHeader   h1 + one-line purpose          (once per tab)
//   SettingsSection      h2 + description, in a Card    (major grouping)
//   SettingsGroup        h3 + optional hint             (within a section)
//
// BoardUI adoption slice 6 (2026-12-11): the three levels this file defined
// for Settings alone were generalised into `components/ui/PageHeadings.tsx`,
// so the rest of the app shares them instead of running a second hierarchy.
// These wrappers keep their names and their Settings-specific layout (the
// Card, the accent, the description) and delegate the heading itself. The
// scale is now the app's scale; this is where it is arranged, not defined.

import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { GroupHeading, PageHeading, SectionHeading } from "@/components/ui/PageHeadings";
import { Text } from "@/components/ui/Typography";
import { Tooltip } from "@/components/ui/Tooltip";
import { Info } from "@/components/ui/icons";

export function SettingsPageHeader({
  title,
  description,
  actions,
  surface = "office",
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  surface?: "office" | "floor";
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <PageHeading>{title}</PageHeading>
        <Text size={surface === "floor" ? "md" : "sm"} variant="secondary" className="mt-1 max-w-2xl">
          {description}
        </Text>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function SettingsSection({
  id,
  testId,
  title,
  description,
  icon,
  actions,
  surface = "office",
  children,
}: {
  id?: string;
  testId?: string;
  title: string;
  description?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  surface?: "office" | "floor";
  children: ReactNode;
}) {
  return (
    <Card
      role={id ? "region" : undefined}
      aria-labelledby={id ? `${id}-heading` : undefined}
      data-testid={testId}
      surface={surface}
      padding={surface === "floor" ? "sm" : "md"}
      className="!rounded-xl space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="flex min-w-0 items-start gap-3">
          {icon ? (
            // Neutral by default: the accent marks "this is a section", it does
            // not encode severity or category.
            <span
              aria-hidden="true"
              className={`flex shrink-0 items-center justify-center rounded-lg bg-background text-heading ${surface === "floor" ? "h-12 w-12" : "h-10 w-10"}`}
            >
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <SectionHeading id={id ? `${id}-heading` : undefined}>{title}</SectionHeading>
            {description ? (
              <Text size={surface === "floor" ? "md" : "sm"} variant="secondary" className="mt-1">
                {description}
              </Text>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </Card>
  );
}

export function SettingsGroup({
  title,
  hint,
  surface = "office",
  children,
}: {
  title: string;
  hint?: string;
  surface?: "office" | "floor";
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <GroupHeading>{title}</GroupHeading>
        {hint ? (
          <Text size={surface === "floor" ? "md" : "sm"} variant="secondary" className="mt-0.5">
            {hint}
          </Text>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Even two-column field grid used by every settings section. */
export function SettingsFieldGrid({
  children,
  surface = "office",
}: {
  children: ReactNode;
  surface?: "office" | "floor";
}) {
  return <div className={`grid gap-5 ${surface === "office" ? "sm:grid-cols-2" : ""}`}>{children}</div>;
}

/**
 * Marks a control whose value is stored but not yet acted on by any runtime
 * code. Being explicit is better than a switch that silently does nothing —
 * the audit found nine of those.
 */
export function InertSettingNote({ children }: { children: ReactNode }) {
  return (
    <Text size="sm" variant="secondary" className="mt-1">
      {children}
    </Text>
  );
}

/** Consistent, keyboard-accessible progressive help for settings controls. */
export function SettingsFieldTooltip({ label, content }: { label: string; content: string }) {
  return (
    <Tooltip content={content}>
      <button
        type="button"
        aria-label={`Help for ${label}`}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-background hover:text-primary active:scale-[0.97] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Info className="size-5" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
