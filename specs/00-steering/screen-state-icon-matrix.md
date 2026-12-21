# Screen State, Icon, and Next-Action Matrix — Receiving, Storage, Picking, Dispatch, Inspection

Status: **Plan for review.** Extends `ui-ux-edge-case-state-matrix.md` (generic states) with the new receiving, storage, picking, and inspection states from the approved amendments. Follows `ui-ux-design-plan.md` §3 and §5 and `error-message-writing-guide.md`.
Date: 2026-12-10

## 1. Rules for every state

1. **Every state shows one next action** (a button or link), except a pure "wait" state, which shows what it is waiting for.
2. **Every state has an icon and a text label.** Status is never shown by colour alone (`ui-ux-design-plan.md` §3.4).
3. **Every error shows What happened / Why / Next action** (`error-message-writing-guide.md`).
4. **Physical success is shown only after the server confirms** (§3.1).
5. **Floor states:** the primary action is full width, at least 64px high, in the bottom third of the screen.
6. **Icons are chosen from one set.** The set is decided by the design-system-auditor before build; the names below are the intended meaning, not a final icon file.

## 2. Icon meanings

| Meaning | Icon (intended) | Used for |
|---|---|---|
| Waiting or in progress | Spinner or clock | Saving, committing, approval pending |
| Ready for next scan | Scan frame | Scanner input ready |
| Confirmed | Check in circle | Confirmed outcome only |
| Warning or needs decision | Triangle with exclamation | Shortage, overage, approval required |
| Blocked | Circle with bar | Cannot continue until something is resolved |
| Wrong item or location | Cross in circle | Wrong pallet, wrong position, wrong line |
| Location | Pin | Position, staging, inspection location |
| Pallet | Stacked boxes | Pallet ID and pallet actions |
| Carton | Single box | Carton, breakout, sample |
| Label | Tag | Print or reprint label |
| Inspection | Magnifier | Inspection case or sample |
| Approval | Shield with tick | Supervisor approval request |
| Offline | Cloud with slash | Connection state |

## 3. Receiving states

| State | What happened | Why | Icon | Next action |
|---|---|---|---|---|
| Lot group incomplete | Lot group not yet confirmed | Missing lot number, destination, or count | Warning | "Enter lot number and count" (focus the missing field) |
| Count does not match | Blind count differs from lot total | Count entered does not add up | Warning | "Recount the pallet" or "Send to supervisor" |
| Pallet not on this WRR | Scanned pallet belongs elsewhere | Wrong WRR or wrong item | Cross | "Scan the pallet for this line" |
| Duplicate pallet | Pallet already scanned | Same pallet scanned again | Cross | "Continue to next pallet" |
| Position occupied | Target position already holds a pallet | One pallet per position | Cross | "Choose an empty position" (show suggestions) |
| Position wrong type | Position is not storage or inspection | Wrong location type for this destination | Cross | "Choose a storage position" |
| Pallet placed | Pallet placed in position | Confirmed by server | Check | "Place next pallet" |
| Line ready to confirm | All pallets placed | Placement complete | Check | "Confirm placement" (primary, full width) |
| Line confirmed | Placement committed | Server confirmed | Check | "Next line" |
| Line blocked: no empty position | Pallet cannot be placed | No empty storage position | Blocked | "Hold on staging" or "Ask supervisor" |
| Unwrap split incomplete | Child counts do not add up | Parent count differs | Warning | "Recount and split again" |
| Pallet ID label unreadable | Pallet QR is missing or cannot be read | Pallet cannot be verified for storage or dispatch | Blocked | "Reprint pallet label" or use an authorized manual Pallet ID lookup |
| Label print failed | Label did not print | Printer error | Warning | "Reprint label" (event is recorded; not rolled back) |
| Unknown item | Item not enrolled | Unknown barcode | Blocked | "Ask supervisor to enrol item" |
| Offline commit | Confirm placement cannot be sent | No connection | Offline | "Retry when connected" (scans stay queued) |

## 4. Picking and dispatch states

| State | What happened | Why | Icon | Next action |
|---|---|---|---|---|
| Stop ready | Next stop shown | Pick sequence | Scan frame | "Scan pallet at position" |
| Wrong pallet at position | Scanned pallet is not the one expected | Pallet moved or wrong stop | Cross | "Stop and tell supervisor" |
| Count entry required | Count-level stop | Partial pick from pallet | Pallet | "Confirm count taken" |
| Carton quantity split required | Picked cartons are physically split from a source pallet | Source and destination pallet quantities must conserve | Pallet | "Record split quantity and destination Pallet ID" |
| Stop short | Count below required | Missing stock | Warning | "Request alternate pallet" |
| Alternate awaiting approval | Request sent | Supervisor decision needed | Approval (waiting) | "Continue other stops" |
| Alternate rejected | Supervisor rejected | Decision recorded | Blocked | "Ask supervisor for next step" |
| Stop confirmed | Stop recorded | Server confirmed | Check | "Next stop" |
| Line complete | All stops confirmed and counts add up | Ready for dispatch | Check | "Go to dispatch" |
| Line incomplete at dispatch | Dispatch blocked | Stops do not sum to line quantity | Blocked | "Complete remaining stops" |
| Dispatch wrong line | Scan belongs to another line | Wrong line scanned | Cross | "Scan the pallet for this line" |
| Dispatch confirmed | Dispatch committed | Server confirmed | Check | "Print acknowledgement receipt" |

## 5. Storage and inspection states

| State | What happened | Why | Icon | Next action |
|---|---|---|---|---|
| Pallet detail: sample carton | Carton to be sampled | Inspection request | Magnifier | "Take sample carton" |
| Sample carton moved | Carton in inspection position | Breakout recorded | Check | "Record inspection result" |
| Whole-pallet hold | Pallet moved to inspection | Pallet-wide problem | Magnifier | "Record hold reason" |
| Inspection pass | Stock returned to available | Case closed as pass | Check | "Return to storage" (if carton, return to position) |
| Inspection fail | Stock moved to rejects | Case closed as fail | Warning | "Start return to vendor" |
| Inspection hold | Stock stays quarantined | Supervisor decision pending | Blocked | "Wait for supervisor decision" |
| Quarantined stock | Cannot be picked | Case open | Blocked | "View inspection case" |

## 6. Approval and offline states

| State | What happened | Why | Icon | Next action |
|---|---|---|---|---|
| Approval pending | Request awaits supervisor | Alternate pallet or disposition | Approval | "View request status" |
| Approval approved | Supervisor approved | Decision recorded | Check | "Continue pick" |
| Approval rejected | Supervisor rejected | Decision recorded | Blocked | "Pick another stop or ask supervisor" |
| Self-approval attempted | Requester cannot approve own request | Separation of duties | Blocked | "Ask another supervisor" |
| Offline, queued scan | Scan saved on device | No connection | Offline | "Keep scanning; it will sync" |
| Offline, blocked action | Confirm cannot be sent | Tier 2 action needs connection | Offline | "Reconnect to confirm" |

## 7. Acceptance checks

- Each row above has a test: a Vitest unit test for the message and next action, and a Playwright scanner-simulation test for the floor flow.
- `design-system-auditor` checks icons, contrast, and touch targets before sign-off.
- `error-message-writing-guide.md` wording is used for every message. Final wording is reviewed by the Product Owner.
