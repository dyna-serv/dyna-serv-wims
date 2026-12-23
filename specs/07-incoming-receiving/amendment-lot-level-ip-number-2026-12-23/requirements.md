# Lot-Level Import Permit Number — Requirements

Status: Approved — Product/Operations Lead and Technical Lead, 2026-12-23.

## Objective

Keep the WRR header focused on shipment references and record Import Permit
(IP) numbers against the item lot they describe. Allow the permit number to be
added later from Incoming Ledger after the permit is issued.

## Requirements

1. Remove IP Number from New WRR Header Information. Keep MAWB / MBL as an
   optional shipment-level field and preserve its existing save behavior.
2. Show an optional editable IP Number input directly below Lot Number on
   each New WRR line. Preserve the entered value through draft save/restore,
   WRR edits, CIPL import review, and receiving when present. The field does
   not block WRR creation or receiving when blank.
3. When a lot is created during receiving, copy the line-level IP Number to
   the canonical lot. A missing IP Number remains valid and does not block
   WRR creation or receiving.
4. Add an Incoming Ledger action to enter or update the IP Number for a
   received lot after import-permit issuance. The edit identifies the exact
   canonical lot and displays its item, lot number, WRR, and receiving context
   before saving.
5. Save the change to `lots.ip_number` through an authorized server action,
   validate and normalize the value, and record an immutable audit event with
   actor, timestamp, prior value, new value, and reason/reference as required
   by the existing audit contract.
6. Ledger edits must not change quantities, ownership, dates, pallet identity,
   transactions, or unrelated lot fields. Concurrent edits must not silently
   overwrite a newer value.
7. Show the saved IP Number in the Incoming Ledger and relevant lot detail
   views. Empty values remain visibly unset.
8. Keep unrelated Receiving layouts and workflows unchanged.

## Acceptance criteria

- New WRR shows MAWB / MBL in Header Information and no header IP Number.
- New WRR has no IP Number header input and has an optional per-line IP Number
  input directly below Lot Number.
- Entered/restored per-line IP values survive draft save/restore and WRR edit.
- Receiving creates the lot with that line's IP Number.
- Incoming Ledger can add/update a missing or later-issued IP Number for an
  exact received lot, and a reload shows the saved value.
- The ledger edit changes no inventory quantities or receiving transactions.
- Unauthorized, stale, invalid, or ambiguous edits are rejected with no write.

## Sign-off

- Product/Operations Lead: User, approved in conversation, 2026-12-23.
- Technical Lead: System, approved in conversation, 2026-12-23.
