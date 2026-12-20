import { expect, test } from "@playwright/test";
import * as XLSX from "xlsx";

const email = process.env.MIGRATION_E2E_ADMIN_EMAIL;
const password = process.env.MIGRATION_E2E_ADMIN_PASSWORD;
const enabled = Boolean(email && password);

function workbookBuffer() {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Item", "Lot", "Location", "Qty", "Date", "Owner", "Counterparty"],
    ["ITEM-TEST", "LOT-TEST", "A-01", 2, "2025-04-03", "Owner Ltd", "Supplier Ltd"],
  ]), "Incoming history");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Reference"], ["SOA-TEST"]]), "Reference archive");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

test.describe("Spec 24 multi-organization migration UX", () => {
  test.skip(!enabled, "Requires disposable migration administrator credentials in MIGRATION_E2E_ADMIN_EMAIL/PASSWORD.");

  test("reviews each sheet, its mappings and scope before confirmation", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
    await page.goto("/migration");

    await expect(page.getByRole("heading", { name: "Data Migration" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Migration progress" })).toContainText(/Setup.*Review.*Confirm/s);
    await page.locator("#migration-file").setInputFiles({ name: "multi-scope.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbookBuffer() });
    await page.getByRole("button", { name: "Read workbook" }).click();
    await expect(page.getByRole("heading", { name: "Review sheet mappings" })).toBeVisible();

    const organization = page.getByLabel("Incoming history organization");
    const orgOptions = await organization.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value).filter(Boolean));
    test.skip(orgOptions.length === 0, "The test administrator needs at least one active organization.");
    await organization.selectOption(orgOptions[0]);
    await page.getByLabel("Reference archive organization").selectOption(orgOptions[0]);
    await page.getByLabel("Incoming history treatment").selectOption("incoming_history");
    await page.getByLabel("Incoming history date boundary").selectOption("interval");
    await page.getByLabel("Incoming history from or cutoff date").fill("2025-04-01");
    await page.getByLabel("Incoming history through date").fill("2025-04-30");
    await page.getByText("Map source columns", { exact: true }).first().click();
    for (const [header, canonical] of [["Item", "item_code"], ["Lot", "lot_number"], ["Location", "location"], ["Qty", "quantity"], ["Date", "movement_date"], ["Owner", "owner_party"], ["Counterparty", "counterparty"]]) {
      await page.getByLabel(`Incoming history column ${header}`).selectOption(canonical);
    }
    await expect(page.getByLabel("Incoming history from or cutoff date")).toHaveValue("2025-04-01");
    await expect(page.getByLabel("Incoming history through date")).toHaveValue("2025-04-30");

    await page.getByRole("button", { name: "Stage for review" }).click();
    await expect(page.getByRole("heading", { name: "Review mappings" })).toBeVisible();
    await expect(page.getByText("Incoming history · row 2 · ready")).toBeVisible();
    await expect(page.getByText(/reconciliation status/i)).toBeVisible();
    await page.getByRole("button", { name: "Continue to confirm" }).click();
    await expect(page.getByRole("heading", { name: "Confirm migration" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to review" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Commit migration" })).toBeEnabled();
  });
});
