// Authenticated route-group layout — the actual integration point wiring
// AuthenticatedShellBoundary + ShellNavigation into the real Next.js app,
// per specs/05-ui-shell-and-navigation/design.md §4/§7.
//
// This is intentionally minimal: it hands AuthenticatedShellBoundary (a
// Client Component) a resolver whose `getContext` is the
// `resolveShellAuthorization` Server Action (./actions.ts) — the one
// function shape Next.js can serialize across the Server->Client boundary.
// See ./actions.ts for the known 02-rbac-roles backend seam gap
// (`loadAuthorizationRecord` has no real query yet).
import type { ReactNode } from "react";
import "react-grid-layout/css/styles.css";
import { AuthenticatedShellBoundary } from "@/components/global/AuthenticatedShellBoundary";
import { ShellChrome } from "@/components/global/ShellChrome";
import { UserPreferencesProvider } from "@/lib/user-settings/preferences";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { ScannerSettingsProvider } from "@/components/barcode/ScannerSettingsProvider";
import { FormatSettingsProvider } from "@/components/global/FormatSettingsProvider";
import { SessionIdleGuard } from "@/components/global/SessionIdleGuard";
import { getShellSettings } from "@/lib/user-settings/shell-settings";
import { PageRoot } from "@/components/ui/Page";
import { MobileTableEnhancer } from "@/components/ui/MobileTableEnhancer";
import { OfflineRuntime } from "@/lib/offline/provider";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Resolve the session during the server render. Unauthenticated visitors are
  // intercepted at the edge in middleware.ts; AuthenticatedShellBoundary safely
  // handles any boundary edge cases on the client without throwing render-breaking
  // Server Component redirect exceptions.
  const resolver = await createPageResolver();
  // One narrow, request-cached query for everything the shell needs, instead
  // of two full settings-row reads per navigation (audit findings X7, G9).
  const [shellSettings, initialResolution] = await Promise.all([
    getShellSettings(),
    resolver.getContext(),
  ]);

  return (
    <UserPreferencesProvider>
      <ScannerSettingsProvider settings={shellSettings.scanner}>
        <FormatSettingsProvider
          preferences={shellSettings.format}
        >
        <MobileTableEnhancer />
        <SessionIdleGuard
          mobileIdleTimeoutMinutes={shellSettings.sessionConfig.mobileIdleTimeoutMinutes}
          desktopIdleTimeoutMinutes={shellSettings.sessionConfig.desktopIdleTimeoutMinutes}
        >
          <AuthenticatedShellBoundary initialResolution={initialResolution}>
            <OfflineRuntime
              currentUserId={initialResolution.kind === "authorized" ? initialResolution.context.userId : null}
            >
              <ShellChrome>
                <PageRoot>{children}</PageRoot>
              </ShellChrome>
            </OfflineRuntime>
          </AuthenticatedShellBoundary>
        </SessionIdleGuard>
        </FormatSettingsProvider>
      </ScannerSettingsProvider>
    </UserPreferencesProvider>
  );
}
