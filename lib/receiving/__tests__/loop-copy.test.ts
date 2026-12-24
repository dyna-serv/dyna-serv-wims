// Unit tests for the receiving line loop user-facing copy (lib/receiving/loop-copy.ts).
// Source of truth: specs/00-steering/error-message-writing-guide.md
//   - What happened / Why / Next action
//   - no raw SQL, constraint names, capability codes or implementation details
//   - success copy states a confirmed outcome and the next useful action
import { describe, expect, it } from "vitest";
import { LOOP_COPY, LOOP_SUCCESS, loopMessage, type LoopErrorCode } from "../loop-copy";

const codes = Object.keys(LOOP_COPY) as LoopErrorCode[];

// Codes the actions return (receiving-loop.ts). Every one of them must have copy.
const ACTION_CODES: LoopErrorCode[] = [
  "forbidden", "network_restricted", "not_found", "invalid_status", "line_committed", "item_not_enrolled", "spq_invalid",
  "invalid_input", "invalid_lot_number", "invalid_count", "invalid_destination", "invalid_pallet_id", "duplicate_pallet",
  "over_quantity", "pallet_not_on_line", "split_invalid", "split_count_mismatch", "split_after_placement",
  "has_child_pallets", "count_required", "position_not_found", "position_inactive", "position_wrong_type",
  "position_occupied", "over_capacity", "missing_not_placeable", "no_pallets", "unplaced_pallets",
  "presence_attestation_required", "idempotency_key_required", "idempotency_key_conflict", "lot_groups_invalid",
  // receiving-loop.ts:913 — each lot group's stored carton count must equal the
  // sum of its staged scans. The guard and its copy shipped together; this list
  // is maintained by hand and was not updated with them.
  "lot_group_counts_mismatch",
  "expiry_blocks_storage", "expiry_acknowledgement_required", "expiry_policy_unavailable", "expiry_date_required", "expiry_date_invalid", "stale_state",
  "action_failed", "commit_failed",
  // added in the 0081 fix round
  "position_claimed", "read_access_missing", "client_request_id_required", "commit_outcome_unknown",
];

