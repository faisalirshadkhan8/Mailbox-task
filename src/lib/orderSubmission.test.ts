import { describe, expect, it } from "vitest";
import { idempotencyHeaderSchema } from "@/schemas/order";
import { classifySubmitResponse, newIdempotencyKey, shouldRotateKey } from "./orderSubmission";

describe("classifySubmitResponse", () => {
  it("recognises a new order and a replay", () => {
    expect(classifySubmitResponse(201, { data: { id: "o1" } })).toEqual({ kind: "created", orderId: "o1" });
    expect(classifySubmitResponse(200, { data: { id: "o1" } })).toEqual({ kind: "replayed", orderId: "o1" });
  });

  it("reads field errors from a validation error", () => {
    const body = { error: { code: "VALIDATION_ERROR", message: "Invalid input", details: { domain: ["Bad domain"] } } };
    expect(classifySubmitResponse(400, body)).toEqual({
      kind: "invalid",
      message: "Invalid input",
      fieldErrors: { domain: ["Bad domain"] },
    });
  });

  it("points at the existing order when the key was used for different details", () => {
    const body = { error: { code: "IDEMPOTENCY_KEY_REUSED", message: "Used", details: { orderId: "o9" } } };
    expect(classifySubmitResponse(409, body)).toEqual({ kind: "key_reused", message: "Used", existingOrderId: "o9" });
  });

  it("treats 401 as signed out and anything else as retryable", () => {
    expect(classifySubmitResponse(401, { error: { code: "UNAUTHENTICATED" } }).kind).toBe("signed_out");
    expect(classifySubmitResponse(409, { error: { code: "CONFLICT", message: "retry" } })).toEqual({
      kind: "retryable",
      message: "retry",
    });
    expect(classifySubmitResponse(500, null).kind).toBe("retryable");
  });
});

describe("idempotency key rotation", () => {
  it("rotates only once the server has stored an order for the key", () => {
    expect(shouldRotateKey("created")).toBe(true);
    expect(shouldRotateKey("replayed")).toBe(true);
    expect(shouldRotateKey("key_reused")).toBe(true);
  });

  it("keeps the key when nothing was stored or the outcome is unknown, so a resubmit replays", () => {
    expect(shouldRotateKey("invalid")).toBe(false);
    expect(shouldRotateKey("signed_out")).toBe(false);
    expect(shouldRotateKey("retryable")).toBe(false);
    expect(shouldRotateKey("network_error")).toBe(false);
  });

  it("generates keys the API accepts, different every time", () => {
    const a = newIdempotencyKey();
    const b = newIdempotencyKey();
    expect(a).not.toBe(b);
    expect(() => idempotencyHeaderSchema.parse({ "Idempotency-Key": a })).not.toThrow();
  });
});
