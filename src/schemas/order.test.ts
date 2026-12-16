import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createOrderSchema } from "./order";

const valid = { domain: "acme.com", provider: "google", mailboxCount: 3 };

function domainErrors(domain: string): string[] | undefined {
  const result = createOrderSchema.safeParse({ ...valid, domain });
  return result.success ? undefined : z.flattenError(result.error).fieldErrors.domain;
}

describe("createOrderSchema domain", () => {
  it("normalises case and spaces, and accepts real domains", () => {
    expect(createOrderSchema.parse({ ...valid, domain: "  Shop.CO.uk " }).domain).toBe("shop.co.uk");
  });

  it("rejects a malformed domain with a single format message", () => {
    expect(domainErrors("not a domain")).toEqual(["Must be a domain name like example.com"]);
  });

  it("rejects a well-formed domain whose top-level domain does not exist", () => {
    expect(domainErrors("xyz.urjrj")).toEqual(['".urjrj" is not a real top-level domain']);
  });

  it("rejects a bare public suffix", () => {
    expect(domainErrors("co.uk")).toEqual(["Enter your own domain, not just a suffix like co.uk"]);
  });
});
