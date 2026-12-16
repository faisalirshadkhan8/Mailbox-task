import { z } from "zod";

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const createOrderSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(HOSTNAME, "Must be a domain name like example.com"),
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
