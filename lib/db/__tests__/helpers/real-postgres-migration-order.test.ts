import { describe, expect, it } from "vitest";
import { migrationOrderKey, replayMigrations } from "./real-postgres";

describe("real-Postgres migration replay order", () => {
  it("keeps timestamped 0120–0125 sources after their numeric prerequisites and before 0126/0127", () => {
    const order = [
      "0119_save_rack_configuration.sql",
      "20261215082526_0120_user_preferences.sql",
      "20261215085454_0123_password_expiry_enforcement.sql",
      "20261215085932_0125_password_expiry_status.sql",
      "0126_dashboard_workspace.sql",
      "0127_repair_rbac_identity_helpers.sql",
      "0128_next_migration.sql",
    ].map(migrationOrderKey);

    expect(order).toEqual([...order].sort());
  });

  it("keeps later timestamped production sources after the numeric migration family", () => {
    expect(migrationOrderKey("0160_pallet_pick_dispatch.sql")
      .localeCompare(migrationOrderKey("20261220182317_wrr_creation_drafts.sql"))).toBeLessThan(0);
  });

  it("keeps timestamped health/AI migrations out of scoped fixtures pending effect reconciliation", () => {
    const replay = replayMigrations();
    expect(replay).toContain("0142_sanitized_system_health_snapshots.sql");
    expect(replay).toContain("0143_assistant_knowledge_vectors.sql");
    expect(replay).not.toContain("20261218092603_0133_sanitized_system_health_snapshots.sql");
    expect(replay).not.toContain("20261218092732_0134_assistant_knowledge_vectors.sql");
  });

  it("replays exact duplicated ledger sources once while retaining their separate ledger rows", () => {
    const replay = replayMigrations();
    expect(replay).toContain("0130_personal_reminders.sql");
    expect(replay).not.toContain("20261216133941_0130_personal_reminders.sql");
    expect(replay).toContain("0150_warehouse_layout_identity_helper.sql");
    expect(replay).not.toContain("20261220102009_warehouse_layout_capacity_identity_fix.sql");
  });
});
