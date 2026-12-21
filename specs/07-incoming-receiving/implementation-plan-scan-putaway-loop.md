# Pallet Scan and Putaway Loop

Status: Approved implementation reference, 2026-12-17.

1. Finalize physical pallet manifest and one eligible destination; split into child pallets first when destinations differ.
2. Server issues one stable Pallet ID. Render the 2×2 label with ID-only QR; printing does not post stock.
3. Operator prints, applies, and visually checks the label.
4. Scan Pallet ID, then assigned location. Show expected/scanned IDs and the live item/lot/count manifest.
5. Confirm the pallet and quantity attestation. The server revalidates authorization, source, location, capacity, manifest, quantity conservation, current versions, and idempotency.
6. Atomic success posts pallet contents, balances, transactions, and events. Then show the next pallet or WRR reconciliation.
7. Wrong/duplicate/stale scans, invalid destinations, count mismatch, printer/network failure, and stale state keep the draft available for correction and never imply stock was committed.

Use labeled scanner-ready inputs and accessible manual recovery where appropriate. Keep one floor action prominent and follow the canonical error-message guide.
