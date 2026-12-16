import { describe, expect, it } from "vitest";
import { mailboxAddresses } from "./mailboxAddresses";

describe("mailboxAddresses", () => {
  it("numbers mailboxes from 01 and tags them with the first 8 chars of the order id", () => {
    expect(mailboxAddresses("1a2b3c4d-0000-4000-8000-000000000000", "acme.com", 3)).toEqual([
      "mbx-01-1a2b3c4d@acme.com",
      "mbx-02-1a2b3c4d@acme.com",
      "mbx-03-1a2b3c4d@acme.com",
    ]);
  });

  it("produces 50 distinct addresses for the largest order", () => {
    const addresses = mailboxAddresses("ffffffff-0000-4000-8000-000000000000", "x.io", 50);
    expect(new Set(addresses).size).toBe(50);
    expect(addresses[49]).toBe("mbx-50-ffffffff@x.io");
  });
});
