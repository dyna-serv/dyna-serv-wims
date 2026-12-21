// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardGridLoadBoundary } from "../CustomizableDashboard";

function BrokenEditorChunk(): never {
  throw new Error("Editor chunk failed to load");
}

describe("DashboardGridLoadBoundary", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps Edit Mode available when the grid editor fails to load", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <DashboardGridLoadBoundary fallback={<div>Responsive card editor</div>}>
        <BrokenEditorChunk />
      </DashboardGridLoadBoundary>,
    );

    expect(screen.getByText("Responsive card editor")).toBeInTheDocument();
  });
});
