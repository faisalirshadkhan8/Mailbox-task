import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/domain/errors";
import type { Actor } from "@/domain/types";
import type { MailboxProvider } from "@/providers/types";
import { createOrder, getOrderDetail, listOrders, ORDERS_PAGE_SIZE, retryOrder } from "@/services/orderService";
import { processNextOrder } from "@/services/provisioningService";
import { createCustomer, prisma, resetDatabase } from "./fixtures";

function providerFailing(addressPrefixes: string[]): MailboxProvider {
  return {
    name: "GOOGLE",
    async createMailbox({ address }) {
      return addressPrefixes.some((p) => address.startsWith(p))
        ? { ok: false, error: "quota exceeded" }
        : { ok: true, providerRef: `ref-${address}` };
    },
  };
}

async function runWorker(provider: MailboxProvider) {
  return processNextOrder({
    workerId: "worker-test",
    leaseSeconds: 300,
    callTimeoutMs: 1000,
    providers: { GOOGLE: provider, MICROSOFT: provider },
  });
}

async function failedOrder(customer: Actor, key: string, failing = ["mbx-02"]) {
  const { order } = await createOrder(customer, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 }, key);
  await runWorker(providerFailing(failing));
  return order.id;
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  const err = await promise.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

let admin: Actor;
let alice: Actor;
let bob: Actor;

