// Preferences tab — <DarkModeToggle>, <DensityToggle>.
//
// Traceability: specs/21-user-profile-and-settings/design.md §1.1 and
// tasks.md Task 21.4. Must be rendered inside a <UserPreferencesProvider>
// (see ProfileContainer.tsx) — see lib/user-settings/preferences.tsx's
// header comment for the localStorage-only persistence seam gap.

"use client";

import { Switch } from "@/components/ui/Switch";
import { useUserPreferences } from "@/lib/user-settings/preferences";
import { Moon, LayoutGrid } from "@/components/ui/icons";

function ToggleRow({
  icon: Icon,
  iconBg,
  label,
  description,
  checked,
  onChange,
  testId,
}: {
  icon: typeof Moon;
  iconBg: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testId: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-border bg-background transition-colors hover:bg-background">
      <div className="flex items-start gap-3">
        <div className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 mt-0.5 ${iconBg}`}>
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <span className="font-heading text-body-sm font-bold text-text-primary block">{label}</span>
          <p id={`${testId}-description`} className="font-body text-body-sm text-text-secondary mt-0.5">{description}</p>
        </div>
      </div>
      
      <Switch
        aria-label={label}
        aria-describedby={`${testId}-description`}
        data-testid={testId}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

export function PreferencesTab() {
  const { preferences, setDarkMode, setDensity } = useUserPreferences();

  return (
    <div className="space-y-3">
      <ToggleRow
        icon={Moon}
        iconBg="bg-background text-primary border border-border"
        label="Dark Mode"
        description="Use a darker, high-contrast color palette across the application."
        checked={preferences.darkMode}
        onChange={setDarkMode}
        testId="dark-mode-toggle"
      />
      <ToggleRow
        icon={LayoutGrid}
        iconBg="bg-primary/5 text-primary border border-primary/20"
        label="Compact Table Density"
        description="Reduce row padding in master inventory, orders, and receiving data tables."
        checked={preferences.density === "compact"}
        onChange={(checked) => setDensity(checked ? "compact" : "standard")}
        testId="density-toggle"
      />
    </div>
  );
}
