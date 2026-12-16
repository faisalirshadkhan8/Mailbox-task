import { describe, expect, it } from "vitest";
import { deriveOutcome, failureSummary } from "./orderOutcome";

describe("deriveOutcome", () => {
  it("is ACTIVE when every mailbox is ACTIVE", () => {
    expect(deriveOutcome(["ACTIVE"])).toBe("ACTIVE");
    expect(deriveOutcome(["ACTIVE", "ACTIVE", "ACTIVE"])).toBe("ACTIVE");
  });

  it("is FAILED when any mailbox FAILED", () => {
    expect(deriveOutcome(["ACTIVE", "FAILED", "ACTIVE"])).toBe("FAILED");
    expect(deriveOutcome(["FAILED"])).toBe("FAILED");
  });

  it("never reports ACTIVE for a mailbox still PENDING, or for no mailboxes at all", () => {
    expect(deriveOutcome(["ACTIVE", "PENDING"])).toBe("FAILED");
    expect(deriveOutcome([])).toBe("FAILED");
  });
});

describe("failureSummary", () => {
  it("counts every mailbox that isn't ACTIVE", () => {
    expect(failureSummary(["ACTIVE", "FAILED", "FAILED", "ACTIVE", "ACTIVE"])).toBe("2/5 mailboxes failed");
    expect(failureSummary(["FAILED", "PENDING"])).toBe("2/2 mailboxes failed");
  });
});
