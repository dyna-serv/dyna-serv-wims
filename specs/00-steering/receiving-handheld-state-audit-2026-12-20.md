# Receiving handheld flow and state audit — 2026-12-20

Scope: the approved pallet receiving flow in `specs/07-incoming-receiving/`, Steps 1–4. This records a UI/state audit and does not change receiving transaction rules.

## Step and touchpoint review

| Step | Main task and hierarchy | Search, scan, and touchpoints | Empty, pending, and failure behavior |
|---|---|---|---|
| 1. Pallet grouping | One compact shipment progress summary; add item/lot, enter cartons; optional pallet measurements remain collapsed. | Item/lot combobox filters expected WRR lines, has keyboard active-option support, 56px controls, and a no-match message. Save buttons report pending state. | No items, invalid lines, unallocated cartons, and save errors have visible next steps. Unexpected route read/render errors get a safe retry and Receiving queue path. |
| 2. Location assignment | One item/lot allocation group at a time; location and cartons together; split allocation remains explicit. | Location combobox has searchable suggestions, keyboard navigation, scan-label matching, capacity availability and 56px option/control targets. | No configured/eligible location and incomplete allocation block continuation with an explanation. Stale or conflicting location/capacity saves map to actionable messages. Route loading/error states are provided. |
| 3. Pallet QR | One generated Pallet ID QR per physical pallet; print preview keeps its approved 50mm label contract. | Print current label and, when multiple staged pallets exist, print all staged labels in one print job. Buttons and continue action have 56px targets. QR encodes the actual Pallet ID. | Route loading/errors use safe status and retry/queue navigation. Invalid/stale records retain the protected not-found behavior. |
| 4. Confirmation | Show Pallet ID and one scan control first; contents/destination can be reviewed and expand after verification. | Supports keyboard/wedge scan and the camera scanner. Camera startup, permission, disabled-format, no-device, retry, and fallback states use clear next actions; audio and haptic preferences stay centralized without a duplicate receiving beep. Confirmation action reports pending state and requires a verified matching pallet ID. | Mismatch, network, access, stale record, unavailable location, capacity, expiry, and commit failures use workflow messages with next actions. Unexpected errors show a safe retry and Receiving queue path. |

## Guidance and limits

The current approved receiving design and `specs/00-steering/error-message-writing-guide.md` were reviewed. The design records Apple HIG Layout, Accessibility, Buttons, Inputs, Feedback, Navigation, and Search topics, plus the approved floor-first steering plan and UI kit guidance. Those principles are applied as web patterns; no Apple-platform conformance is claimed.

The live deployed app was inspected read-only on the current in-progress WRR. Its deployed grouping view still showed repeated shipment totals; local source changes simplify the grouping summary. The deployed build does not include these unpushed local changes. No receipt was started, saved, printed, scanned, or posted during this audit.

## Verification

- Existing workflow component tests are run for the touched grouping, location, and QR scanner components.
- ESLint is run on the touched route and component files.
- `git diff --check` is run before commit.