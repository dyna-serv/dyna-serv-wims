# Approved Amendment — Receiving Visual Workspace

Status: **Approved 2026-12-16 — Product Owner and second approval conveyed by User.**

Scope: `07-incoming-receiving` and the shared receiving presentation components.

## Contract

The Receiving module gains a unified four-step visual workspace:

1. Pallet grouping
2. Location assignment
3. Pallet QR generation
4. Storage confirmation

The stepper and visual cards are presentation layers over the existing receiving
draft, label, placement, split, and reconciliation routes. Existing server
commands, permissions, RLS, inventory balances, carton identities, and audit
events remain authoritative.

Each pallet remains assigned to one committed destination. A different physical
destination requires the existing recorded split/child-pallet workflow. The
visual before/after comparison represents that recorded split and does not add a
second location allocation ledger.

Pallet QR generation remains one QR per physical pallet. Placement continues to
verify the pallet QR and destination and commit the pallet contents, balances,
carton identities, and receiving records atomically. The QR step is a guided
presentation step, not a separate inventory commit.

## Visual requirements

- Reusable React/SVG pallet illustrations show semi-isometric carton blocks,
  wooden pallet shading, exact quantities, and a stable item-color legend.
- Selecting a legend item highlights its representative cartons and dims other
  items; text labels and quantities remain available without color perception.
- Representative blocks are capped for large quantities; displayed numbers are
  always exact and the illustration never claims to show physical stacking.
- Pallet grouping, label, placement, split, and confirmation surfaces reuse the
  same illustration, item colors, spacing, and stepper.
- The stepper shows completed checks, connecting progress lines, and an active
  navy step without horizontal overflow at narrow widths.
- Motion respects reduced-motion preferences and controls remain keyboard
  accessible.

## Required verification

- Mixed-item pallets render one consistent legend and exact carton/unit totals.
- Editing quantities updates the illustration and totals immediately.
- Split preview conserves parent carton and unit totals across both child views.
- Reprinting keeps one Pallet ID and one QR identity.
- Placement and reconciliation continue to use the existing authoritative
  transaction path.
