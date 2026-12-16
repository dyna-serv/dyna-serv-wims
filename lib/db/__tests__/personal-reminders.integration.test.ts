import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { allMigrations, applyMigrations, asAnon, asUser, connect, findMigration, resetDatabase } from "./helpers/real-postgres";

const OWNER = "dddddddd-0130-4000-8000-000000000001";
const OTHER = "dddddddd-0130-4000-8000-000000000002";
const migration = () => findMigration(/^0130_personal_reminders\.sql$/, "personal reminders owner-only table");
const disposableDatabaseConfigured = Boolean(process.env.TEST_DATABASE_URL);

describe("personal reminders migration contract", () => {
  it("includes the approved 0130 personal reminders migration", () => {
    expect(migration()).toBe("0130_personal_reminders.sql");
  });
});

describe.skipIf(!disposableDatabaseConfigured)("personal reminders RLS (real disposable Postgres only)", () => {
  let sql: Sql;

  beforeAll(async () => {
    sql = connect();
    const file = migration();
    await resetDatabase(sql);
    await applyMigrations(sql, allMigrations().filter((entry) => entry < file));
    for (const id of [OWNER, OTHER]) {
      await sql`INSERT INTO auth.users (id) VALUES (${id})`;
      await sql`INSERT INTO user_profiles (id, display_name, status) VALUES (${id}, ${"Reminder " + id.slice(-1)}, 'active')`;
    }
    await applyMigrations(sql, [file]);
  }, 180_000);

  afterAll(async () => { await sql?.end({ timeout: 5 }); });

  it("allows owner create, read, update, completion and delete", async () => {
    const result = await asUser(sql, OWNER, async (tx) => {
      const [created] = await tx`
        INSERT INTO personal_reminders (user_id, title, due_date, priority)
        VALUES (${OWNER}, 'Check aisle labels', '2026-12-20', 'high')
        RETURNING id, user_id, title, due_date, priority, is_complete`;
      const read = await tx`SELECT id, title FROM personal_reminders WHERE id = ${created.id}`;
      const completed = await tx`
        UPDATE personal_reminders SET is_complete = true
        WHERE id = ${created.id} RETURNING is_complete`;
      const deleted = await tx`DELETE FROM personal_reminders WHERE id = ${created.id} RETURNING id`;
      return { created, read, completed, deleted };
    });

    expect(result.created).toMatchObject({ user_id: OWNER, title: "Check aisle labels", due_date: "2026-12-20", priority: "high", is_complete: false });
    expect(result.read).toHaveLength(1);
    expect(result.completed[0]?.is_complete).toBe(true);
    expect(result.deleted).toHaveLength(1);
  });

  it("blocks forged owner IDs and cross-user select, update, and delete", async () => {
    const [row] = await sql`
      INSERT INTO personal_reminders (user_id, title) VALUES (${OWNER}, 'Owner reminder') RETURNING id`;
    const other = await asUser(sql, OTHER, async (tx) => {
      const reads = await tx`SELECT id FROM personal_reminders WHERE id = ${row.id}`;
      const updates = await tx`UPDATE personal_reminders SET title = 'Changed' WHERE id = ${row.id} RETURNING id`;
      const deletes = await tx`DELETE FROM personal_reminders WHERE id = ${row.id} RETURNING id`;
      let forgedInsertRejected = false;
      try {
        await tx`INSERT INTO personal_reminders (user_id, title) VALUES (${OWNER}, 'Forged')`;
      } catch {
        forgedInsertRejected = true;
      }
      return { reads, updates, deletes, forgedInsertRejected };
    });

    expect(other.reads).toHaveLength(0);
    expect(other.updates).toHaveLength(0);
    expect(other.deletes).toHaveLength(0);
    expect(other.forgedInsertRejected).toBe(true);
  });

  it("denies unauthenticated Data API access", async () => {
    const result = await asAnon(sql, async (tx) => {
      try {
        const rows = await tx`SELECT id FROM personal_reminders`;
        return { denied: false, rows: rows.length };
      } catch {
        return { denied: true, rows: 0 };
      }
    });
    expect(result).toMatchObject({ denied: true, rows: 0 });
  });

  it("cascades profile removal and never mutates workflow records when a reminder is completed", async () => {
    const [row] = await sql`INSERT INTO personal_reminders (user_id, title) VALUES (${OWNER}, 'Personal') RETURNING id`;
    const before = await sql`
      SELECT
        (SELECT count(*) FROM inventory_transactions) AS transactions,
        (SELECT count(*) FROM wrr_documents) AS receiving,
        (SELECT count(*) FROM pick_lists) AS picks,
        (SELECT count(*) FROM inspection_cases) AS inspections,
        (SELECT count(*) FROM cycle_count_sessions) AS counts`;
    await asUser(sql, OWNER, async (tx) => tx`UPDATE personal_reminders SET is_complete = true WHERE id = ${row.id}`);
    const after = await sql`
      SELECT
        (SELECT count(*) FROM inventory_transactions) AS transactions,
        (SELECT count(*) FROM wrr_documents) AS receiving,
        (SELECT count(*) FROM pick_lists) AS picks,
        (SELECT count(*) FROM inspection_cases) AS inspections,
        (SELECT count(*) FROM cycle_count_sessions) AS counts`;
    expect(after[0]).toEqual(before[0]);

    await sql`DELETE FROM user_profiles WHERE id = ${OWNER}`;
    const reminders = await sql`SELECT id FROM personal_reminders WHERE user_id = ${OWNER}`;
    expect(reminders).toHaveLength(0);
  });
});
