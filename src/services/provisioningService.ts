import { randomUUID } from "node:crypto";
import { deriveOutcome, failureSummary, type ProvisioningOutcome } from "@/domain/orderOutcome";
import { assertTransition } from "@/domain/orderStateMachine";
import type { MailboxStatus } from "@/domain/types";
import { withTimeout } from "@/lib/timeout";
import type { ProviderRegistry } from "@/providers/registry";
import type { MailboxProvider } from "@/providers/types";
import {
  claimNextPending,
  failExpiredLeases,
  finishProvisioning,
  recordMailboxResult,
  type MailboxResult,
} from "@/repositories/provisioningRepository";

export const LEASE_EXPIRED_REASON = "lease expired";

export interface ProvisioningDeps {
  workerId: string;
  leaseSeconds: number;
  callTimeoutMs: number;
  providers: ProviderRegistry;
  shouldStop?: () => boolean;
  log?: (message: string) => void;
}

export type ProcessResult =
  | { kind: "idle" }
  | { kind: "finished"; orderId: string; outcome: ProvisioningOutcome }
  | { kind: "lease_lost"; orderId: string }
  | { kind: "stopped"; orderId: string };

export async function reapExpiredLeases(workerId: string): Promise<string[]> {
  assertTransition("PROVISIONING", "FAILED", "SYSTEM");
  return failExpiredLeases(workerId, LEASE_EXPIRED_REASON);
}

export async function processNextOrder(deps: ProvisioningDeps): Promise<ProcessResult> {
  const log = deps.log ?? (() => {});
  assertTransition("PENDING", "PROVISIONING", "SYSTEM");

  const claimed = await claimNextPending(deps.workerId, randomUUID(), deps.leaseSeconds);
  if (!claimed) return { kind: "idle" };

  const { order, claimToken, mailboxes } = claimed;
  const provider = deps.providers[order.provider];
  const statuses: MailboxStatus[] = [];
  log(`claimed ${order.id} (${order.provider}, ${order.domain}, ${mailboxes.length} mailboxes, attempt ${order.attempts})`);

  for (const mailbox of mailboxes) {
    if (mailbox.status === "ACTIVE") {
      statuses.push("ACTIVE");
      continue;
    }
    if (deps.shouldStop?.()) {
      log(`stopping; ${order.id} stays PROVISIONING until its lease expires`);
      return { kind: "stopped", orderId: order.id };
    }

    const result = await createMailbox(deps, provider, mailbox.id, mailbox.address, order.domain);
    if (!(await recordMailboxResult(mailbox.id, claimToken, result))) {
      log(`lease lost on ${order.id}; discarding this run`);
      return { kind: "lease_lost", orderId: order.id };
    }
    statuses.push(result.status);
    log(`  ${mailbox.address}: ${result.status === "ACTIVE" ? `ACTIVE (${result.providerRef})` : `FAILED (${result.error})`}`);
  }

  const outcome = deriveOutcome(statuses);
  assertTransition("PROVISIONING", outcome, "SYSTEM");
  const reason = outcome === "FAILED" ? failureSummary(statuses) : null;
  if (!(await finishProvisioning(order.id, claimToken, deps.workerId, outcome, reason))) {
    log(`lease lost on ${order.id} before finishing; discarding this run`);
    return { kind: "lease_lost", orderId: order.id };
  }
  log(`${order.id} -> ${outcome}${reason ? ` (${reason})` : ""}`);
  return { kind: "finished", orderId: order.id, outcome };
}

async function createMailbox(
  deps: ProvisioningDeps,
  provider: MailboxProvider,
  mailboxId: string,
  address: string,
  domain: string,
): Promise<MailboxResult> {
  try {
    const result = await withTimeout(
      provider.createMailbox({ idempotencyKey: mailboxId, address, domain }),
      deps.callTimeoutMs,
    );
    return result.ok ? { status: "ACTIVE", providerRef: result.providerRef } : { status: "FAILED", error: result.error };
  } catch (err) {
    return { status: "FAILED", error: err instanceof Error ? err.message : "Unknown provider error" };
  }
}
