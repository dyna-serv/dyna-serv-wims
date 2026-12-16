// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { EnrollmentSavedNotice } from "../EnrollmentSavedNotice";
import { toast } from "@/components/ui/boardui/Toast";

vi.mock("@/components/ui/boardui/Toast", () => ({
  toast: { success: vi.fn() },
}));

describe("EnrollmentSavedNotice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/master-data/parties/123?notice=updated&view=details");
  });

  it("shows a confirmed outcome once and removes the notice from the URL", () => {
    const { rerender } = render(<EnrollmentSavedNotice notice="updated" record="Organization" />);
    expect(toast.success).toHaveBeenCalledWith("Organization updated.");
    expect(window.location.search).toBe("?view=details");
    rerender(<EnrollmentSavedNotice notice="updated" record="Organization" />);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("shows deactivation feedback and ignores unknown notices", () => {
    const { rerender } = render(<EnrollmentSavedNotice notice="unknown" record="Location" />);
    expect(toast.success).not.toHaveBeenCalled();
    rerender(<EnrollmentSavedNotice notice="deactivated" record="Location" />);
    expect(toast.success).toHaveBeenCalledWith("Location deactivated.");
  });
});
