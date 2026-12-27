import type { PickListReviewType } from "./pick-list-review";

export type PickListReviewOutcome = "approved" | "rejected";
export type PickListReviewProjection = "for_picking" | "for_dispatch" | "rejected" | "needs_revision" | null;

/** Status projection applied atomically with a supervisor decision. */
export function pickListStatusAfterReview(
  type: PickListReviewType,
  outcome: PickListReviewOutcome,
): PickListReviewProjection {
  if (type === "pick_list_initial_review") {
    return outcome === "approved" ? "for_picking" : "rejected";
  }
  return outcome === "approved" ? "for_dispatch" : "needs_revision";
}
