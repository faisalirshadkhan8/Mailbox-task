import { parse } from "tldts";

export type DomainNameProblem = "UNKNOWN_TLD" | "SUFFIX_ONLY";

export function domainNameProblem(domain: string): DomainNameProblem | null {
  const parsed = parse(domain);
  if (!parsed.isIcann) return "UNKNOWN_TLD";
  if (!parsed.domain) return "SUFFIX_ONLY";
  return null;
}
