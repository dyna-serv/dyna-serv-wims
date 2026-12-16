# Audit — Data Migration & Import Pipeline (Excel / CSV / PDF)

Date: 2026-12-11
Branch: `phase-1-carton-identity-inspection-cases`
Scope: every ingestion path that turns an uploaded file into canonical data.

## 2026-12-16 disposition

The Product Owner retired the separate Opening Stock importer; opening
balances use the UBoT data migration. The Path B findings below are retained as
historical audit evidence and no longer describe active application code.

## 1. Inventory of ingestion paths

| # | Path | Entry point | Parser | Formats | Writes |
|---|---|---|---|---|---|
| A | UBoT VMI opening migration | `app/api/migration/ubot/route.ts` → `lib/actions/data-migration.ts` | `lib/migration/ubot-vmi-adapter.ts` (SheetJS) | `.xlsx` only | parties, items, locations, lots, balances, transactions, VMI contract terms, recurring fees, inventory_units |
| C | CIPL receiving import | `uploadAndParseCiplDocument` in `lib/actions/receiving.ts` | `lib/parsers/cipl-parser.ts` (SheetJS + pdf-parse) | `.xlsx`, `.xls`, `.csv`, `.pdf` | draft WRR lines only (no direct inventory write) |
| D | DRA release import | `parseDraDocumentAction` in `app/(authenticated)/inventory/_actions.ts` | `lib/parsers/dra-parser.ts` (SheetJS + pdf-parse) | `.xlsx`, `.xls`, `.csv`, `.pdf` | draft pick-list rows only |
| E | Bulk material enrollment | `importMaterialsAction` in `app/(authenticated)/master-data/items/_bulk-actions.ts` | `lib/enrollment/material-import.ts` (SheetJS) | `.xlsx`, `.xls`, `.csv` | items |

Paths C, D and E were in good shape at the time of this audit. Path A was
structurally sound but had correctness gaps. Path B was broken and insecure;
the Product Owner later chose to retire it rather than repair the duplicate
opening-stock path.

---

## 2. Critical

### C1 — Opening Stock commit cannot succeed against the real schema
`lib/actions/inventory-migration.ts:355-475`

Every insert in `commitOpeningStockMigration` targets columns that do not exist
in `lib/db/schema/*` or in any file under `supabase/migrations/`:

- `wrr_documents`: writes `referenceNumber`, `notes`, `createdById`,
  `confirmedById`; omits `stagedByUserId` (NOT NULL); passes
  `vendorPartyId: null` into a NOT NULL FK column.
- `wrr_items`: writes `committedQty`, `status`; omits `unitCbm` (NOT NULL).
- `inventory_transactions`: writes `sourceLocationId`, `destinationLocationId`,
  `referenceId`, `referenceNumber`, `reason`, `createdById`; omits
  `transactionNumber` (NOT NULL UNIQUE), `performedByUserId` (NOT NULL) and
  `flowType` (NOT NULL). Real column names are `from_location_id`,
  `to_location_id`, `performed_by_user_id`.

The feature is reachable from Inventory → Opening Stock import
(`StockViewFilterableRegister.tsx:597`), so this is a live, user-facing dead end.

It is invisible to the suite because `db` is typed `DbLike` with `any` members
(line 31-38), so `tsc` accepts the wrong keys, and
`lib/actions/__tests__/inventory-migration.test.ts` mocks the database
entirely. The suite passes (204/204) with the path fully broken — exactly the
failure mode `db-migration-verifier` exists to catch.

### C2 — Opening Stock commit takes its authorization resolver from the client
`app/(authenticated)/inventory/_components/OpeningStockImportModal.tsx:73-74`

```ts
await commitOpeningStockMigration(
  {} as unknown as Parameters<typeof commitOpeningStockMigration>[0],
  rows, ...)
```

A server action's first argument is client-supplied and serialized. The RBAC
guard contract (`specs/02-rbac-roles/design.md` §6.2, `lib/rbac/guard.ts:80`)
requires the action to resolve the session itself via `createPageResolver()`.
Here `requirePermission({})` calls `.getContext()` on an empty object and
throws before any check runs — so the gate is not a gate, it is a crash. Every
other action in the repo (`parseDraDocumentAction`, `uploadAndParseCiplDocument`,
`importMaterialsAction`, `data-migration.ts`) does this correctly.

### C3 — Opening Stock commit trusts client-supplied validated rows
`lib/actions/inventory-migration.ts:329-341`

