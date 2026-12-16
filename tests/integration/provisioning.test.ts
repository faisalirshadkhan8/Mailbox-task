import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/domain/types";
import type { ProviderRegistry } from "@/providers/registry";
import type { CreateMailboxInput, CreateMailboxResult, MailboxProvider } from "@/providers/types";
import { createOrder } from "@/services/orderService";
import { processNextOrder, reapExpiredLeases, type ProvisioningDeps } from "@/services/provisioningService";
import { createCustomer, prisma, resetDatabase } from "./fixtures";

type Step = "ok" | "fail" | "hang" | "throw";

function scriptedProvider(steps: Step[] = [], onCall?: (input: CreateMailboxInput) => Promise<void>) {
  const calls: CreateMailboxInput[] = [];
  const provider: MailboxProvider = {
    name: "GOOGLE",
    async createMailbox(input): Promise<CreateMailboxResult> {
      calls.push(input);
      await onCall?.(input);
      const step = steps[calls.length - 1] ?? "ok";
      if (step === "hang") return new Promise(() => {});
      if (step === "throw") throw new Error("connection reset by provider");
      if (step === "fail") return { ok: false, error: "quota exceeded" };
      return { ok: true, providerRef: `ref-${calls.length}` };
    },
  };
  return { provider, calls };
}

function deps(provider: MailboxProvider, overrides: Partial<ProvisioningDeps> = {}): ProvisioningDeps {
  const providers: ProviderRegistry = { GOOGLE: provider, MICROSOFT: provider };
  return { workerId: "worker-test", leaseSeconds: 300, callTimeoutMs: 1000, providers, ...overrides };
}

async function auditTrail(orderId: string) {
  const rows = await prisma.auditLog.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => `${r.fromStatus ?? "none"}->${r.toStatus}:${r.actorType}${r.reason ? `:${r.reason}` : ""}`);
}

let alice: Actor;

