import { describe, expect, it } from "vitest";
import { buildAssistantSystemInstructions } from "../chat-instructions";

function build(evidence: unknown) {
  return buildAssistantSystemInstructions({
    persona: "floor worker",
    pageContext: "receiving",
    workModeLabel: "Inventory & Receiving Helper",
    workModeInstructions: "Keep answers concise.",
    evidence,
  });
}

describe("assistant system instructions", () => {
  it("preserves work mode while separating planned, recorded, and committed outcomes", () => {
    const prompt = build({ wrr: "example" });

    expect(prompt).toContain("Selected work focus: Inventory & Receiving Helper");
    expect(prompt).toContain("Expected quantities describe planned or declared amounts");
    expect(prompt).toContain("Pick-list quantities describe recorded allocations and do not prove dispatch or delivery");
    expect(prompt).toContain("Location maxCbmCapacity is a configured limit");
    expect(prompt).toContain("Access is the additive union of active roles");
    expect(prompt).toContain("authorized evidence below was not truncated");
  });

  it("tells the model when evidence is cut to the prompt limit", () => {
    const prompt = build({ note: "x".repeat(25_000) });

    expect(prompt).toContain("authorized evidence below was truncated to fit the prompt");
    expect(prompt).toContain("x".repeat(23_000));
    expect(prompt).not.toContain("x".repeat(24_000));
  });
});
