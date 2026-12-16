import { z } from "zod";
import { domainNameProblem } from "@/domain/domainName";

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const createOrderSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(HOSTNAME, { error: "Must be a domain name like example.com", abort: true })
    .superRefine((domain, ctx) => {
      const problem = domainNameProblem(domain);
      if (problem === "UNKNOWN_TLD") {
        ctx.addIssue({ code: "custom", message: `".${domain.split(".").pop()}" is not a real top-level domain` });
      } else if (problem === "SUFFIX_ONLY") {
        ctx.addIssue({ code: "custom", message: "Enter your own domain, not just a suffix like co.uk" });
      }
    }),
  provider: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(["GOOGLE", "MICROSOFT"], { error: "Must be google or microsoft" })),
  mailboxCount: z
    .number({ error: "Must be a number" })
    .int("Must be a whole number")
    .min(1, "Must be at least 1")
    .max(50, "Must be at most 50"),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const idempotencyHeaderSchema = z.object({
  "Idempotency-Key": z
    .string({ error: "Idempotency-Key header is required" })
    .regex(/^[A-Za-z0-9_-]{8,128}$/, "Must be 8-128 letters, digits, '-' or '_'"),
});
