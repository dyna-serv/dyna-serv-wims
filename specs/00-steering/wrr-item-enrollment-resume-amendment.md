# WRR draft resume for item enrollment

Status: Approved — both parties approved, 2026-12-21.

## Contract

When an imported WRR line is unmapped, Add to Master Data first upserts the
current WRR creation form into a server-side `wrr_creation_drafts` row. The
draft is a private, non-inventory record and is distinct from a staged WRR.
It stores the complete validated or incomplete form payload, source document
references, a stable draft ID, the originating line key, and the acting user.
Repeated saves use the same ID and update that row; they do not create another
draft. No lot, pallet, receiving, or ledger record is created by this action.

The item enrollment page remains the existing `/master-data/items/new` form
and uses its existing validation, permission checks, duplicate detection, and
`createItem` command. A WRR-origin context supplies the draft ID and line key
and pre-fills the existing form with extracted code, customer code,
description, UOM, CBM, and source Organization when compatible. Its primary
action is “Save Item & Continue to WRR”; direct entry retains the normal save
action and cancel destination. Failed validation or creation stays on the
enrollment page with values intact.

After successful item creation, the existing create result provides the new
item ID. The server verifies that the saved draft belongs to the current user,
that the target line exists, and that the item is active and compatible with
the draft's source Organization/Inventory Model. Resume loads the server draft,
sets only the target line's item mapping, and leaves all other saved values
intact. The WRR form recomputes quantity conversions from the enrolled item's
SPQ and UOM. The target line is scrolled into view and briefly highlighted.
Successful WRR creation removes the draft. Cancel returns to that same draft
without creating an item. Repeated callbacks are idempotent and cannot replace
an already enrolled target with a different item.

## Data and access

`wrr_creation_drafts` has a UUID primary key, owner user ID, source Organization
ID, Inventory Model, JSONB form payload, optional target line key and resolved
item ID, and created/updated timestamps. A unique draft ID supports idempotent
upsert. A check constrains Inventory Model to the WRR-supported values. Draft
payload is bounded and validated on every read/write; unknown keys are ignored.
Successful WRR creation deletes the associated draft in the same transaction.

RLS defaults to deny. The authenticated owner may select, insert, and update
their own draft only while authorized for `receiving.confirm` and current WRR authority. The source Organization/Inventory Model is
revalidated by server actions on save and resume. Service-role access is not exposed to clients. Drafts never grant
item permissions; the enrollment page independently requires `items.manage`.
No warehouse identifier is added. Draft mutations are online-only and are not
queued for offline sync.

## UI review

Preserve the existing DynaServ responsive form hierarchy. Use a compact
breadcrumb labeled “Back” for navigation to the saved WRR. Do not show a second
“Return to WRR” link in the sticky form action row; keep the primary
“Save Item & Continue to WRR” action there. Retain entered values on server
validation errors and make the source WRR/line context visible without
duplicating enrollment fields. Reviewed Apple HIG Navigation, Forms, Buttons,
and Feedback guidance alongside the approved UI plan; apply accessible web
patterns for context, recovery, and confirmed outcomes.

## Sign-off

- [x] Product Owner approval — User, 2026-12-21 (“both parties approved”).
- [x] Second approver approval — User, 2026-12-21 (“both parties approved”).

