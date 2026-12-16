import { describe, expect, it } from "vitest";
import { canonicalOrderRequest, requestHash } from "./orderRequest";

const base = { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 } as const;

describe("requestHash", () => {
  it("is the same for requests that differ only in domain case or surrounding whitespace", () => {
    expect(requestHash({ ...base, domain: "  ACME.Com " })).toBe(requestHash(base));
  });

  it("changes when anything meaningful changes", () => {
    const h = requestHash(base);
    expect(requestHash({ ...base, domain: "acme.org" })).not.toBe(h);
    expect(requestHash({ ...base, provider: "MICROSOFT" })).not.toBe(h);
    expect(requestHash({ ...base, mailboxCount: 4 })).not.toBe(h);
  });

  it("is a sha256 hex digest", () => {
    expect(requestHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("canonicalOrderRequest", () => {
  it("lowercases and trims the domain and leaves the rest alone", () => {
    expect(canonicalOrderRequest({ ...base, domain: " Acme.COM " })).toEqual(base);
  });
});
