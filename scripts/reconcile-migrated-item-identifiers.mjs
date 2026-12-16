import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import dotenv from "dotenv";
import postgres from "postgres";
import XLSX from "xlsx";

// This maintenance identity represents this script, never a human approver.
const maintenanceActor = "9cc6b4d8-8190-4a86-b82a-38b95483b014";
const args = process.argv.slice(2);
const value = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const source = value("--source");
const batch = value("--batch");
const apply = args.includes("--apply");
if (!source || !batch || !/^[0-9a-f-]{36}$/i.test(batch)) {
  throw new Error("Provide --source <CIPL workbook> and --batch <committed migration UUID>.");
}
const bytes = readFileSync(source);
const hash = createHash("sha256").update(bytes).digest("hex");
if (apply && (!value("--expected-count") || value("--source-sha256") !== hash)) {
  throw new Error("Apply requires the dry-run --expected-count and --source-sha256.");
}
const workbook = XLSX.read(bytes, { type: "buffer" });
const sheet = workbook.Sheets.Invoice;
if (!sheet) throw new Error("The CIPL must contain an Invoice sheet.");
const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
const normalize = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toUpperCase();
const header = rows.find((r) => r.some((v) => normalize(v) === "UBOT") &&
  r.some((v) => normalize(v) === "CUST P/N") && r.some((v) => normalize(v) === "DESCRIPTIONS"));
if (!header) throw new Error("The expected UBoT, Descriptions and Cust P/N headers were not found.");
const supplierCol = header.findIndex((v) => normalize(v) === "UBOT");
const customerCol = header.findIndex((v) => normalize(v) === "CUST P/N");
const descriptionCol = header.findIndex((v) => normalize(v) === "DESCRIPTIONS");
const indexCol = header.findIndex((v) => normalize(v) === "ITEM");
if (indexCol < 0) throw new Error("The CIPL line number column was not found.");
const pairs = rows.filter((r) => /^\d+$/.test(normalize(r[indexCol])) &&
  r[supplierCol] && r[customerCol] && r[descriptionCol]).map((r) => ({
  supplier: normalize(r[supplierCol]), customer: normalize(r[customerCol]),
  description: normalize(r[descriptionCol]),
}));
const url = process.env.DATABASE_URL_RUNTIME || process.env.DATABASE_URL || process.env.POSTGRES_URL;
dotenv.config({ path: ".env.local", quiet: true });
const connection = url || process.env.DATABASE_URL_RUNTIME || process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!connection) throw new Error("Database URL is not configured.");
const sql = postgres(connection, { prepare: false, max: 1, ssl: "require", connect_timeout: 6 });
try {
  const result = await sql.begin(apply ? "isolation level serializable" : "read only", async (tx) => {
    const batches = await tx`select id from migration_batches where id = ${batch}
      and status = 'committed' and profile_key = 'ubot-vmi-v1'`;
    if (batches.length !== 1) throw new Error("The batch is not a committed UBoT migration.");
    const sourceRows = await tx`select row_key, normalized_data from migration_source_rows
      where batch_id = ${batch} and sheet_name = 'CODES' and phase = 'items'`;
    const catalog = await tx`select id, code, name, supplier_item_code, customer_item_code from items`;
    const sourceNames = new Map();
    for (const row of sourceRows) {
      const code = normalize(row.row_key);
      const names = sourceNames.get(code) ?? new Set();
      names.add(normalize(row.normalized_data?.name));
      sourceNames.set(code, names);
    }
    const skipped = { noSource: 0, ambiguous: 0, nameMismatch: 0, conflict: 0, unchanged: 0 };
    const plan = [];
    for (const item of catalog) {
      const code = normalize(item.code);
      const names = sourceNames.get(code);
      if (!names || !names.has(normalize(item.name))) { skipped.noSource++; continue; }
      const matches = pairs.filter((p) => p.customer === code);
      if (!matches.length) { skipped.noSource++; continue; }
      const suppliers = new Set(matches.map((p) => p.supplier));
      if (suppliers.size !== 1) { skipped.ambiguous++; continue; }
      const supplier = [...suppliers][0];
      if (pairs.some((p) => p.supplier === supplier && p.customer !== code)) {
        skipped.ambiguous++; continue;
      }
      const name = normalize(item.name);
      if (!matches.some((p) => p.description === name || p.description.endsWith(" " + name))) {
        skipped.nameMismatch++; continue;
      }
      const previousSupplier = normalize(item.supplier_item_code);
      const previousCustomer = normalize(item.customer_item_code);
      if ((previousSupplier && previousSupplier !== supplier && previousSupplier !== code) ||
          (previousCustomer && previousCustomer !== code) ||
          catalog.some((other) => other.id !== item.id &&
            [other.code, other.supplier_item_code].some((v) => normalize(v) === supplier))) {
        skipped.conflict++; continue;
      }
      if (previousSupplier === supplier && previousCustomer === code) { skipped.unchanged++; continue; }
      plan.push({ id: item.id, code: item.code, before: {
        supplierItemCode: item.supplier_item_code, customerItemCode: item.customer_item_code,
      }, after: { supplierItemCode: supplier, customerItemCode: item.code } });
    }
    if (apply) {
      if (String(plan.length) !== value("--expected-count")) throw new Error("The plan count changed. Run a new dry run.");
      const correlation = randomUUID();
      for (const item of plan) {
        await tx`update items set supplier_item_code = ${item.after.supplierItemCode},
          customer_item_code = ${item.after.customerItemCode}, updated_at = now() where id = ${item.id}`;
        await tx`insert into audit_log (actor_user_id, actor_role, action, entity_type, entity_id,
          audit_module, audit_severity, before_data, after_data, diff_data, correlation_id)
          values (${maintenanceActor}, 'system_maintenance', 'migration_item_identifiers_reconciled',
          'items', ${item.id}, 'system_config', 'warning', ${tx.json(item.before)},
          ${tx.json(item.after)}, ${tx.json({ batch, sourceSha256: hash })}, ${correlation})`;
      }
      return { updated: plan.length, correlation, skipped };
    }
    return { planned: plan.length, skipped, codes: plan.map((p) => p.code) };
  });
  console.log(JSON.stringify({ mode: apply ? "applied" : "dry-run", batch, sourceSha256: hash, ...result }, null, 2));
} finally {
  await sql.end();
}
