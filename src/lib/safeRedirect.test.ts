import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "./safeRedirect";

describe("safeRedirectPath", () => {
  it("keeps same-site paths", () => {
    expect(safeRedirectPath("/orders/abc?x=1")).toBe("/orders/abc?x=1");
  });

  it.each([undefined, null, "", "https://evil.example", "//evil.example", "/\\evil.example", "orders"])(
    "falls back to / for %s",
    (next) => {
      expect(safeRedirectPath(next)).toBe("/");
    },
  );
});
