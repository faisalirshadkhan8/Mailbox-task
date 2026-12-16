import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { MailboxStatus, OrderStatus, Provider } from "../src/generated/prisma/enums";
import { mailboxAddresses } from "../src/domain/mailboxAddresses";
import { deriveOutcome, failureSummary } from "../src/domain/orderOutcome";
import { requestHash } from "../src/domain/orderRequest";
import { hashPassword } from "../src/lib/password";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const USERS = [
  { email: "admin@example.com", password: "admin123", role: "ADMIN" },
  { email: "alice@example.com", password: "customer123", role: "CUSTOMER" },
  { email: "bob@example.com", password: "customer123", role: "CUSTOMER" },
] as const;

interface SeedOrder {
  customer: string;
  key: string;
  domain: string;
  provider: Provider;
  mailboxes: MailboxStatus[];
  minutesAgo: number;
}

const ORDERS: SeedOrder[] = [
  { customer: "alice@example.com", key: "seed-alice-1", domain: "acme.com", provider: "GOOGLE", mailboxes: ["ACTIVE", "ACTIVE", "ACTIVE"], minutesAgo: 90 },
  { customer: "alice@example.com", key: "seed-alice-2", domain: "globex.io", provider: "MICROSOFT", mailboxes: ["ACTIVE", "FAILED"], minutesAgo: 45 },
  { customer: "bob@example.com", key: "seed-bob-1", domain: "initech.dev", provider: "GOOGLE", mailboxes: ["ACTIVE"], minutesAgo: 30 },
];

const MOCK_ERROR = "Mock provider error: mailbox creation rejected (seed data)";

async function seedUsers(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const u of USERS) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { email: u.email, passwordHash: await hashPassword(u.password), role: u.role },
    });
    ids.set(u.email, user.id);
  }
  return ids;
}

async function seedOrder(o: SeedOrder, customerId: string): Promise<void> {
  const id = randomUUID();
  const created = new Date(Date.now() - o.minutesAgo * 60_000);
  const at = (seconds: number) => new Date(created.getTime() + seconds * 1000);
  const outcome: OrderStatus = deriveOutcome(o.mailboxes);
  const reason = outcome === "FAILED" ? failureSummary(o.mailboxes) : null;
  const addresses = mailboxAddresses(id, o.domain, o.mailboxes.length);
  const request = { domain: o.domain, provider: o.provider, mailboxCount: o.mailboxes.length };

  await prisma.order.upsert({
    where: { customerId_idempotencyKey: { customerId, idempotencyKey: o.key } },
    update: {},
    create: {
      id,
      customerId,
      domain: o.domain,
      provider: o.provider,
      mailboxCount: o.mailboxes.length,
      status: outcome,
      idempotencyKey: o.key,
      requestHash: requestHash(request),
      attempts: 1,
      lastError: reason,
      createdAt: created,
      mailboxes: {
        create: o.mailboxes.map((status, i) => ({
          address: addresses[i],
          status,
          providerRef: status === "ACTIVE" ? `${o.provider.toLowerCase()}-seed-${id.slice(0, 8)}-${i + 1}` : null,
          error: status === "FAILED" ? MOCK_ERROR : null,
        })),
      },
      auditLogs: {
        create: [
          { fromStatus: null, toStatus: "PENDING", actorType: "CUSTOMER", actorId: customerId, createdAt: created },
          { fromStatus: "PENDING", toStatus: "PROVISIONING", actorType: "SYSTEM", actorId: "seed-worker", createdAt: at(2) },
          {
            fromStatus: "PROVISIONING",
            toStatus: outcome,
            actorType: "SYSTEM",
            actorId: "seed-worker",
            reason,
            createdAt: at(2 + o.mailboxes.length * 2),
          },
        ],
      },
    },
  });
}

async function main() {
  const userIds = await seedUsers();
  for (const o of ORDERS) {
    const customerId = userIds.get(o.customer);
    if (!customerId) throw new Error(`Seed order refers to unknown user ${o.customer}`);
    await seedOrder(o, customerId);
  }
  const [users, orders, mailboxes, audit] = await Promise.all([
    prisma.user.count(), prisma.order.count(), prisma.mailbox.count(), prisma.auditLog.count(),
  ]);
  console.log(`Seeded: ${users} users, ${orders} orders, ${mailboxes} mailboxes, ${audit} audit rows`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
