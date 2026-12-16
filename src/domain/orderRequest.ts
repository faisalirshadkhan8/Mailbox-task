import { createHash } from "node:crypto";
import type { ProviderName } from "./types";

export interface OrderRequest {
  domain: string;
  provider: ProviderName;
  mailboxCount: number;
}

export function canonicalOrderRequest(req: OrderRequest): OrderRequest {
  return {
    domain: req.domain.trim().toLowerCase(),
    provider: req.provider,
    mailboxCount: req.mailboxCount,
  };
}

export function requestHash(req: OrderRequest): string {
  const c = canonicalOrderRequest(req);
  const canonical = JSON.stringify([c.domain, c.provider, c.mailboxCount]);
  return createHash("sha256").update(canonical).digest("hex");
}
