# Requirements amendment — direct Pick List generation from the draft

Status: Approved

## Scope

The New Pick List page keeps the editable draft and its FIFO/FEFO allocation
information visible. The operator can generate directly from this page without
an additional read-only review step. The submitted draft remains subject to
the existing atomic commitment command and its full server-side validation.

## Requirements

1. The New Pick List page SHALL expose **Generate Pick List** as its primary
   action after the organization, recipient, item identities, quantities, and
   allocations are complete.
2. The page SHALL keep all draft lines, item identity fields, customer item
   codes, categories, descriptions, box/unit quantities, receiving dates,
   aging, and allocations visible for the operator to review before submission.
3. The generation action SHALL remain unavailable while any required header,
   item, quantity, mapping, stock, allocation, expiry acknowledgement, or
   approval requirement is unresolved.
4. Generation SHALL call the existing atomic commitment command. Client state
   is advisory; the server SHALL revalidate current item, party/model scope,
   stock, FIFO/FEFO order, reservations, SPQ, expiry policy, and approvals.
5. A successful generation SHALL return directly to the existing Pick List
   queue and identify the newly created list. A failed generation SHALL retain
   the draft and show the existing recoverable validation message.
6. Generation remains draft-only until the server confirms commitment. The
   action SHALL reserve no stock before submission and SHALL NOT change
   picking, dispatch, pallet QR, or inventory transaction behavior.

## Approval

Product Owner: User, explicit request to replace the separate review step with
direct generation, 2026-12-23.
Technical/design approver: System after review of existing atomic commitment,
visible draft review, and server-side validation boundaries, 2026-12-23.
