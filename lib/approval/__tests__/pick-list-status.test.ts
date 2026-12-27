import { describe, expect, it } from "vitest";
import { pickListStatusAfterReview } from "../pick-list-status";

describe("pick-list supervisor status projection", () => {
  it("opens physical picking after approval and archives an initial rejection", () => {
    expect(pickListStatusAfterReview("pick_list_initial_review", "approved")).toBe("for_picking");
    expect(pickListStatusAfterReview("pick_list_initial_review", "rejected")).toBe("rejected");
  });

  it("routes to Dispatch only after second approval and returns rejected work for correction", () => {
    expect(pickListStatusAfterReview("pick_list_dispatch_review", "approved")).toBe("for_dispatch");
    expect(pickListStatusAfterReview("pick_list_dispatch_review", "rejected")).toBe("needs_revision");
  });
});
