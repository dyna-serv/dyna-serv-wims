// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeToggle } from "../ThemeToggle";

const mockPreferences = vi.hoisted(() => ({
  current: { theme: "light", reducedMotion: false },
  saving: false,
  save: vi.fn(),
}));
vi.mock("@/lib/user-settings/preferences", () => ({
  useUserPreferences: () => ({
    preferences: mockPreferences.current,
    saving: mockPreferences.saving,
    savePreferences: mockPreferences.save,
  }),
}));

function renderToggle() { return render(<ThemeToggle />); }

describe("ThemeToggle", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as Document & { startViewTransition?: unknown }).startViewTransition;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.dataset.theme = "light";
    mockPreferences.current = { theme: "light", reducedMotion: false };
    mockPreferences.saving = false;
    mockPreferences.save.mockImplementation(async (preferences) => ({ ok: true, preferences, revision: 2 }));
  });

  it("uses an accessible action label, applies the theme and saves the account preference", async () => {
    const user = userEvent.setup();
    renderToggle();

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    await waitFor(() => expect(mockPreferences.save).toHaveBeenCalledWith(expect.objectContaining({ theme: "dark" })));
  });

  it("restores the current appearance and announces a failed save", async () => {
    mockPreferences.save.mockResolvedValue({ ok: false, error: "Preferences could not be saved. Try again." });
    const user = userEvent.setup();
    renderToggle();

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(await screen.findByText("Preferences could not be saved. Try again.")).toHaveAttribute("role", "status");
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
    expect(screen.getByRole("button", { name: "Switch to dark mode" })).toBeInTheDocument();
  });

  it("animates by default even when the browser requests reduced motion", async () => {
    const transition = vi.fn((update: () => void) => {
      update();
      return { finished: Promise.resolve() };
    });
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: transition });
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const user = userEvent.setup();
    renderToggle();

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(transition).toHaveBeenCalledOnce();
    await waitFor(() => expect(mockPreferences.save).toHaveBeenCalled());
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("skips the theme animation when Reduced Motion is enabled in account settings", async () => {
    mockPreferences.current = { theme: "light", reducedMotion: true };
    const transition = vi.fn((update: () => void) => {
      update();
      return { finished: Promise.resolve() };
    });
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: transition });
    const user = userEvent.setup();
    renderToggle();

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(transition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
