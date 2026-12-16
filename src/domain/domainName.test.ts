import { describe, expect, it } from "vitest";
import { domainNameProblem } from "./domainName";

describe("domainNameProblem", () => {
  it.each(["acme.com", "globex.io", "initech.dev", "mail.acme.com", "shop.co.uk"])("accepts %s", (domain) => {
    expect(domainNameProblem(domain)).toBeNull();
  });

  it.each(["xyz.urjrj", "example.local", "foo.bar.baz"])("rejects %s as an unknown top-level domain", (domain) => {
    expect(domainNameProblem(domain)).toBe("UNKNOWN_TLD");
  });

  it("rejects a bare public suffix such as co.uk", () => {
    expect(domainNameProblem("co.uk")).toBe("SUFFIX_ONLY");
  });
});