const FORBIDDEN_DETAIL = /(receiving\.(scan|confirm|view)|constraint|violates|relation "|pg_|sqlstate|23505|40001|rls|row-level|uuid|\bsql\b|stack|undefined|\bnull\b|\[object)/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

describe("LOOP_COPY (error-message-writing-guide)", () => {
  it("has copy for every code the actions can return", () => {
    for (const c of ACTION_CODES) expect(LOOP_COPY[c], c).toBeDefined();
  });
  it("has no copy entries beyond the codes the actions can return", () => {
    expect([...codes].sort()).toEqual([...ACTION_CODES].sort());
  });

  it.each(codes)("%s has non-empty what / why / next, each a full sentence", (code) => {
    const { what, why, next } = LOOP_COPY[code];
    for (const part of [what, why, next]) {
      expect(part.trim().length).toBeGreaterThan(5);
      expect(part).toMatch(/[.]$/);
      expect(part).toBe(part.trim());
    }
  });

  it.each(codes)("%s exposes no SQL, constraint, capability code or placeholder text", (code) => {
    expect(loopMessage(code)).not.toMatch(FORBIDDEN_DETAIL);
  });

  it.each(codes)("%s has no emoji, exclamation mark or blame wording", (code) => {
    const m = loopMessage(code);
    expect(m).not.toMatch(EMOJI);
    expect(m).not.toContain("!");
    expect(m).not.toMatch(/\b(oops|sorry|invalid user|you failed|your fault)\b/i);
  });

  it.each(codes)("%s joins what, why and next in that order", (code) => {
    const { what, why, next } = LOOP_COPY[code];
    expect(loopMessage(code)).toBe(`${what} ${why} ${next}`);
  });

  it("commit failures state that nothing was stored (no implied partial success)", () => {
    expect(loopMessage("commit_failed")).toMatch(/nothing was stored/i);
    expect(loopMessage("unplaced_pallets")).toMatch(/stays open/i);
  });

  it("commit_outcome_unknown does not claim either outcome: it says the line may or may not be confirmed, to refresh, and that repeating the same request is safe", () => {
    const m = loopMessage("commit_outcome_unknown");
    expect(m).toMatch(/may or may not have been confirmed/i);
    expect(m).toMatch(/refresh/i);
    expect(m).toMatch(/same request is safe to repeat/i);
    expect(m).not.toMatch(/nothing was stored/i);
    expect(m).not.toMatch(/was not confirmed/i);
  });

  it("commit_failed (a known rollback) and commit_outcome_unknown (ambiguous) are distinct messages", () => {
    expect(loopMessage("commit_failed")).not.toBe(loopMessage("commit_outcome_unknown"));
  });

  it("position_claimed explains another open line holds the position and what to do next", () => {
    const m = loopMessage("position_claimed");
    expect(m).toMatch(/another receiving line/i);
    expect(m).toMatch(/choose another empty position/i);
  });

  it("read_access_missing names no capability code and points to an administrator or supervisor", () => {
    const m = loopMessage("read_access_missing");
    expect(m).not.toMatch(/\b(receiving|items|locations)\.(view|read)\b/);
    expect(m).toMatch(/administrator|supervisor/i);
  });

  it("client_request_id_required tells the user to refresh and try again, with no technical wording", () => {
    const m = loopMessage("client_request_id_required");
    expect(m).toMatch(/refresh/i);
    expect(m).not.toMatch(/uuid|header|payload|clientRequestId/i);
  });

  it("expiry_date_required says the perishable line has no expiry date and where to add it", () => {
    const { what, why, next } = LOOP_COPY.expiry_date_required;
    expect(what).toMatch(/not confirmed/i);
    expect(why).toMatch(/expires/i);
    expect(why).toMatch(/no expiry date/i);
    expect(next).toMatch(/enter the expiry date/i);
    expect(next).toMatch(/supervisor/i);
    expect(loopMessage("expiry_date_required")).not.toMatch(/\d/);
  });

  it("expiry_date_invalid says the date is not a valid date and to correct it, without the policy wording", () => {
    const { what, why, next } = LOOP_COPY.expiry_date_invalid;
    expect(what).toMatch(/not confirmed/i);
    expect(why).toMatch(/not a valid date/i);
    expect(next).toMatch(/correct the expiry date/i);
    expect(next).toMatch(/supervisor/i);
    expect(loopMessage("expiry_date_invalid")).not.toMatch(/\d|rules|settings|policy/i);
  });

  it("expiry_policy_unavailable now only means the policy could not be read, and is distinct from the date codes", () => {
    expect(loopMessage("expiry_policy_unavailable")).toMatch(/rules could not be read/i);
    const set = new Set(["expiry_policy_unavailable", "expiry_date_required", "expiry_date_invalid"].map((c) => loopMessage(c as LoopErrorCode)));
    expect(set.size).toBe(3);
  });

  it("the new expiry codes contain no numbers and no Postgres wording", () => {
    for (const c of ["expiry_date_required", "expiry_date_invalid"] as const) {
      const m = loopMessage(c);
      expect(m).not.toMatch(/\d/);
      expect(m).not.toMatch(/postgres|date column|invalid input syntax|out of range|infinity|timestamp|\bdate type\b/i);
    }
  });

  it("invalid_pallet_id says clients cannot invent ids and sends vendor labels to the vendor reference", () => {
    expect(loopMessage("invalid_pallet_id")).toMatch(/vendor reference/i);
  });

  it("no_pallets is only for a line with nothing counted at all", () => {
    expect(loopMessage("no_pallets")).toMatch(/nothing has been counted/i);
    expect(loopMessage("no_pallets")).toMatch(/missing/i);
  });

  it("never claims success inside an error message", () => {
    for (const c of codes) expect(loopMessage(c)).not.toMatch(/\b(confirmed successfully|success|saved successfully)\b/i);
  });
});

describe("LOOP_SUCCESS (confirmed-outcome copy)", () => {
  it("names the pallet and gives the next action when counted", () => {
    const m = LOOP_SUCCESS.palletCounted("DSGC-PLT-20261210-000001");
    expect(m).toContain("DSGC-PLT-20261210-000001");
    expect(m).toMatch(/counted/i);
  });
  it("names the pallet when removed", () => {
    expect(LOOP_SUCCESS.palletRemoved("DSGC-PLT-20261210-000002")).toContain("DSGC-PLT-20261210-000002");
  });
  it("pluralises the split count", () => {
    expect(LOOP_SUCCESS.palletSplit(1)).toMatch(/1 child pallet\b(?!s)/);
    expect(LOOP_SUCCESS.palletSplit(3)).toMatch(/3 child pallets/);
  });
  it("names pallet and position when placed", () => {
    const m = LOOP_SUCCESS.palletPlaced("DSGC-PLT-20261210-000003", "A01-1");
    expect(m).toContain("DSGC-PLT-20261210-000003");
    expect(m).toContain("A01-1");
  });
  it("states the carton count and pluralises when the line is confirmed", () => {
    expect(LOOP_SUCCESS.lineConfirmed(1)).toMatch(/1 carton\b(?!s)/);
    expect(LOOP_SUCCESS.lineConfirmed(7)).toMatch(/7 cartons/);
  });
  it("says nothing was stored twice on a replay (never claims a second write)", () => {
    expect(LOOP_SUCCESS.lineAlreadyConfirmed).toMatch(/already confirmed/i);
    expect(LOOP_SUCCESS.lineAlreadyConfirmed).toMatch(/nothing was stored a second time/i);
  });
  it("success copy contains no exclamation marks or emoji", () => {
    const all = [
      LOOP_SUCCESS.palletCounted("X"), LOOP_SUCCESS.palletRemoved("X"), LOOP_SUCCESS.palletSplit(2),
      LOOP_SUCCESS.palletPlaced("X", "Y"), LOOP_SUCCESS.lineConfirmed(2), LOOP_SUCCESS.lineAlreadyConfirmed,
    ];
    for (const m of all) {
      expect(m).not.toContain("!");
      expect(m).not.toMatch(EMOJI);
    }
  });
});
