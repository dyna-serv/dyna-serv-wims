"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { Moon, Sun } from "@/components/ui/icons";
import { useUserPreferences } from "@/lib/user-settings/preferences";
import { Tooltip } from "@/components/ui/Tooltip";

type ThemeTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

type ThemePreferenceContext = {
  preferences: Record<string, unknown> & { reducedMotion?: boolean };
  saving?: boolean;
  savePreferences?: (preferences: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  setDarkMode?: (darkMode: boolean) => void;
};

function useThemePreferenceContext(): ThemePreferenceContext {
  try {
    return useUserPreferences() as unknown as ThemePreferenceContext;
  } catch {
    return { preferences: { reducedMotion: false } };
  }
}

export function ThemeToggle({ floor = false }: { floor?: boolean }) {
  const preferenceContext = useThemePreferenceContext();
  const [isDark, setIsDark] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.dataset.theme === "dark");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  const { preferences, saving = false, savePreferences, setDarkMode } = preferenceContext;
  const nextTheme = isDark ? "light" : "dark";
  const label = `Switch to ${nextTheme} mode`;

  async function toggleTheme(event: MouseEvent<HTMLButtonElement>) {
    if (saving) return;
    const root = document.documentElement;
    const previousTheme = isDark ? "dark" : "light";
    const targetTheme = nextTheme;
    const updateTheme = () => {
      root.dataset.theme = targetTheme;
    };
    const viewDocument = document as ThemeTransitionDocument;
    const rect = event.currentTarget.getBoundingClientRect();
    root.style.setProperty("--theme-origin-x", `${rect.left + rect.width / 2}px`);
    root.style.setProperty("--theme-origin-y", `${rect.top + rect.height / 2}px`);

    if (preferences.reducedMotion !== true && viewDocument.startViewTransition) {
      void viewDocument.startViewTransition(updateTheme).finished.catch(() => {});
    } else {
      updateTheme();
    }
    setIsDark(targetTheme === "dark");
    setSaveError("");

    if (savePreferences) {
      const result = await savePreferences({ ...preferences, theme: targetTheme });
      if (!result.ok) {
        root.dataset.theme = previousTheme;
        setIsDark(previousTheme === "dark");
        setSaveError(result.error ?? "Preferences could not be saved. Try again.");
      }
    } else {
      setDarkMode?.(targetTheme === "dark");
    }
  }

  return (
    <>
      <Tooltip content={label}>
        <button
          type="button"
          data-testid="theme-toggle"
          aria-label={label}
          aria-busy={saving}
          disabled={saving}
          onClick={toggleTheme}
          className={`group flex shrink-0 items-center justify-center border border-border/80 bg-surface text-text-secondary shadow-xs transition-[color,background-color,border-color,box-shadow,transform] duration-200 hover:border-primary/40 hover:bg-primary/8 hover:text-primary hover:shadow-elevation-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-offset-0 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-70 ${floor ? "h-14 w-14 rounded-2xl" : "h-11 w-11 rounded-xl"}`}
        >
          <span className="sr-only">Appearance</span>
          {isDark ? (
            <Sun aria-hidden="true" className="size-[18px] transition-transform duration-300 group-hover:rotate-45" />
          ) : (
            <Moon aria-hidden="true" className="size-[18px] transition-transform duration-300 group-hover:-rotate-12" />
          )}
        </button>
      </Tooltip>
      <span role="status" aria-live="polite" className="sr-only">{saveError}</span>
    </>
  );
}
