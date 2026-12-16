# Architecture

How the Mailbox Order Manager is put together, which design patterns it uses, and why. The detailed design (data model, transition table, SQL) is in [PLAN.md](PLAN.md). Every decision made during the build is in its dated decisions log.

## Overview

```
 Browser ──HTTP──▶ src/proxy.ts          optimistic redirect to /login (signature check only)
                     │
                     ▼
            src/app  pages (server components) + JSON route handlers
                     │  parse with zod → call a service → map errors / render
                     ▼
            src/services  orderService · provisioningService · authService
                     │  business rules, access policies, state machine checks
                     ▼
            src/repositories  the only Prisma code; raw SQL where Prisma can't express it
                     │
                     ▼
                 PostgreSQL  ◀── also the job queue
                     ▲
 npm run worker ─────┘  src/worker → provisioningService → src/providers (Strategy)
```

Dependencies point one way: `app → services → repositories → domain`. `src/domain` is pure: no Prisma, no Next.js, no I/O. `src/lib` holds cross-cutting helpers with no business rules. Checked by grep: Prisma is imported only in `src/repositories`, repositories only in `src/services`, and the route handlers are 7–17 lines each.

## Design patterns

| Pattern | Where | Why | Alternative rejected |
|---|---|---|---|
| **Layered architecture (service layer and repository)** | `src/app` → `src/services` → `src/repositories` → `src/domain` | Route handlers and components stay thin, business rules can be tested without HTTP, and Prisma is in one place. The worker reuses the same services as the web app. | Server actions calling Prisma directly: less code, but logic spread across components, and no `curl`-able API for the idempotency header. |
| **State machine (transition table)** | `src/domain/orderStateMachine.ts` | Every legal `(from, to, actor)` is one table row. `assertTransition` is the single gate, and every illegal combination is unit-tested (all 60 of them). | Ad-hoc `if (status === …)` checks in each service, which drift apart and can't be tested exhaustively. |
| **Compare-and-set on status** | `resetFailedOrder`, `finishProvisioning`, the claim SQL | The domain check rejects illegal moves; `UPDATE … WHERE status = <expected>` rejects stale ones (two admins retrying at once). 0 rows changed → `CONFLICT`. | Read, then write, inside `SERIALIZABLE` transactions: retry loops for little benefit at this scale. |
| **Idempotency key** | `orderService.createOrder` and the unique index `(customerId, idempotencyKey)` | Postgres decides who wins a race, not a check-then-insert in code. A replay is detected by the unique violation and compared by a hash of the request. | A lookup before inserting (races under concurrency), or a Redis lock (an extra service, and still not atomic with the insert). |
| **Strategy (and registry)** | `src/providers/`: `MailboxProvider`, `GoogleMockProvider`, `MicrosoftMockProvider`, `createProviderRegistry` | The worker depends on one interface. Adding a provider means one class and one registry entry; `Record<ProviderName, …>` makes a missing one a compile error. The registry is injected, so tests use scripted providers. | A `switch (provider)` inside the worker: every new provider edits the worker, and nothing can be swapped in tests. |
| **Template method** | `MockProvider` base class | Shared delay, jitter, failure roll and per-key dedupe. Subclasses supply only their ref format and error text. | Copying that logic into each mock. |
| **Queue and worker, with the database as the queue** | `src/worker/index.ts`, `provisioningRepository.claimNextPending` | `FOR UPDATE SKIP LOCKED` gives each worker a different order, never the same one, and never makes it wait. No extra infrastructure. | A message broker (Redis/BullMQ, SQS): more moving parts, and the job state would live apart from the order it belongs to. |
| **Lease and fencing token** | `claimToken` and `leaseExpiresAt` on `Order`; the reaper `failExpiredLeases` | A crashed worker's order is recovered (lease expires → `FAILED` → admin retry). A stalled worker that wakes up late can't overwrite anything, because every write requires its token (`FOR SHARE` closes the race with the reaper). | A heartbeat that extends the lease: fewer stuck minutes, but more writes and code. Fencing already makes an overrun safe. |
| **Single error type and one mapper** | `src/domain/errors.ts` (`AppError`), `src/lib/http.ts` (`handle`, `errorResponse`) | Services throw domain error codes and never touch HTTP. One map turns codes into statuses and one JSON shape: `{ error: { code, message, details? } }`. | Each handler building its own responses, which drift in shape and status codes. |
| **Policy functions** | `src/domain/policies.ts` | Access rules are pure and unit-tested, and enforced in services, so the proxy and page guards are never the only check. Other customers' orders are `NOT_FOUND`, so their existence doesn't leak. | Role checks only in the proxy or pages: an API call or a new page could bypass them. |
| **Stateless signed session** | `src/lib/session.ts` (HS256 JWT via `jose`), `src/app/_lib/auth.ts` | No session table. The proxy can verify the cookie without a database. Every real check re-reads the user, so the role comes from the database and deleted users are out immediately. | NextAuth (heavier than needed for seeded credentials), or database sessions (a table and lookup for the same result here). |

## Request and worker flows

**Creating an order.** `POST /api/orders` → `requireApiUser` → zod checks the header and body → `createOrder`:
1. Policy check and state machine check (`null → PENDING`).
2. The request is canonicalised and hashed.
3. One nested insert writes the order, its N mailboxes and the creation audit row.
4. On a unique violation: replay (same hash, `200` with `Idempotent-Replay: true`) or `IDEMPOTENCY_KEY_REUSED` (`409`).

**Provisioning an order.** One loop iteration:
1. **Reap.** A single SQL statement fails every expired lease and writes the audit rows.
2. **Claim.** In transaction A, take the oldest `PENDING` order with `SKIP LOCKED`, set `PROVISIONING`, a new token and the lease, and write the audit row.
3. **Per mailbox, with no transaction open:** call the provider with a 5 s timeout, then write the result in one statement fenced by the token.
4. **Finish.** In transaction B, `ACTIVE` if every mailbox is active, otherwise `FAILED`, as a compare-and-set on `(PROVISIONING, token)`, plus the audit row.

Provider calls stay outside transactions. A transaction held open for seconds would keep row locks and a pooled connection, blocking the reaper, retries and other workers. Rolling back can't undo an external side effect. Persisting each mailbox's result instead makes the work resumable: a retry provisions only the mailboxes that aren't `ACTIVE`.

## Testing approach

- **Unit (no database):**
  - every state machine transition, outcome rules and request hashing
  - policies, schemas and the top-level domain check
  - session signing (tampering, expiry, wrong secret)
  - mock providers (injected `random`/`sleep`) and the form's key-rotation rules
- **Integration (the real Postgres in Docker, `mailbox_test` database):**
  - **Idempotent creation:** 5 concurrent requests with one key → 1 order.
  - **Worker:** 8 concurrent workers on 4 orders → each claimed once; a lease that expires mid-run → the order is reaped and the stalled worker's writes are fenced; a retry resumes only the failed mailboxes.
  - **Admin:** 5 simultaneous retries apply once; filters, pagination and customer scoping.
  - **Login:** the same error for a wrong password and an unknown email.
- **Mutation checks:** each safety mechanism (SKIP LOCKED, fencing, compare-and-set, policy checks, password and signature checks) was deliberately broken, and the matching test failed. Details are in the PLAN.md decisions log.
- **End to end:** the HTTP routes were exercised with `curl`. The create form was driven in headless Chrome: the same key after a 400, a new key after a success, and a triple-click giving one order.
