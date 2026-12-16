import { describe, expect, it } from "vitest";
import { orderListQuerySchema } from "./orderList";

describe("orderListQuerySchema", () => {
  it("parses valid filters and page", () => {
    expect(orderListQuerySchema.parse({ status: "FAILED", provider: "GOOGLE", page: "3" })).toEqual({
      status: "FAILED",
      provider: "GOOGLE",
      page: 3,
    });
  });

  it("defaults to no filters and page 1", () => {
    expect(orderListQuerySchema.parse({})).toEqual({ status: undefined, provider: undefined, page: 1 });
  });

  it("ignores invalid or blank values instead of failing the page", () => {
    expect(orderListQuerySchema.parse({ status: "BOGUS", provider: "", page: "-2" })).toEqual({
      status: undefined,
      provider: undefined,
      page: 1,
    });
    expect(orderListQuerySchema.parse({ page: "abc" }).page).toBe(1);
  });

  it("takes the first value when a param is repeated", () => {
    expect(orderListQuerySchema.parse({ status: ["ACTIVE", "FAILED"] }).status).toBe("ACTIVE");
  });
});
