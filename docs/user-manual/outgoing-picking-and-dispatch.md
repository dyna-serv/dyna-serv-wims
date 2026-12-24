# Physical picking and dispatch ? detailed operating procedure

**Last reconciled:** 2026-11-04  
**Audience:** Authorized floor staff, dispatch users, supervisors, and administrators  
**Evidence:** Reviewed implementation and approved workflows; grants and deployment determine available actions.

[Unified User Manual](../USER_MANUAL.md) ? [Guide library](README.md) ? [System Documentation](../System_Documentation.md)

## 1. Distinguish the four checkpoints

A Pick List is a committed release plan. Goods still have to be pulled, reviewed, identified, and finally dispatched. Creating or printing the list does not release another shipment.

| Checkpoint | Operator's work | Inventory consequence |
|---|---|---|
| Allocated list | Authorized reviewer checks the committed lines, carton assignments, quantities, and locations | Availability already reserved; on hand unchanged |
| Approval | Reviewer selects **Approve & Move to Dispatch** before warehouse picking starts | List advances to Dispatch; no scan, decrement, or reservation change |
| Physical picking | Warehouseman gathers the assigned cartons from each listed location | No inventory change |
| Line confirmation | Scan one QR from each line's preassigned carton set | Attests that the line's full assigned carton set was gathered; no per-carton verification |
| Final dispatch | Explicitly confirm the handoff online | Revalidates, decrements on hand, releases the executed reservation, records outgoing transaction |

The `/pick-lists/[pickListId]/pick` route is the non-scanning review and approval gate. Approval moves the list to Dispatch; the warehouseman then picks from the listed locations and confirms each line with one assigned-carton QR scan.

## 2. Prepare and physically pull the goods

1. Open **Master Inventory ? Pick Lists** and locate the allocated Pick List by number.
2. Open **Review & Approve** and compare the Organization, Inventory Model, recipient, item, lot, location, box quantity, and assigned carton IDs.
3. Approve the committed list before physical picking begins. The warehouseman should not pick from an unapproved list.
4. After approval, use the listed location and carton manifest to gather the assigned cartons. Compare the lot and packaging, not merely a similar item description.
5. Keep each line's cartons together when a lot is split across locations; each location has a separate assigned carton set.
6. Count the actual cartons. Set mismatches aside and use the approved shortage/exception path; do not substitute another lot or location.

Do not substitute another lot/location because the recommended goods are difficult to reach. Use the supported shortage/exception path. The physical release must agree with the commitment and any approved source exception.

## 3. Complete the actual allocated-list approval gate

While the list is **allocated**, an authorized reviewer must approve it before the warehouseman starts picking. Line items and carton assignments are locked after reservation.

1. The authorized reviewer opens **Review & Approve** and compares the committed lines, assigned carton IDs, quantities, and locations.
2. When correct, that reviewer selects **Approve & Move to Dispatch**.
3. Verify the approval confirmation. The warehouseman can now pick from the listed locations; this action does not record physical picking or dispatch.
4. If forbidden, stale, cancelled, or expired, return to current state and resolve the actual issue. Do not borrow another account's session.

This is distinct from FIFO override approval. FIFO/alternate-pallet overrides are handled during manual pick-list creation before the list is committed. To Pick approval is a separate review of the committed list and assigned cartons before physical picking.

## 4. Verify each committed location line

After physically picking a line, read its item, lot, location, and assigned carton count. Scan **one QR from that line's preassigned carton set** using handheld input or the camera control. Do not scan each carton; item and lot QRs do not confirm the assigned carton set.

One assigned carton QR identifies the committed line and attests that its full preassigned carton set was gathered from the listed location. This is line-level confirmation, not independent verification of every carton QR.

1. Confirm the picked group contains the cartons assigned to that line and came from its listed location.
2. Scan one QR from the line's assigned carton set.
3. Read the identified line, lot, location, and assigned carton count. The server checks the QR against the committed assignment.
4. Verify the line changes to **Line Confirmed**. A single scan confirms one line only.
5. Scan one assigned carton QR for each remaining line. Split lot/location lines each need their own scan.

A carton QR must belong to the exact line's preassigned set. Offline replay also checks the captured line and carton assignment before accepting the confirmation. Item/lot QRs and cartons assigned to another line are rejected.

A repeated submission of the same confirmed QR is idempotent and does not add another confirmation. Use a different assigned carton QR only for a different unfinished line; do not reset the record or create another Pick List merely to repeat a scan.

## 5. Worked case: five boxes from two locations

**Fictional case:** `VMI-100`, SPQ 50, is committed as two boxes from `A01-1` and three from `A02-1` for one permitted recipient.

1. An authorized reviewer checks the two lines, their locations, and their assigned carton IDs, then approves the list.
2. Pull the two assigned boxes from the first location and the three from the second.
3. Keep those groups identifiable: total five boxes = 250 pieces.
4. Scan one assigned carton QR from the first line; confirm that line is complete.
5. Scan one assigned carton QR from the second line; confirm that line is complete.
6. Confirm final dispatch online and verify the resulting outgoing status/ledger entry. Two lines require two scans, even though five cartons were assigned.

If on hand was 500 pieces with only this list committing 250, successful dispatch leaves 250 pieces on hand and releases this executed 250-piece commitment. Other active transactions can affect real totals. A retry of the same completed dispatch must not become a second movement.

## 6. Confirm final dispatch and the document handoff

1. Review all lines, quantities, recipient, and physical goods.
2. Confirm live connectivity and any configured warehouse-network requirement.
3. Use the page's final dispatch confirmation control once.
4. Wait for the result; success returns the operator to the outgoing work area.
5. Find the final status/outgoing ledger transaction.
6. Open the priced Delivery Receipt / Acknowledgement Receipt when available and check reference, quantity, recipient, and price treatment before normal signing/handoff.

A document-generation delay does not necessarily mean dispatch failed. If the stock transaction committed but the artifact is pending/failed, resolve the artifact without dispatching again. See [Document printing](document-printing-and-compliance.md).

Trading document prices are final. VMI release document prices are reference values, with the period-average bill calculated separately. Pick Lists and Delivery Receipts / Acknowledgement Receipts are both priced documents.

## 7. Shortage and failure decisions

| Case | Immediate action | Required check before continuing |
|---|---|---|
| Wrong item/lot/location | Stop and isolate questionable goods | Correct physical group and label must match committed line |
| Fewer boxes found | Use the offered shortage report and true found quantity | Do not silently replace source stock or over-report quantity |
| Shortage after boxes already selected | Read the selection-related error | Resolve selection/current record with the supervisor before adjustment |
| No longer active/expired commitment | Return to queue | Obtain current authorized allocation; expired stock reservation is not dispatchable |
| Line already complete | Check progress and other unfinished lines | Continue correctly; do not create duplicate demand |
| Network restricted | Connect to approved configured network | Reopen same record and verify status before retry |
| Connection lost after confirmation | Retain Pick List reference and goods under normal control | Check final status/ledger once connected before repeating a mutation |

There is no extra pre-dispatch quality-inspection branch to invent as a bypass. Held goods/discrepancies must be resolved through their owning supported processes before release. Delivery scheduling/tracking is a separate deferred feature.

## 8. End-of-release handover

Confirm recipient/model, actual boxes for every location line, authorized checkpoint, accepted scans, successful final dispatch, and correct outgoing document. Assign an owner for any delayed artifact or unresolved discrepancy. Keep the shared device with its correct signed-in operator or sign out appropriately.

For interrupted connectivity or uncertain committed state, use [Exceptions and troubleshooting](edge-cases-and-troubleshooting.md) and verify the dispatch status before retrying.
