# WRR-Level Import Permit Number — Requirements

Status: Approved — Product/Operations Lead and Technical Lead, 2026-12-23.

## Objective

Keep the optional Import Permit (IP) Number in New WRR Header Information,
then carry the entered value into Stage 1 receiving so the existing per-lot
save and post-receiving edit behavior remains available. Allow the permit
number to be added later from Incoming Ledger after it is issued.

## Requirements

1. Show IP Number in New WRR Header Information as an optional shipment-level
   field and save it on the WRR document. Keep MAWB / MBL as an optional
   shipment-level field and preserve its existing save behavior.
2. Show an optional editable IP Number input directly below Lot Number on
   each Stage 1 pallet content row. Preserve the entered value through pallet
   draft save, edit, retry, and split. The field does not block receiving when
   blank. Prefill it from the WRR header IP Number when present so the
   receiver can confirm or correct it. Preserve the existing WRR-wide
   carry-forward behavior: after a value is saved on a pallet, prefill that
   saved value on new pallets in the same WRR. Within a pallet, editing one
   content row updates the other rows to that same shared value.
3. When a lot is created during receiving, copy the saved Stage 1 IP Number
   to the canonical lot. A blank value remains valid and does not block
   receiving.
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

- New WRR shows optional IP Number and MAWB / MBL in Header Information.
- New WRR saves the optional header IP Number on the WRR document and applies
  it to each WRR line as the receiving default. Stage 1 pallet contents keeps
  its optional IP Number input directly below Lot Number on every physical
  item/lot row.
- Stage 1 IP values survive save, resume/edit, idempotent retry, and pallet
  split without replacing the WRR source value.
- A saved IP Number on one pallet is prefilled on the next pallet built for
  the same WRR.
- Editing the IP Number on one row applies the same value to all content rows
  on that pallet.
- Receiving creates the lot with the saved Stage 1 IP Number.
- Incoming Ledger can add/update a missing or later-issued IP Number for an
  exact received lot, and a reload shows the saved value.
- The ledger edit changes no inventory quantities or receiving transactions.
- Unauthorized, stale, invalid, or ambiguous edits are rejected with no write.

## Sign-off

- Product/Operations Lead: User, approved in conversation, 2026-12-23.
- Technical Lead: System, approved in conversation, 2026-12-23.

## Approved revision — optional WRR header field (2026-12-26)

The 2026-12-23 decision to remove IP Number from New WRR Header Information is
superseded. The field is optional at WRR creation and its value seeds the
existing Stage 1 per-lot IP Number behavior. The receiver may leave it blank
or keep correcting a value at Stage 1; lot creation and later Incoming Ledger
editing remain unchanged.

- Product/Operations Lead: User, explicit instruction in conversation,
  2026-12-26.
- Technical Lead: System, standing approval convention, 2026-12-26.
