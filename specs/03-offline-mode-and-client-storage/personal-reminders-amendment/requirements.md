# Personal Reminders — Offline Behavior Amendment

Status: Approved
Updated: 2026-12-16
Depends on: Approved `03-offline-mode-and-client-storage`; `01-core-data-model/personal-reminders-amendment`; `02-rbac-roles/personal-reminders-amendment`.

## Requirements

1. Personal reminder read, create, edit, completion toggle, and delete are Tier 2, online-only operations.
2. The application SHALL NOT cache reminder records for offline use, enqueue reminder mutations, or replay them on reconnect. Reminder actions are not added to the Tier 1 offline outbox.
3. When offline, the UI SHALL show reminders as unavailable rather than imply cached/current status. Create/edit/complete/delete SHALL be blocked with the shared online-required state, preserving unsaved user input where safe.
4. Reconnection SHALL NOT automatically submit a blocked reminder mutation. The user must retry while online; server authorization and RLS are re-evaluated on each attempt.
5. Reminder operations SHALL NOT change the approved Tier 1 set or any warehouse scan/sync conflict behavior.

## Acceptance

- Offline reads expose no cached reminder data as current.
- Each reminder mutation is rejected before it enters any offline queue.
- No pending reminder operation is replayed after reconnect.
- Online retry resolves the current session and passes through self-only RLS.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.
