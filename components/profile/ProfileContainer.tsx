// <ProfileContainer> — floor-default stacked-sections personal-profile
// interface: Account / Security / Preferences as one continuous scrollable
// page, not tabs.
//
// Traceability: specs/21-user-profile-and-settings/design.md §1.1's
// component tree and tasks.md Task 21.1 ("Implement the centered
// <ProfileContainer>...").
//
// `/profile` is a "shared" surface (05-ui-shell-and-navigation design.md
// §3.3 — any authenticated user, including floor staff, reaches it, and
// "shared routes use floor-first layout and touch targets as the default...
// When in doubt, a shared route uses floor defaults"). `21`'s own design.md
// §1.1 never declares the `lg`-sidebar-enhancement exception §3.3 requires,
// so this module is now built to floor defaults throughout — solid
// surfaces (no glassmorphism, ui-ux-design-plan.md §6), 56px minimum
// touch targets (§3), `active:` press feedback instead of `hover:` (§9),
// `on-surface` body text (§1.2), and no text below 16px (§2).
//
// Tabs/side-by-side panels are explicitly named as an office-only pattern
// (ui-ux-design-plan.md §3: "Multi-step forms, tabs, and side-by-side
// panels are office patterns... If a flow genuinely needs multiple
// decisions, sequence them as separate full screens, not one dense
// screen"). Account/Security/Preferences read fine as one continuous page
// of clearly separated sections rather than three sequential screens, so
// that's the shape used here. (Amendment 2026-08-08 — see
// specs/21-user-profile-and-settings/design.md §1.1's updated note.)

import type { OwnProfile } from "@/app/(authenticated)/profile/actions";
import type { PasswordExpiryStatus } from "@/lib/user-settings/password-expiry";
import { signOutAction } from "@/app/(authenticated)/actions";
import { AccountTab } from "./AccountTab";
import { SecurityTab } from "./SecurityTab";
import { PreferencesTab } from "./PreferencesTab";
import { User, Sliders, LogOut, Lock, BookOpen } from "@/components/ui/icons";
import { SettingsPageHeader, SettingsSection } from "@/components/settings/SettingsLayoutPrimitives";
import { Button } from "@/components/ui/Button";
import { HelpGuideLibrary } from "./HelpGuideLibrary";
import settingsScope from "@/components/settings/UserSettingsScope.module.css";

export function ProfileContainer({
  profile,
  mfaRequiredByPolicy = false,
  passwordExpiry,
}: {
  profile: OwnProfile;
  mfaRequiredByPolicy?: boolean;
  passwordExpiry?: PasswordExpiryStatus;
}) {
  return (
    <div data-user-settings-surface="floor" className={`${settingsScope.scope} ${settingsScope.floor} mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 sm:p-6`}>
      <SettingsPageHeader
        surface="floor"
        title="My Profile & Identity"
        description="Manage your personal credentials, assigned dynamic roles, BYOD security, and interface preferences."
      />
      <a
        href="#profile-section-help-guide-heading"
        className="inline-flex min-h-14 w-fit items-center gap-2 rounded-xl border border-border bg-surface px-4 font-label text-body-md font-semibold text-text-primary shadow-xs transition-colors hover:bg-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
      >
        <BookOpen className="h-5 w-5 text-primary" aria-hidden="true" />
        Browse Help Guide
      </a>

      {/* Account / Personal Identity Section */}
      <SettingsSection
        surface="floor"
        collapsible
        defaultOpen
        title="Account & Personal Identity"
        description="Personal contact details, employee badge, and assigned floor capabilities."
        icon={<User className="h-5 w-5" aria-hidden="true" />}
        id="profile-section-account"
        testId="profile-section-account"
      >
        <AccountTab profile={profile} />
      </SettingsSection>

      {/* Security & Authentication Section */}
      <SettingsSection
        surface="floor"
        collapsible
        title="Security & Credentials"
        description="Password governance, Two-Factor Authentication (MFA), and active device sessions."
        icon={<Lock className="h-5 w-5" aria-hidden="true" />}
        id="profile-section-security"
        testId="profile-section-security"
      >
        <SecurityTab
          profile={profile}
          mfaRequiredByPolicy={mfaRequiredByPolicy}
          passwordExpiry={passwordExpiry}
        />
      </SettingsSection>

      {/* Application Preferences Section */}
      <SettingsSection
        surface="floor"
        collapsible
        title="Interface & Display Preferences"
        description="Customize appearance, navigation, regional display, tables, notifications, and scanner preferences for your account."
        icon={<Sliders className="h-5 w-5" aria-hidden="true" />}
        id="profile-section-preferences"
        testId="profile-section-preferences"
      >
        <PreferencesTab />
      </SettingsSection>

      {/* Shared guide catalog; the library filters by the resolved session context. */}
      <SettingsSection
        surface="floor"
        title="Help Guide"
        description="Browse page instructions and business terms for workflows available to your account."
        icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
        id="profile-section-help-guide"
        testId="profile-section-help-guide"
      >
        <HelpGuideLibrary />
      </SettingsSection>

      {/* Sign Out Section */}
      <SettingsSection
        surface="floor"
        title="Sign Out"
        description="End active session and disconnect from warehouse floor binding."
        icon={<LogOut className="h-5 w-5" aria-hidden="true" />}
        id="profile-section-sign-out"
        testId="profile-section-sign-out"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <form action={signOutAction}>
            <Button
              type="submit"
              variant="destructive"
              size="floor"
              surface="floor"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </Button>
          </form>
        </div>
      </SettingsSection>
    </div>
  );
}
