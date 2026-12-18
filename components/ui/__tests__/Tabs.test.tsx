// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TabList, TabTrigger, Tabs } from "@/components/ui/Tabs";

describe("Tabs", () => {
  it("uses a flat, square-ended underline for the active tab", () => {
    render(
      <Tabs defaultValue="receive">
        <TabList>
          <TabTrigger value="receive">Receive</TabTrigger>
          <TabTrigger value="ledger">Incoming Ledger</TabTrigger>
        </TabList>
      </Tabs>,
    );

    const activeTab = screen.getByRole("tab", { name: "Receive" });
    expect(activeTab).toHaveAttribute("aria-selected", "true");
    expect(activeTab).toHaveClass("rounded-none", "border-b-2");
    expect(activeTab).not.toHaveClass("rounded-lg", "rounded-xl", "bg-white");
  });
});