beforeEach(async () => {
  await resetDatabase();
  alice = await createCustomer("alice@test.local");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("provisioning worker against real Postgres", () => {
  it("provisions every mailbox and moves the order to ACTIVE with a full audit trail", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 }, "key-ok-01");
    const { provider, calls } = scriptedProvider();

    expect(await processNextOrder(deps(provider))).toEqual({ kind: "finished", orderId: order.id, outcome: "ACTIVE" });

    expect(calls.map((c) => c.address.slice(0, 6))).toEqual(["mbx-01", "mbx-02", "mbx-03"]);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { mailboxes: true } });
    expect(calls.map((c) => c.idempotencyKey).sort()).toEqual(row.mailboxes.map((m) => m.id).sort());
    expect(row).toMatchObject({ status: "ACTIVE", attempts: 1, claimToken: null, leaseExpiresAt: null, lastError: null });
    expect(row.mailboxes.every((m) => m.status === "ACTIVE" && m.providerRef?.startsWith("ref-"))).toBe(true);
    expect(await auditTrail(order.id)).toEqual([
      "none->PENDING:CUSTOMER",
      "PENDING->PROVISIONING:SYSTEM",
      "PROVISIONING->ACTIVE:SYSTEM",
    ]);
  });

  it("fails the order when any mailbox fails, keeping per-mailbox results", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 }, "key-fail-01");
    const { provider } = scriptedProvider(["ok", "fail", "ok"]);

    expect(await processNextOrder(deps(provider))).toMatchObject({ kind: "finished", outcome: "FAILED" });

    const row = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { mailboxes: { orderBy: { address: "asc" } } },
    });
    expect(row).toMatchObject({ status: "FAILED", lastError: "1/3 mailboxes failed", claimToken: null });
    expect(row.mailboxes.map((m) => [m.status, m.error])).toEqual([
      ["ACTIVE", null],
      ["FAILED", "quota exceeded"],
      ["ACTIVE", null],
    ]);
    expect((await auditTrail(order.id)).at(-1)).toBe("PROVISIONING->FAILED:SYSTEM:1/3 mailboxes failed");
  });

  it("records provider timeouts and thrown errors as mailbox failures", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 2 }, "key-err-01");
    const { provider } = scriptedProvider(["hang", "throw"]);

    await processNextOrder(deps(provider, { callTimeoutMs: 50 }));

    const mailboxes = await prisma.mailbox.findMany({ where: { orderId: order.id }, orderBy: { address: "asc" } });
    expect(mailboxes.map((m) => m.error)).toEqual(["Timed out after 50ms", "connection reset by provider"]);
  });

  it("only provisions mailboxes that are not ACTIVE when an order is re-run", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 }, "key-resume-01");
    await processNextOrder(deps(scriptedProvider(["ok", "fail", "ok"]).provider));
    await prisma.order.update({ where: { id: order.id }, data: { status: "PENDING" } });
    await prisma.mailbox.updateMany({ where: { orderId: order.id, status: "FAILED" }, data: { status: "PENDING" } });

    const second = scriptedProvider();
    expect(await processNextOrder(deps(second.provider))).toMatchObject({ outcome: "ACTIVE" });

    expect(second.calls).toHaveLength(1);
    expect(second.calls[0].address).toMatch(/^mbx-02-/);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: "ACTIVE", attempts: 2 });
  });

  it("returns idle when nothing is PENDING", async () => {
    expect(await processNextOrder(deps(scriptedProvider().provider))).toEqual({ kind: "idle" });
  });

  it("never lets two concurrent workers claim the same order", async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 4; i++) {
      const { order } = await createOrder(alice, { domain: `shop${i}.com`, provider: "GOOGLE", mailboxCount: 2 }, `key-race-0${i}`);
      ids.push(order.id);
    }
    const slow = scriptedProvider([], () => new Promise((r) => setTimeout(r, 20))).provider;

    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => processNextOrder(deps(slow, { workerId: `worker-${i}` }))),
    );

    const finished = results.filter((r) => r.kind === "finished").map((r) => (r as { orderId: string }).orderId);
    expect(finished.sort()).toEqual([...ids].sort());
    expect(results.filter((r) => r.kind === "idle")).toHaveLength(4);
    const claims = await prisma.auditLog.groupBy({ by: ["orderId"], where: { toStatus: "PROVISIONING" }, _count: true });
    expect(claims.map((c) => c._count)).toEqual([1, 1, 1, 1]);
  });

  it("reaps an expired lease to FAILED and fences the stalled worker's late writes", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 2 }, "key-lease-01");
    const reaped: string[][] = [];
    const { provider } = scriptedProvider([], async () => {
      if (reaped.length > 0) return;
      await prisma.order.update({ where: { id: order.id }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } });
      reaped.push(await reapExpiredLeases("worker-reaper"));
    });

    expect(await processNextOrder(deps(provider))).toEqual({ kind: "lease_lost", orderId: order.id });

    expect(reaped).toEqual([[order.id]]);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { mailboxes: true } });
    expect(row).toMatchObject({ status: "FAILED", lastError: "lease expired", claimToken: null, leaseExpiresAt: null });
    expect(row.mailboxes.map((m) => m.status)).toEqual(["PENDING", "PENDING"]);
    expect(await auditTrail(order.id)).toEqual([
      "none->PENDING:CUSTOMER",
      "PENDING->PROVISIONING:SYSTEM",
      "PROVISIONING->FAILED:SYSTEM:lease expired",
    ]);
  });

  it("does not reap an order whose lease is still valid", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 2 }, "key-lease-02");
    let calls = 0;
    expect(await processNextOrder(deps(scriptedProvider().provider, { shouldStop: () => calls++ > 0 }))).toEqual({
      kind: "stopped",
      orderId: order.id,
    });

    expect(await reapExpiredLeases("worker-reaper")).toEqual([]);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: "PROVISIONING" });
  });
});
