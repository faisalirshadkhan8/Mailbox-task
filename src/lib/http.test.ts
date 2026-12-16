import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/domain/errors";
import { createOrderSchema } from "@/schemas/order";
import { errorResponse, handle } from "./http";

afterEach(() => vi.restoreAllMocks());

describe("errorResponse", () => {
  it("maps an AppError to its status and the single error shape", async () => {
    const res = errorResponse(new AppError("INVALID_TRANSITION", "nope", { from: "ACTIVE" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "INVALID_TRANSITION", message: "nope", details: { from: "ACTIVE" } },
    });
  });

  it.each([
    ["VALIDATION_ERROR", 400],
    ["UNAUTHENTICATED", 401],
    ["FORBIDDEN", 403],
    ["NOT_FOUND", 404],
    ["CONFLICT", 409],
    ["IDEMPOTENCY_KEY_REUSED", 409],
  ] as const)("returns %s as %i", (code, status) => {
    expect(errorResponse(new AppError(code, "x")).status).toBe(status);
  });

  it("turns a ZodError into VALIDATION_ERROR with field errors", async () => {
    const parsed = createOrderSchema.safeParse({ domain: "not a domain", provider: "yahoo", mailboxCount: 51 });
    const res = errorResponse(parsed.error);
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(json.error.details).sort()).toEqual(["domain", "mailboxCount", "provider"]);
  });

  it("hides unknown errors behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("database password is hunter2"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
  });
});

describe("handle", () => {
  it("returns the handler's response, or the mapped error when it throws", async () => {
    const okRoute = handle(async () => Response.json({ data: 1 }));
    const failingRoute = handle(async () => {
      throw new AppError("NOT_FOUND", "missing");
    });
    expect((await okRoute()).status).toBe(200);
    expect((await failingRoute()).status).toBe(404);
  });
});