`rows: ValidatedOpeningStockRow[]` arrives from the browser carrying `itemId`,
`locationId`, `totalQty` and `isValid`. The action filters on
`r.isValid && r.itemId && r.locationId` and writes them. Nothing re-resolves the
item/location or re-derives the quantity server-side. Once C1 and C2 are fixed,
a crafted request writes arbitrary quantities against arbitrary item/location
UUIDs. Validation must be re-run inside the transaction from the raw row, not
read back from the client.

### C4 — `parseOpeningStockFile` has no authorization check at all
`lib/actions/inventory-migration.ts:76-324`

It is an exported `"use server"` function with no `requirePermission` call. It
accepts an arbitrary file and queries `items` and `locations` through
`defaultDb` (the service-role client, not `rlsPool`), returning item ids,
names, SPQ, UOM and location ids to the caller. Any authenticated session —
and any caller who can reach the action endpoint — can enumerate master data by
uploading a file full of guessed codes. No size limit either: a 500 MB
spreadsheet is buffered into memory.

---

## 3. High

### H1 — `xlsx@0.18.5` is an unpatched dependency on the untrusted-upload path
`package.json`

0.18.5 is the newest version published to the npm registry and carries
CVE-2023-30533 (prototype pollution, fixed in 0.19.3) and CVE-2024-22363 (ReDoS,
fixed in 0.20.2). Fixed releases are only distributed from `cdn.sheetjs.com`.
Four of the five paths feed attacker-controlled workbooks straight into
`XLSX.read`. Either repoint the dependency at the SheetJS CDN tarball
(`xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) or migrate these
parsers to ExcelJS, which path B already uses.

### H2 — The UBoT adapter reintroduces the one-day date shift the CIPL parser documents fixing
`lib/migration/ubot-vmi-adapter.ts:63-69, 133`

`XLSX.read(..., { cellDates: true })` builds `Date` objects in host-local time;
`excelDate` then calls `.toISOString().slice(0, 10)`. On the UTC+8 deployment
target that shifts every date back one day. `lib/parsers/cipl-parser.ts:35-71`
spells out this exact bug and deliberately avoids `cellDates`, converting from
the raw serial instead. The adapter's dates feed
`selectEffectiveUbotRates(rates, openingDate)` (`lib/migration/rate-selection.ts`),
so a rate whose `effectiveTo` is the opening date is silently excluded, and the
wrong rate card is written to `vmi_contract_terms`. Reuse `isoDateFrom`.

### H3 — A renamed or missing header row silently empties a required sheet
`lib/migration/ubot-vmi-adapter.ts:81-101`

`tabularRows` returns `[]` when the required header labels are not all found,
and raises **no** `MigrationIssue`. Only a missing *sheet* is blocking
(line 138-139). If `Location Matrix` is present but its header is reworded, the
workbook stages with zero opening balances, zero issues, status `staged`, and
commits an empty opening stock as a success. Same for `Rates` (no rate card) and
`Customers` (then the commit throws late, after approval). Every required sheet
that yields zero rows needs a blocking issue.

### H4 — Fractional and oversized quantities are only caught at commit, by a throw
`lib/migration/ubot-vmi-adapter.ts:233-241`, `lib/actions/data-migration.ts:569, 600`

`numberValue(row.qty)` accepts `12.5`; `lot_location_balances.qty_received` is
`integer`. Staging passes, approval passes, and the commit dies on a Postgres
type error surfaced as "The migration could not be committed: …". Likewise an
item code over 100 characters is a *warning* at staging when the code is unused
(line 179) but an unconditional `throw` at commit (`data-migration.ts:569`), so
a batch can be approved and then be permanently uncommittable. All commit-time
invariants (integer quantity, code length, currency shape, 3-letter currency,
one currency per party, no pre-existing contract) belong in the staging
validator as blocking issues.

### H5 — Opening Stock header detection overwrites its own mappings
`lib/actions/inventory-migration.ts:142-179`

The scan runs `row.eachCell` over rows 1-5 with a shared `colMap` that is never
reset, and the `if/else if` chain uses broad `includes` tests with last-write-wins:

- `"Item Code"` and `"Item Description"` both match `includes("item")` → the
  description column wins and is read as the item code.
- `"Lot Code"` / `"Batch Code"` match `includes("code")` before the `lot` test →
  mapped as item code.
- `"Boxes"` and `"Qty"` both map to `boxes`.

Then lines 175-179 fall back to **fixed column positions** (col 1 = item,
col 2 = lot, col 3 = location, col 4 = boxes) when detection fails. That is the
precise behaviour `lib/parsers/cipl-parser.ts:345-353` refuses to do, citing
`specs/08-.../design.md` §3.2: "Unknown headers never fall back to fixed column
positions." Path B presents arbitrary columns of an unrecognized spreadsheet as
item codes and quantities.

---

## 4. Medium

### M1 — Non-numeric quantities vanish silently in the CIPL parser
`lib/parsers/cipl-parser.ts:401-404`

`Number(qtyRaw)` is applied without stripping thousands separators, so a text
cell `"1,200"` becomes `NaN`, is dropped by the `!isNaN` guard at line 445, and
the row is pushed with `expectedQty: undefined` and **no warning**. The DRA
parser handles exactly this (`dra-parser.ts:111-117`: strips commas, pushes
`"Row N: … is not a number"`). Share one `numberOf` helper.

### M2 — Any row containing the word "total" is discarded
`lib/parsers/cipl-parser.ts:383-392`

The filter joins the entire row and skips on `includes("total")`,
`includes("package")` is not used here but `"page "`, `"hs code"`,
`"incoterms"` are. A legitimate line — "TOTAL STATION SENSOR", a remark reading
"partial total shipment", an item code containing `TOTAL` — is dropped with no
warning and no row count reconciliation. Anchor the test to the first
non-empty cell (as `dra-parser.ts:124-126` does) rather than the whole row.

### M3 — Negative and infinite quantities pass through both document parsers
`cipl-parser.ts:401, 445`; `dra-parser.ts:111-117, 239-240`

Neither parser rejects a negative quantity; the DRA PDF fallback regex
explicitly admits a sign (`[+-]?\d[\d,]*`). `Number("1e999")` is `Infinity`,
which survives `!isNaN`. Add a `qty >= 0 && Number.isFinite(qty)` gate with an
operator-visible warning.

### M4 — CIPL Excel reads one worksheet only
`lib/parsers/cipl-parser.ts:222-233`

The sheet preference loop stops at the first name containing
`invoice`/`cipl`/`packing`. A two-sheet CIPL (invoice page + packing list, or
continuation pages) loses every row outside the chosen sheet, with no notice.
The DRA parser at least returns `spreadsheet.sheetNames` so the operator can
switch sheets; CIPL exposes no such control.

### M5 — Header scan window is 30 rows (CIPL) vs 50 (DRA)
`cipl-parser.ts:248` vs `dra-parser.ts:174`. A document with a longer letterhead
block falls off the end of the CIPL scan and lands in the "table could not be
identified" branch. Unify.

### M6 — `validateCiplFile` checks declared MIME but not extension, and its error text is stale
`lib/receiving/cipl-upload.ts:40-54`

`specs/04-services-and-infrastructure/design.md` §10.3 requires "declared MIME,
**extension**, and size". The parser dispatches on *extension*
(`cipl-parser.ts:181`), while the gate checks only *MIME*, so the two can
disagree. The rejection message — "Only PDF, PNG, or JPEG files are accepted."
— contradicts the allow-list directly above it, which also permits xlsx, xls
and csv: a violation of `specs/00-steering/error-message-writing-guide.md`.

Related: PNG/JPEG are accepted for storage but `parseCiplDocument` returns
`ok: false` "Unsupported file format .png" for them. A photographed CIPL should
store successfully and return a *warning* directing the operator to manual
entry, not a hard error.

### M7 — `commitOpeningStockMigration` never bumps the optimistic-concurrency token
`lib/actions/inventory-migration.ts:436-447`

`lot_location_balances.version` is documented as "incremented on every update"
(`lib/db/schema/lot_location_balances.ts:24`). This update path sets
`qtyRemaining`/`qtyReceived`/`updatedAt` and leaves `version` untouched, so a
concurrent receiving or picking transaction will not detect the conflict.

### M8 — No duplicate-import protection on paths B and E
Path A dedupes by `sha256(buffer) + profileKey`
(`data-migration.ts:280, 291-292`). Paths B and E have none: re-uploading the
same opening-stock file doubles inventory (the code increments an existing
balance rather than rejecting), and re-running a material import is caught only
by the existing-code check, which fails the whole batch rather than reporting
per row.

### M9 — Unbounded resource use on paths B and E
Neither `parseOpeningStockFile` nor `importMaterialsAction` caps file size or
row count. `importMaterialsAction` then issues one `insert().values([...])` with
every parsed row — a large file exceeds the Postgres bind-parameter limit or the
serverless execution budget. Path A's commit loop
(`data-migration.ts:592-618`) similarly does 4-6 sequential round trips **per
balance row** inside one transaction, with no chunking (staging chunks at 250,
commit does not). Compare: path C caps at 10 MB, path D at 10 MB, path A's route
at 50 MB.

---

## 5. Low / hygiene

- **L1** `stageUbotMigration` trusts `sourcePath` and `sourceFileName` from the
  form (`data-migration.ts:252-254, 261`). The `.xlsx` check is applied to a
  client-supplied name, and the storage download uses a client-supplied path.
  Admin-gated and RLS-backed, so impact is low, but the path should be rebuilt
  server-side from the batch id, or at minimum pattern-checked.
- **L2** `openingDate` is accepted unvalidated with a hardcoded `"2026-10-09"`
  default (`data-migration.ts:267`, and the same literal in
  `MigrationUploadForm.tsx:118`). An invalid string reaches
  `new Date(batch.openingDate)` at line 523 and yields `Invalid Date`.
- **L3** On the duplicate-hash rejection path the uploaded object is left in
  `migration-source-files` (cleanup only runs for blocking issues,
  `data-migration.ts:271-278`).
- **L4** Party/item/location matching at commit is case-sensitive
  (`eq(parties.name, …)`, `eq(items.code, …)`, `eq(locations.label, …)`), so a
  casing difference creates a duplicate party instead of reusing one. The
  generated `MIG-…` party code is neither uniqueness-checked nor collision-safe.
- **L5** `commitOpeningStockMigration` never sets `lots.ownerPartyId`, which
  `lib/db/schema/lots.ts:16` documents as required for VMI, yet the row's
  `flowType` can be `"vmi"`.
- **L6** `boxes: Math.max(0, boxesRaw)` (`inventory-migration.ts:210`) returns
  `NaN` for `NaN` input; `NaN <= 0` is false, so the row is marked valid and a
  `NaN` quantity propagates to `totalQty`.
- **L7** ExcelJS `cell.value` returns objects for formula, rich-text and
  hyperlink cells; `String(cell.value)` yields `"[object Object]"` for item
  codes and `NaN` for quantities (`inventory-migration.ts:183-193`). Use
  `cell.text` or unwrap `.result`.
- **L8** `isoDateFrom` falls through to raw trimmed text
  (`cipl-parser.ts:70`), so `"N/A"` or `"TBA"` reaches the WRR form as a date
  value. Intentional per the comment, but the operator gets no flag that the
  field is unparseable.

---

## 6. Test coverage

| Area | State |
|---|---|
| `cipl-parser` | 14 cases incl. Excel serials, SPQ-vs-carton precedence, index-vs-code column, no positional fallback, PDF worker cleanup, scanned PDF. **Good.** |
| `dra-parser` / `dra-import` | 19 cases incl. explicit mapping, duplicate mapped columns, carton-vs-unit derivation, PDF failure cleanup. **Good.** |
| `cipl-import-action`, `dra-import-action` | Permission, unauthenticated, path prefix, oversized file. **Good.** |
| `ubot-vmi-adapter` | 6 cases. No coverage for: missing/renamed header rows, timezone date handling, fractional quantities, currency validation, `Racking ID` fallback, RCV synthesis. **Thin.** |
| `lib/actions/data-migration.ts` | **No test file exists.** 635 lines spanning stage → approve → commit, writing nine tables. Entirely uncovered. |
| `lib/actions/inventory-migration.ts` | 5 cases, database fully mocked — which is why C1 is invisible. **Misleading.** |
| `material-import` / `_bulk-actions` | No test file found for the action. |
| E2E | `e2e/` contains auth, RBAC and floor-UI specs only; no import/migration journey. |

Per `CLAUDE.md`, anything DB-touching goes through `db-migration-verifier`
against real Postgres before sign-off. None of paths A or B has had that.

---

## 7. Suggested order of work

1. Decide path B's fate. It overlaps path A substantially; either delete it or
   rebuild it: server-resolved RBAC (C2), server-side re-validation (C3), real
   schema columns (C1), a permission gate on parse (C4), header detection
   without positional fallback (H5).
2. Pin a patched SheetJS build or move to ExcelJS (H1).
3. Fix `excelDate` in the UBoT adapter (H2) — this one silently corrupts billing
   rates.
4. Promote every commit-time `throw` in `data-migration.ts` into a staging
   blocking issue (H3, H4), so a batch can never be approved and then be
   uncommittable.
5. Extract one shared numeric/date/row-filter helper for the CIPL and DRA
   parsers (M1, M2, M3, M5).
6. Write `lib/actions/__tests__/data-migration.test.ts` and run the UBoT commit
   against real Postgres via `db-migration-verifier`.
