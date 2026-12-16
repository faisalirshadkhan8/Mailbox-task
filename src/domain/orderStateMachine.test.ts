import { describe, expect, it } from "vitest";
import { AppError } from "./errors";
import { assertTransition, canTransition, type FromStatus } from "./orderStateMachine";
import { ACTOR_TYPES, ORDER_STATUSES, type ActorType, type OrderStatus } from "./types";

// Written out by hand, not read from TRANSITIONS, so a wrong table entry fails the test.
const EXPECTED_VALID: ReadonlyArray<[FromStatus, OrderStatus, ActorType]> = [
  [null, "PENDING", "CUSTOMER"],
  ["PENDING", "PROVISIONING", "SYSTEM"],
  ["PROVISIONING", "ACTIVE", "SYSTEM"],
  ["PROVISIONING", "FAILED", "SYSTEM"],
  ["FAILED", "PENDING", "ADMIN"],
];

const FROM_STATES: FromStatus[] = [null, ...ORDER_STATUSES];
const label = (s: FromStatus) => s ?? "(new)";
const isExpectedValid = (from: FromStatus, to: OrderStatus, actor: ActorType) =>
  EXPECTED_VALID.some(([f, t, a]) => f === from && t === to && a === actor);

const ALL_CASES = FROM_STATES.flatMap((from) =>
  ORDER_STATUSES.flatMap((to) =>
    ACTOR_TYPES.map((actor) => ({ from, to, actor, valid: isExpectedValid(from, to, actor) })),
  ),
);

function captureError(fn: () => void): AppError {
  try {
    fn();
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error("expected assertTransition to throw");
}

describe("order state machine", () => {
  it("covers all 60 combinations, 5 of them valid", () => {
    expect(ALL_CASES).toHaveLength(60);
    expect(ALL_CASES.filter((c) => c.valid)).toHaveLength(5);
  });

  describe.each(ALL_CASES.filter((c) => c.valid))("allows $actor: $from → $to", ({ from, to, actor }) => {
    it("canTransition is true and assertTransition does not throw", () => {
      expect(canTransition(from, to, actor)).toBe(true);
      expect(() => assertTransition(from, to, actor)).not.toThrow();
    });
  });

  it.each(ALL_CASES.filter((c) => !c.valid).map((c) => ({ ...c, fromLabel: label(c.from) })))(
    "rejects $actor: $fromLabel → $to with INVALID_TRANSITION",
    ({ from, to, actor }) => {
      expect(canTransition(from, to, actor)).toBe(false);
      const err = captureError(() => assertTransition(from, to, actor));
      expect(err.code).toBe("INVALID_TRANSITION");
      expect(err.details).toMatchObject({ from, to, actor });
    },
  );

  it("treats ACTIVE as terminal: nobody can move an ACTIVE order anywhere", () => {
    for (const to of ORDER_STATUSES) {
      for (const actor of ACTOR_TYPES) {
        expect(canTransition("ACTIVE", to, actor)).toBe(false);
      }
    }
  });

  it("rejects same-state moves", () => {
    for (const s of ORDER_STATUSES) {
      for (const actor of ACTOR_TYPES) {
        expect(canTransition(s, s, actor)).toBe(false);
      }
    }
  });

  it("only lets an admin retry: the worker cannot move FAILED back to PENDING", () => {
    const err = captureError(() => assertTransition("FAILED", "PENDING", "SYSTEM"));
    expect(err.details).toMatchObject({ reason: "ACTOR_NOT_ALLOWED" });
  });

  it("only lets the worker provision: an admin cannot force PENDING → PROVISIONING or → ACTIVE", () => {
    expect(captureError(() => assertTransition("PENDING", "PROVISIONING", "ADMIN")).details).toMatchObject({
      reason: "ACTOR_NOT_ALLOWED",
    });
    expect(captureError(() => assertTransition("PROVISIONING", "ACTIVE", "ADMIN")).details).toMatchObject({
      reason: "ACTOR_NOT_ALLOWED",
    });
  });

  it("gives customers no transitions after creating the order", () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        expect(canTransition(from, to, "CUSTOMER")).toBe(false);
      }
    }
  });

  it("explains a transition that doesn't exist (skipping PROVISIONING)", () => {
    const err = captureError(() => assertTransition("PENDING", "ACTIVE", "SYSTEM"));
    expect(err.details).toMatchObject({ reason: "NO_SUCH_TRANSITION" });
    expect(err.message).toBe("Cannot move an order from PENDING to ACTIVE");
  });
});
