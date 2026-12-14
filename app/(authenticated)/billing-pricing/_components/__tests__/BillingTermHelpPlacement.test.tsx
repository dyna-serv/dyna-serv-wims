// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BillingOverviewTab } from "../BillingOverviewTab";
import { VmiDailyBalanceLedgerTable } from "../VmiDailyBalanceLedgerTable";
import { StatementOfAccountTab } from "../StatementOfAccountTab";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("../../vmi/periods/_components/PeriodCloseModal", () => ({
  PeriodCloseModal: () => null,
}));

const billingSummary = {
  id: "org-1",
  party: "Example Organization",
  lotsInStorage: 3,
  avgDailyCbm: 12.5,
  ratePerCbm: 0.05,
  subtotal: 18.75,
};

const dailyRow = {
  id: "daily-1",
  ledgerDate: "2026-11-01",
  beginningCbm: 10,
  inFgCbm: 2,
  inRawCbm: 1,
  outFgCbm: 0.5,
  outRawCbm: 0,
  endingCbm: 12.5,
  billedBalanceCbm: 10,
  appliedStorageRateUsd: 0.05,
  storageAmountUsd: 0.5,
};

describe("billing contextual help placement", () => {
  it("places billing overview definitions beside their table headings", async () => {
    const user = userEvent.setup();
    render(
      <BillingOverviewTab
        summaryRows={[billingSummary]}
        selectedMonthName="November"
        selectedMonth={11}
        selectedYear={2026}
      />,
    );

    expect(screen.queryByText("Billing terms:")).not.toBeInTheDocument();
    const table = screen.getByRole("table", {
      name: "Client Storage & Billing Overview — November 2026",
    });
    const avgHeader = within(table).getByRole("columnheader", { name: /Avg Daily CBM/i });
    const avgHelp = within(avgHeader).getByRole("button", {
      name: "What does Avg Daily CBM mean?",
    });

    await user.hover(avgHelp);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Average occupied storage volume for each day in the selected month",
    );
  });

  it("places daily ledger explanations beside the corresponding column headings", () => {
    render(
      <VmiDailyBalanceLedgerTable
        summary={billingSummary}
        dailyRows={[dailyRow]}
        parties={[]}
        selectedPartyId="org-1"
        selectedMonth={10}
        selectedYear={2026}
      />,
    );

    expect(screen.queryByText("Ledger terms:")).not.toBeInTheDocument();
    const table = screen.getByRole("table", { name: "VMI Daily Balance Storage Ledger" });
    const inFgHeader = within(table).getByRole("columnheader", { name: /IN FG/i });
    expect(
      within(inFgHeader).getByRole("button", { name: "What does IN FG mean?" }),
    ).toBeInTheDocument();
    const rateHeader = within(table).getByRole("columnheader", { name: /Rate \(\$\/m³\)/i });
    expect(
      within(rateHeader).getByRole("button", { name: "What does Applied rate mean?" }),
    ).toBeInTheDocument();
  });

  it("places SOA and locked-FX help beside their heading and table labels", () => {
    render(
      <StatementOfAccountTab
        periods={[]}
        parties={[]}
        selectedPartyId=""
        selectedMonth={10}
        selectedYear={2026}
      />,
    );

    expect(screen.queryByText("Billing terms:")).not.toBeInTheDocument();
    const heading = screen
      .getAllByRole("heading")
      .find((candidate) =>
        candidate.querySelector('[aria-label="What does SOA mean?"]'),
      );
    expect(heading).toBeDefined();
    expect(
      within(heading as HTMLElement).getByRole("button", { name: "What does SOA mean?" }),
    ).toBeInTheDocument();

    const table = screen.getByRole("table", { name: "Statements of Account Archive" });
    const fxHeader = within(table).getByRole("columnheader", { name: /Locked FX/i });
    expect(
      within(fxHeader).getByRole("button", { name: "What does Locked FX mean?" }),
    ).toBeInTheDocument();

    const closePeriodButton = screen.getByRole("button", {
      name: /Close Period & Generate SOA/,
    });
    expect(
      within(closePeriodButton.parentElement as HTMLElement).getByRole("button", {
        name: "What does Close Period mean?",
      }),
    ).toBeInTheDocument();
  });
});