beforeEach(async () => {
  await resetDatabase();
  alice = await createCustomer("alice@test.local");
  bob = await createCustomer("bob@test.local");
  const adminUser = await prisma.user.create({ data: { email: "admin@test.local", passwordHash: "x", role: "ADMIN" } });
  admin = { id: adminUser.id, role: "ADMIN" };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("retryOrder", () => {
  it("moves a FAILED order to PENDING, resets only failed mailboxes and audits the admin", async () => {
    const id = await failedOrder(alice, "key-retry-01");

    const retried = await retryOrder(admin, id);

    expect(retried).toMatchObject({ id, status: "PENDING", lastError: null });
    const mailboxes = await prisma.mailbox.findMany({ where: { orderId: id }, orderBy: { address: "asc" } });
    expect(mailboxes.map((m) => [m.status, m.error])).toEqual([
      ["ACTIVE", null],
      ["PENDING", null],
      ["ACTIVE", null],
    ]);
    const last = await prisma.auditLog.findFirstOrThrow({ where: { orderId: id }, orderBy: { createdAt: "desc" } });
    expect(last).toMatchObject({ fromStatus: "FAILED", toStatus: "PENDING", actorType: "ADMIN", actorId: admin.id });
  });

  it("lets the worker finish a retried order by provisioning only the failed mailbox", async () => {
    const id = await failedOrder(alice, "key-retry-02");
    await retryOrder(admin, id);

    const calls: string[] = [];
    await runWorker({
      name: "GOOGLE",
      async createMailbox({ address }) {
        calls.push(address);
        return { ok: true, providerRef: "ref-retry" };
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^mbx-02-/);
    const detail = await getOrderDetail(admin, id);
    expect(detail).toMatchObject({ status: "ACTIVE", attempts: 2, lastError: null });
    expect(detail.auditLog.map((a) => `${a.fromStatus ?? "none"}->${a.toStatus}`)).toEqual([
      "none->PENDING",
      "PENDING->PROVISIONING",
      "PROVISIONING->FAILED",
      "FAILED->PENDING",
      "PENDING->PROVISIONING",
      "PROVISIONING->ACTIVE",
    ]);
  });

  it("rejects retrying an order that is not FAILED", async () => {
    const { order } = await createOrder(alice, { domain: "acme.com", provider: "GOOGLE", mailboxCount: 1 }, "key-retry-03");
    expect((await errorOf(retryOrder(admin, order.id))).code).toBe("INVALID_TRANSITION");

    await runWorker(providerFailing([]));
    const err = await errorOf(retryOrder(admin, order.id));
    expect(err.code).toBe("INVALID_TRANSITION");
    expect(err.details).toMatchObject({ from: "ACTIVE", to: "PENDING" });
  });

  it("forbids customers and reports unknown orders as NOT_FOUND", async () => {
    const id = await failedOrder(alice, "key-retry-04");
    expect((await errorOf(retryOrder(alice, id))).code).toBe("FORBIDDEN");
    expect((await errorOf(retryOrder(admin, "00000000-0000-0000-0000-000000000000"))).code).toBe("NOT_FOUND");
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe("FAILED");
  });

  it("applies exactly one of several simultaneous retries", async () => {
    const id = await failedOrder(alice, "key-retry-05");

    const results = await Promise.allSettled(Array.from({ length: 5 }, () => retryOrder(admin, id)));

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) {
      if (r.status === "rejected") expect(["CONFLICT", "INVALID_TRANSITION"]).toContain((r.reason as AppError).code);
    }
    expect(await prisma.auditLog.count({ where: { orderId: id, toStatus: "PENDING", actorType: "ADMIN" } })).toBe(1);
  });
});

describe("listOrders", () => {
  it("lets an admin filter by status and provider, newest first", async () => {
    const failedId = await failedOrder(alice, "key-list-01");
    const { order: pendingMs } = await createOrder(bob, { domain: "b.com", provider: "MICROSOFT", mailboxCount: 1 }, "key-list-02");
    const { order: pendingG } = await createOrder(bob, { domain: "c.com", provider: "GOOGLE", mailboxCount: 1 }, "key-list-03");

    const all = await listOrders(admin, { page: 1 });
    expect(all.items.map((o) => o.id)).toEqual([pendingG.id, pendingMs.id, failedId]);
    expect(all.items[0].customerEmail).toBe("bob@test.local");

    expect((await listOrders(admin, { status: "FAILED", page: 1 })).items.map((o) => o.id)).toEqual([failedId]);
    expect((await listOrders(admin, { provider: "MICROSOFT", page: 1 })).items.map((o) => o.id)).toEqual([pendingMs.id]);
    expect((await listOrders(admin, { status: "PENDING", provider: "GOOGLE", page: 1 })).items.map((o) => o.id)).toEqual([
      pendingG.id,
    ]);
  });

  it("paginates with a stable order", async () => {
    for (let i = 1; i <= ORDERS_PAGE_SIZE + 2; i++) {
      await createOrder(alice, { domain: `shop${i}.com`, provider: "GOOGLE", mailboxCount: 1 }, `key-page-${String(i).padStart(3, "0")}`);
    }

    const first = await listOrders(admin, { page: 1 });
    const second = await listOrders(admin, { page: 2 });

    expect(first).toMatchObject({ total: ORDERS_PAGE_SIZE + 2, page: 1, pageCount: 2 });
    expect(first.items).toHaveLength(ORDERS_PAGE_SIZE);
    expect(second.items).toHaveLength(2);
    const ids = [...first.items, ...second.items].map((o) => o.id);
    expect(new Set(ids).size).toBe(ORDERS_PAGE_SIZE + 2);
    expect((await listOrders(admin, { page: 9 })).items).toEqual([]);
  });

  it("limits a customer to their own orders whatever filters they pass", async () => {
    await createOrder(alice, { domain: "a.com", provider: "GOOGLE", mailboxCount: 1 }, "key-own-01");
    await createOrder(bob, { domain: "b.com", provider: "GOOGLE", mailboxCount: 1 }, "key-own-02");

    const result = await listOrders(alice, { provider: "GOOGLE", page: 1 });
    expect(result.total).toBe(1);
    expect(result.items.map((o) => o.customerEmail)).toEqual(["alice@test.local"]);
  });
});

describe("getOrderDetail", () => {
  it("returns mailboxes and an audit log with readable actors", async () => {
    const id = await failedOrder(alice, "key-detail-01");
    await retryOrder(admin, id);

    const detail = await getOrderDetail(admin, id);

    expect(detail.customerEmail).toBe("alice@test.local");
    expect(detail.mailboxes.map((m) => m.address.slice(0, 6))).toEqual(["mbx-01", "mbx-02", "mbx-03"]);
    expect(detail.auditLog.map((a) => a.actorLabel)).toEqual([
      "alice@test.local",
      "worker-test",
      "worker-test",
      "admin@test.local",
    ]);
  });

  it("hides other customers' orders as NOT_FOUND, but shows a customer their own", async () => {
    const id = await failedOrder(alice, "key-detail-02");

    expect((await getOrderDetail(alice, id)).id).toBe(id);
    expect((await errorOf(getOrderDetail(bob, id))).code).toBe("NOT_FOUND");
    expect((await errorOf(getOrderDetail(admin, "no-such-order"))).code).toBe("NOT_FOUND");
  });
});
