import { describe, expect, it } from "vitest";
import { canCreateOrder, canRetryOrder, canViewAllOrders, canViewOrder } from "./policies";

const admin = { id: "admin-1", role: "ADMIN" } as const;
const alice = { id: "alice-1", role: "CUSTOMER" } as const;
const bob = { id: "bob-1", role: "CUSTOMER" } as const;
const alicesOrder = { customerId: "alice-1" };

describe("access policies", () => {
  it("lets a customer view only their own orders", () => {
    expect(canViewOrder(alice, alicesOrder)).toBe(true);
    expect(canViewOrder(bob, alicesOrder)).toBe(false);
  });

  it("lets an admin view any order and the full list", () => {
    expect(canViewOrder(admin, alicesOrder)).toBe(true);
    expect(canViewAllOrders(admin)).toBe(true);
    expect(canViewAllOrders(alice)).toBe(false);
  });

  it("only admins retry and only customers create", () => {
    expect(canRetryOrder(admin)).toBe(true);
    expect(canRetryOrder(alice)).toBe(false);
    expect(canCreateOrder(alice)).toBe(true);
    expect(canCreateOrder(admin)).toBe(false);
  });
});
