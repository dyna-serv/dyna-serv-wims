// R2/R3/R7 and acceptance 1–3. Run only against a disposable TEST_DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { allMigrations, applyMigrations, asUser, connect, findMigration, resetDatabase, seedCapabilityUser } from "./helpers/real-postgres";

const OWNER = "eeeeeeee-0126-4000-8000-000000000001";
const OTHER = "eeeeeeee-0126-4000-8000-000000000002";
const target = () => findMigration(/^0126_dashboard_workspace\.sql$/, "dashboard workspace");

it("R2/R3: includes the workspace migration", () => {
  expect(target()).toBe("0126_dashboard_workspace.sql");
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("R2/R3/R7: workspace owner isolation (real Postgres)", () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = connect();
    const migration = target();
    await resetDatabase(sql);
    await applyMigrations(sql, allMigrations().filter((file) => file < migration));
    await seedCapabilityUser(sql, OWNER, "workspace_owner", [["dashboard", "customize"]]);
    await seedCapabilityUser(sql, OTHER, "workspace_other", [["dashboard", "customize"]]);
    await sql`INSERT INTO dashboard_configurations (user_id, title, widgets) VALUES (${OWNER}, 'Legacy', '[]'::jsonb)`;
    await applyMigrations(sql, [migration]);
  }, 180_000);
  afterAll(async () => { await sql?.end({ timeout: 5 }); });

  it("keeps existing v1 configurations unchanged and workspace nullable", async () => {
    const [row] = await sql`SELECT title, widgets, schema_version, workspace FROM dashboard_configurations WHERE user_id = ${OWNER}`;
    expect(row).toMatchObject({ title: "Legacy", widgets: [], schema_version: 1, workspace: null });
  });

  it("allows the owner to save and read a workspace", async () => {
    const workspace = { version: 1, activeLayoutId: "daily", layouts: [], views: [] };
    const rows = await asUser(sql, OWNER, async (tx) => {
      await tx`UPDATE dashboard_configurations SET workspace = ${tx.json(workspace)} WHERE user_id = ${OWNER}`;
      return tx`SELECT workspace FROM dashboard_configurations WHERE user_id = ${OWNER}`;
    });
    expect(rows[0]?.workspace).toEqual(workspace);
  });

  it("prevents another account reading or updating the owner's workspace", async () => {
    const result = await asUser(sql, OTHER, async (tx) => {
      const reads = await tx`SELECT workspace FROM dashboard_configurations WHERE user_id = ${OWNER}`;
      const writes = await tx`UPDATE dashboard_configurations SET workspace = '{}'::jsonb WHERE user_id = ${OWNER} RETURNING id`;
      return { reads: reads.length, writes: writes.length };
    });
    expect(result).toEqual({ reads: 0, writes: 0 });
  });
});
