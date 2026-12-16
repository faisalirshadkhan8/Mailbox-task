import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/domain/errors";
import type { Actor } from "@/domain/types";
import { createOrder } from "@/services/orderService";
import { countRows, createCustomer, prisma, resetDatabase } from "./fixtures";

const request = { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 } as const;

let alice: Actor;

beforeEach(async () => {
  await resetDatabase();
  alice = await createCustomer("alice@test.local");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("createOrder against real Postgres", () => {
  it("creates the order, its mailboxes and one creation audit row", async () => {
    const { order, replayed } = await createOrder(alice, request, "key-create-1");

    expect(replayed).toBe(false);
    expect(order).toMatchObject({ status: "PENDING", domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 });
    expect(await countRows()).toEqual({ orders: 1, mailboxes: 3, auditLogs: 1 });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { orderId: order.id } });
    expect(audit).toMatchObject({ fromStatus: null, toStatus: "PENDING", actorType: "CUSTOMER", actorId: alice.id });
  });

  it("replays the same key with the same payload instead of creating a second order", async () => {
    const first = await createOrder(alice, request, "key-replay-1");
    const second = await createOrder(alice, request, "key-replay-1");

    expect(second.replayed).toBe(true);
    expect(second.order.id).toBe(first.order.id);
    expect(await countRows()).toEqual({ orders: 1, mailboxes: 3, auditLogs: 1 });
  });

  it("creates exactly one order when the same key arrives 5 times at the same moment", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => createOrder(alice, request, "key-race-1")));

    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await countRows()).toEqual({ orders: 1, mailboxes: 3, auditLogs: 1 });
  });

  it("treats a payload that differs only in domain case and spaces as the same request", async () => {
    const first = await createOrder(alice, request, "key-canonical-1");
    const second = await createOrder(alice, { ...request, domain: "  ACME.com " }, "key-canonical-1");

    expect(second).toEqual({ order: first.order, replayed: true });
  });

  it("rejects the same key with a different payload and leaves the original order untouched", async () => {
    const original = await createOrder(alice, request, "key-reuse-1");

    const err = await createOrder(alice, { ...request, mailboxCount: 10 }, "key-reuse-1").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect((err as AppError).details).toEqual({ orderId: original.order.id });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: original.order.id } })).toMatchObject({ mailboxCount: 3 });
    expect(await countRows()).toEqual({ orders: 1, mailboxes: 3, auditLogs: 1 });
  });

  it("scopes keys per customer: another customer reusing the key gets a separate order", async () => {
    const bob = await createCustomer("bob@test.local");

    const a = await createOrder(alice, request, "key-shared-1");
    const b = await createOrder(bob, request, "key-shared-1");

    expect(b.replayed).toBe(false);
    expect(b.order.id).not.toBe(a.order.id);
    expect(await countRows()).toEqual({ orders: 2, mailboxes: 6, auditLogs: 2 });
  });

  it("does not let an admin create orders", async () => {
    const admin: Actor = { id: alice.id, role: "ADMIN" };
    await expect(createOrder(admin, request, "key-admin-1")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await countRows()).toEqual({ orders: 0, mailboxes: 0, auditLogs: 0 });
  });
});
