# PLAN.md: Mailbox Order Manager

## 1. Prisma data model

```prisma
enum Role          { CUSTOMER ADMIN }
enum Provider      { GOOGLE MICROSOFT }
enum OrderStatus   { PENDING PROVISIONING ACTIVE FAILED }
enum MailboxStatus { PENDING ACTIVE FAILED }
enum ActorType     { CUSTOMER ADMIN SYSTEM }

model User {
  id           String   @id @default(uuid())
  email        String   @unique            // login lookup; one account per email
  passwordHash String                       // scrypt (node:crypto), no native deps
  role         Role
  createdAt    DateTime @default(now())
  orders       Order[]
}

model Order {
  id             String      @id @default(uuid())
  customerId     String
  customer       User        @relation(fields: [customerId], references: [id])
  domain         String                     // lowercased
  provider       Provider
  mailboxCount   Int                        // 1..50, enforced by zod + DB CHECK
  status         OrderStatus @default(PENDING)
  idempotencyKey String
  requestHash    String                     // sha256 of the canonical payload
  attempts       Int         @default(0)    // incremented on each claim
  claimToken     String?                    // fencing token, new UUID per claim
  leaseExpiresAt DateTime?                  // claim time + lease (5 min)
  lastError      String?
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt
  mailboxes      Mailbox[]
  auditLogs      AuditLog[]

  @@unique([customerId, idempotencyKey])    // idempotency enforced by the DB, safe under races; scoped per customer so keys can't collide or leak across users
  @@index([status, createdAt])              // worker claim (oldest PENDING), lease reaper (status = PROVISIONING), admin status filter + sort
  @@index([provider, createdAt])            // admin provider filter + sort
  @@index([customerId, createdAt])          // customer "my orders" list
}

model Mailbox {
  id          String        @id @default(uuid())
  orderId     String
  order       Order         @relation(fields: [orderId], references: [id], onDelete: Cascade)
  address     String                        // mbx-NN-<orderShortId>@domain
  status      MailboxStatus @default(PENDING)
  providerRef String?                       // id returned by the provider
  error       String?
  updatedAt   DateTime      @updatedAt

  @@unique([orderId, address])              // no duplicate mailboxes per order; its orderId prefix also serves the "mailboxes of order" lookup
}

model AuditLog {
  id         String       @id @default(uuid())
  orderId    String
  order      Order        @relation(fields: [orderId], references: [id], onDelete: Cascade)
  fromStatus OrderStatus?                   // null = order created
  toStatus   OrderStatus
  actorType  ActorType
  actorId    String?                        // user id, or worker id for SYSTEM
  reason     String?                        // e.g. "2/5 mailboxes failed", "lease expired"
  createdAt  DateTime     @default(now())

  @@index([orderId, createdAt])             // order detail timeline
}
```

The migration adds `CHECK ("mailboxCount" BETWEEN 1 AND 50)` by hand as a last line of defence; Prisma has no CHECK syntax. Audit rows are only ever inserted, never updated.

## 2. Folder structure

```
docker-compose.yml          Postgres 16 on host port 5433 (avoids clashing with a local 5432); init script creates mailbox_test
.env.example                DATABASE_URL, DATABASE_URL_TEST, SESSION_SECRET, PROVIDER_DELAY_MS, PROVIDER_FAILURE_RATE, WORKER_LEASE_SECONDS
prisma/                     schema.prisma, migrations/, seed.ts (1 admin, 2 customers, a few sample orders)
src/app/                    pages + route handlers only: parse (zod) → call service → map errors / render
src/app/api/                JSON route handlers (all mutations go here)
src/components/             presentational React components; get data via props, never call services
src/schemas/                zod input schemas, shared by forms and route handlers
src/domain/                 pure logic: state machine, AppError, access policies, outcome rules; no Prisma/Next/I/O
src/services/               business logic and orchestration: orderService, provisioningService, authService
src/repositories/           the only Prisma users: Prisma client singleton, orderRepository, userRepository, raw-SQL claim
src/providers/              MailboxProvider interface, Google/Microsoft mocks, registry (Strategy)
src/lib/                    cross-cutting, no business rules: env (zod-parsed), session sign/verify, HTTP error mapping
src/worker/                 worker entrypoint: poll loop, signal handling; calls provisioningService only
src/proxy.ts                Next 16 "proxy" (formerly middleware): optimistic redirect to /login when there is no cookie
tests/integration/          DB-backed tests plus global setup (migrate the test DB, truncate between tests)
docs/                       BRIEF, PLAN, ARCHITECTURE, AI_WORKLOG, prompt logs
```

Unit tests sit next to their code (`src/**/*.test.ts`).

## 3. State machine (`src/domain/orderStateMachine.ts`)

| From | To | Actor | Trigger |
|---|---|---|---|
| none | PENDING | CUSTOMER | `createOrder` (creation, audited with `fromStatus = null`) |
| PENDING | PROVISIONING | SYSTEM | worker claims the order |
| PROVISIONING | ACTIVE | SYSTEM | every mailbox is ACTIVE |
| PROVISIONING | FAILED | SYSTEM | any mailbox FAILED, or the lease expired (worker crash) |
| FAILED | PENDING | ADMIN | retry button |

- The machine is a transition table `{from, to, allowedActors}` with `assertTransition(from, to, actor)`.
- **Invalid transitions** include any pair not in the table, a valid pair with the wrong actor, ACTIVE → anything, and same-state moves. `assertTransition` throws `AppError('INVALID_TRANSITION', message, {from, to, actor, reason})`, where `reason` is `NO_SUCH_TRANSITION` or `ACTOR_NOT_ALLOWED`. The HTTP status (409) comes from the map in `src/lib/http.ts` (section 7), not from the domain. Nothing is written and no audit row is created; the rejection is logged.
- **Status writes are compare-and-set.** Every write is `UPDATE … WHERE id = $1 AND status = $expected`, and the audit insert happens in the same transaction. If 0 rows change, the state moved underneath us (e.g. two admins pressing retry at once) and the second caller gets `CONFLICT` (409). The domain check rejects illegal moves; the conditional update rejects stale ones.
- **Retry** (FAILED → PENDING) resets FAILED mailboxes to PENDING and keeps ACTIVE ones, so the next run only provisions what is missing.

## 4. Idempotency (`orderService.createOrder`)

- **Key source.** The create form holds a `crypto.randomUUID()` in state and sends it as the `Idempotency-Key` header. A missing key is `VALIDATION_ERROR`.
  - Double-clicks and network retries reuse the same key, so they replay instead of duplicating.
  - **After a successful submit (201 or replay 200) the form generates a new key.** Going back and submitting a changed form is then a new order, not `IDEMPOTENCY_KEY_REUSED`.
  - After a validation error or network failure the key is kept: nothing was stored, or the retry should replay.
- **Scope.** The key is unique per `(customerId, idempotencyKey)`. `requestHash = sha256(canonical JSON {domain: lowercased/trimmed, provider, mailboxCount})`.
- **Flow.**
  1. Validate the input.
  2. Compute the hash.
  3. In one transaction, insert the order, its N mailbox rows and the audit row (none → PENDING).
  4. On success, return `201 {data: order}`.
- **Same key, same payload, arriving later.** The insert hits the unique constraint (Prisma `P2002`). The service catches it outside the failed transaction, loads the existing order by `(customerId, key)`, sees the hash matches and returns `200 {data: order}` with the `Idempotent-Replay: true` header. No second order or audit row is created.
- **Same key at the exact same moment.** Both inserts run. Postgres makes the second wait on the unique index until the first commits, then raises the unique violation, and the second request takes the replay path above. If the first transaction rolls back, the second insert simply succeeds. Correctness comes from the DB constraint, not from a check-then-insert in code, which would race.
- **Same key, different payload.** The hash differs, so the service throws `IDEMPOTENCY_KEY_REUSED` (**409**) and leaves the existing order untouched.
- **Key lifetime.** Keys never expire. This is a known limitation and goes in the README.

## 5. Worker (`npm run worker` → `tsx src/worker/index.ts`)

Each loop iteration first reaps expired leases, then claims one order and processes it. When there is nothing to do it sleeps 1 s. Several worker processes can run at once. Mailboxes are processed **sequentially**.

**Tx A, claim** (raw SQL in `orderRepository.claimNextPending`, one short transaction):

```sql
UPDATE "Order" SET status='PROVISIONING', "claimToken"=$token,
       "leaseExpiresAt"=now() + make_interval(secs => $leaseSeconds),   -- 300 by default
       attempts = attempts + 1, "updatedAt"=now()
WHERE id = (SELECT id FROM "Order" WHERE status='PENDING' ORDER BY "createdAt"
            FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING *;
```

The same transaction inserts the audit row PENDING → PROVISIONING (SYSTEM, `actorId = workerId`).

- `FOR UPDATE SKIP LOCKED` means a second worker skips the row the first has locked and picks a different order; it never blocks or double-claims.
- Even without SKIP LOCKED, the outer update re-checks `status='PENDING'` after the lock is released, so a loser updates 0 rows. SKIP LOCKED removes the waiting.
- The state machine is checked in the service before the claim; the SQL `WHERE` is the database-level guard.

**Provisioning (no transaction open).** For each mailbox that is not already ACTIVE, one at a time:

1. Call `provider.createMailbox({ idempotencyKey: mailbox.id, address })`. The worker wraps each call in a **5 s timeout**; mock delay is at most 4 s, and a timeout counts as a mailbox failure.
2. Write the mailbox result as a single statement fenced by the claim token: update the mailbox only `WHERE order.claimToken = $token`.

**Tx B, finish.** Use the pure rule `deriveOutcome(mailboxStatuses)` to pick ACTIVE or FAILED. Then run `UPDATE … SET status=$outcome, claimToken=null, leaseExpiresAt=null WHERE id=$id AND status='PROVISIONING' AND claimToken=$token` together with the audit insert. If 0 rows change, the lease was lost: discard the result and log it.

**Lease: fixed 5 minutes, no heartbeat.**
- The lease is set once at claim time. 5 min covers the worst legitimate run: 50 mailboxes × ≤ 5 s timeout = 250 s.
- **Trade-off, part 1.** A crashed worker's order sits in PROVISIONING for up to 5 minutes before the reaper fails it.
- **Trade-off, part 2.** The lease length is coupled to the maximum order size and the per-call timeout. Raising either means raising `WORKER_LEASE_SECONDS`, or adding a heartbeat that extends the lease after each mailbox; that is the rejected alternative.
- **What we gain.** It is simpler and makes fewer DB writes, and it fits the 4 h budget.
- **Safety doesn't depend on the lease length.** If a run ever overshoots, the fencing token makes the late worker's writes no-ops; it never corrupts another worker's run.

**Why provider calls stay outside transactions.**
- A transaction held open for seconds or minutes keeps row locks and ties up a pool connection, which blocks the reaper, the admin retry and other workers.
- An external side effect cannot be rolled back. If a rollback happened after the provider had created the mailbox, the database and the provider would disagree.
- Short transactions plus a persisted per-mailbox state make the work resumable instead.

**Worker crash mid-order.** The order stays PROVISIONING until its lease runs out (≤ 5 min).
- The next worker's reaper moves expired PROVISIONING orders to **FAILED** (SYSTEM, reason "lease expired") with an audit row, so the order is visible and retryable. This keeps to the brief's state machine; there is no automatic PROVISIONING → PENDING.
- Admin retry → PENDING → re-claim with a **new** `claimToken`. Only non-ACTIVE mailboxes are re-provisioned.
- If the "crashed" worker was only stalled, all its writes are fenced by the old token and do nothing.
- `idempotencyKey: mailbox.id` lets a real provider deduplicate a call that was in flight when the worker died. The mocks honour this per process only.
- SIGINT/SIGTERM: stop claiming, finish the current mailbox, exit. Anything left over is covered by the lease.

## 6. Provider abstraction (Strategy, `src/providers/`)

```ts
interface MailboxProvider {
  readonly name: Provider;
  createMailbox(input: { idempotencyKey: string; address: string; domain: string }):
    Promise<{ ok: true; providerRef: string } | { ok: false; error: string }>;
}
```

- **One provider call per mailbox.** With a 20% failure rate each, larger orders usually fail; that is what makes retry-resume (skip ACTIVE mailboxes) meaningful.
- `GoogleMockProvider` and `MicrosoftMockProvider` both extend a small `MockProvider` base. It sleeps `PROVIDER_DELAY_MS` (default 2000, jittered, capped at 4000) and fails with probability `PROVIDER_FAILURE_RATE` (default 0.2). Each mock sets its own ref format and error messages.
- There are **no special rules based on domain names** in the mocks.
- Both take an injectable `random()` and `sleep()`, so tests are deterministic.
- `providerRegistry: Record<Provider, MailboxProvider>`; `provisioningService` asks `getProvider(order.provider)`. Adding a provider means one class and one registry entry; the service is unchanged.
- Expected provider failures come back as `{ok:false}`, not thrown. Unexpected throws and timeouts are caught by the worker and recorded as a mailbox failure.
- **Demo determinism comes only from `PROVIDER_FAILURE_RATE`.**
  1. Run the worker with `0` for the success order.
  2. Restart it with `1` for the failure order.
  3. Use `0` again so the admin retry succeeds.

## 7. Error handling

```ts
// src/domain/errors.ts
type ErrorCode = 'VALIDATION_ERROR' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND'
  | 'INVALID_TRANSITION' | 'CONFLICT' | 'IDEMPOTENCY_KEY_REUSED' | 'INTERNAL_ERROR';
class AppError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: unknown) { super(message); }
}
```

- The HTTP status comes from one map in `src/lib/http.ts`: 400, 401, 403, 404, 409, 409, 409, 500, in the order the codes are listed above.
- Every route handler is wrapped in `handle(async (req) => …)`, which turns any error into the single error shape:

```json
{ "error": { "code": "INVALID_TRANSITION", "message": "Cannot move order from ACTIVE to PENDING", "details": { "from": "ACTIVE", "to": "PENDING", "actor": "ADMIN" } } }
```

- A `ZodError` becomes `VALIDATION_ERROR` with `details = z.flattenError(err).fieldErrors`.
- An unknown error becomes a 500 `INTERNAL_ERROR` with a generic message; the real error is logged on the server and never leaked.
- Success bodies are `{ "data": … }`.
- **Access rule.** A customer reading someone else's order gets `NOT_FOUND`, not `FORBIDDEN`, so the response doesn't reveal that the order exists.

## 8. Routes and pages

**Session and access checks.** Session = HS256-signed cookie (`jose`) holding `{sub, role, exp}`; httpOnly, SameSite=Lax, 8-hour expiry. Route handlers and pages resolve the session into an `Actor` and pass it to services. Services enforce access through `domain/policies.ts`, so the proxy is never the only check.

| Route / page | Method | Role | Purpose |
|---|---|---|---|
| `/api/auth/login` | POST | public | verify credentials → set cookie |
| `/api/auth/logout` | POST | any signed-in user | clear cookie |
| `/api/orders` | POST | customer (admins get 403) | idempotent create (`Idempotency-Key` header) |
| `/api/admin/orders/[id]/retry` | POST | admin | FAILED → PENDING |
| `/login` | page | public | login form |
| `/` | page | any | redirects by role |
| `/orders` | page | customer | own orders list |
| `/orders/new` | page | customer | create form |
| `/orders/[id]` | page | owner / admin | detail: per-mailbox status, audit log, **Refresh** button (`router.refresh()`); admin also sees Retry when FAILED |
| `/admin/orders` | page | admin | list with status + provider filters (search params), pagination, Retry on FAILED rows |

- Pages are server components that read through services. **There are no GET JSON APIs.**
- Mutations go only through route handlers, giving one error format, `curl`-friendly endpoints, and a natural place for the idempotency header.
- Auto-polling on the detail page is a stretch goal, only if time remains.

## 9. Test plan

**Unit tests** (`src/domain/*.test.ts`, no DB):
- **`orderStateMachine`, table-driven over every (from, to, actor) combination.** The 4 valid transitions pass and everything else throws `INVALID_TRANSITION`. This includes ACTIVE being terminal, admin and system not being able to take each other's transitions, and customers not being able to transition at all.
- **`deriveOutcome`:** all ACTIVE → ACTIVE; any FAILED → FAILED.
- **`requestHash` canonicalisation:** domain case and whitespace are normalised, so equivalent payloads hash the same.

**Integration test** (`tests/integration/createOrder.test.ts`, real docker Postgres, `mailbox_test` DB, migrated in global setup, tables truncated before each test):
1. Same key, same payload, called twice in sequence → one order row; the second call is a replay with the same id.
2. **Same key, fired twice with `Promise.all`** → exactly one order, both results have the same id, N mailboxes, one creation audit row.
3. Same key, different payload → `IDEMPOTENCY_KEY_REUSED`, and the original is unchanged.
4. Same key used by a different customer → a separate order (scoping works).

**Commands.** `npm test` runs unit and integration tests and needs `docker compose up -d`. `npm run test:unit` runs without Docker. Both are set up as Vitest projects.

## 10. Phases and commits

| # | Phase | ~Time | Ends with commits |
|---|---|---|---|
| 0 | Setup | 5m (left) | done: `chore: scaffold Next.js app with TypeScript` (5937a9f), `docs: add CLAUDE.md with project rules` (08b6780). Left: `chore: log prompts with a UserPromptSubmit hook` · `docs: add implementation plan` |
| 1 | DB + seed | 35m | `chore: disable cacheComponents` · `chore(db): docker-compose postgres and .env.example` · `feat(db): prisma schema and initial migration` · `feat(db): seed admin and customers` |
| 2 | State machine | 20m | `feat(domain): order state machine and AppError` · `test(domain): transition table tests` |
| 3 | Order creation | 40m | `feat(http): error mapping and handler wrapper` · `feat(orders): idempotent createOrder service and repository` · `feat(api): POST /api/orders` · `test(orders): integration test for idempotent creation` |
| 4 | Providers + worker | 40m | `feat(providers): MailboxProvider strategy with google/microsoft mocks` · `feat(worker): SKIP LOCKED claim with lease and fencing token` · `feat(worker): sequential provisioning loop and lease reaper` |
| 5 | Auth | 30m | `feat(auth): signed session cookie and login/logout` · `feat(auth): proxy redirect and role guards` |
| 6 | Admin screens | 30m | `feat(orders): detail page with mailboxes, audit log and refresh` · `feat(admin): order list with filters and pagination` · `feat(admin): retry endpoint and button` |
| 7 | Customer screens | 20m | `feat(orders): customer order list` · `feat(orders): create form with per-submit idempotency key` |
| 8 | Docs + video | 30m | `docs: README with clean-clone setup` · `docs: ARCHITECTURE.md` · `docs: AI_WORKLOG.md` (+ record the 2–3 min demo) |

**Total ≈ 4 h 10 m** (down from about 4 h 30 m), still about 10 minutes over budget.
- The cuts already applied save about 20 minutes: the GET APIs, the heartbeat, concurrency in the worker, and polling.
- **If behind at the 3-hour mark:** go straight to phase 8 and list what is unfinished in the README, as the brief asks. Phases 6–7 already reuse the detail page, so the customer views are cheapest to leave partial.
- **Before auth exists (phases 3–4):** `getActor()` returns the seeded customer behind a `// TODO(auth)` that phase 5 removes.
- **AI_WORKLOG timing:** `docs/prompt-log.md` timestamps give real per-phase times. Note where Claude was wrong as you go.

**Prisma version (phase 1, checked 2026-12-16).**
- On npm, `prisma`'s `latest` tag is **`8.0.0-rc.43`, a release candidate**, so a plain `npm install prisma` would pull pre-release software. Always pin the version.
- Use stable **`7.10.1`** for `prisma`, `@prisma/client` and `@prisma/adapter-pg`. Prisma 7 needs `prisma.config.ts`, a generator output path, the pg driver adapter, and the seed configured in the config file. Follow the installed version's docs.
- **Time-box the Prisma 7 setup to 15 minutes.** If it overruns, pin **`6.19.3`** (classic setup) and record why in AI_WORKLOG and ARCHITECTURE.
- `tsx` (dev dependency) runs the seed and the worker, and it resolves the `@/` alias.

## 11. Decisions and remaining risks

**Decided:**
- An expired lease moves the order to FAILED, and the admin retries it.
- Idempotency keys never expire (known limitation, listed in the README).
- Reusing a key with a different payload returns 409.
- Admins don't create orders.
- `cacheComponents` is turned off in phase 1.
- The form gets a new idempotency key after each successful submit.
- Provider calls are made per mailbox, and demo determinism comes only from `PROVIDER_FAILURE_RATE`.

**Remaining risks:**
1. **Prisma 7 setup cost.** It is time-boxed, with the 6.19.3 fallback above.
2. **A fixed lease couples to order size.** See section 5. Fencing keeps an overrun safe, but it could fail a slow yet healthy order, which the admin can then retry.
3. **The proxy only does optimistic checks.** In Next 16, `middleware.ts` is `proxy.ts`. Real authorization lives in services and policies.
4. **The README on a clean clone.** Postgres on 5432 is why the container maps to 5433. Test the README from a fresh `git clone` into a temp folder before submitting.
5. **The brief's priority list puts tests last; this plan builds them inside phases 2–3.** Those phases are where idempotency and the state machine are built, so the tests come almost free there.

## 12. Decisions log

These are decisions and findings from the working sessions, in order. Design decisions from the plan review are in section 11.

| Date | Decision / finding | Why |
|---|---|---|
| 2026-12-16 | **The npm connection on this machine is unreliable.** The first `create-next-app` install failed with `ECONNRESET`. Fix: set `NODE_OPTIONS=--dns-result-order=ipv4first` before `npm install`. Also recorded in `CLAUDE.md`. | The first request to registry.npmjs.org took about 16 s and later ones about 150 ms, a sign of a slow IPv6 path. Preferring IPv4 made installs reliable. |
| 2026-12-16 | **A truncated SWC binary was deleted and downloaded again.** `next dev` failed with "Failed to load SWC binary … not a valid Win32 application". We deleted `node_modules/@next/swc-win32-x64-msvc` and reinstalled it (52 MB → 115 MB). | The interrupted install had left a half-downloaded native binary. If it happens again: check the file size and reinstall that one package. |
| 2026-12-16 | **`npm run typecheck` = `next typegen && tsc --noEmit`.** | The route types (`PageProps`, `LayoutProps`) are generated into `.next/types`. Without typegen first, `tsc` fails on a clean clone. |
| 2026-12-16 | **Vitest 5 added; `@types/node` updated from ^20 to ^24.** | Vitest 5 requires `@types/node` 22 or later, and npm stopped on the conflict. The runtime is Node 24, so ^24 matches. We did not force it with `--legacy-peer-deps`. |
| 2026-12-16 | **The Vitest config is `vitest.config.mts`, maps `@/` → `src/`, and has `passWithNoTests: true` for now.** | `.mts` stops Vite's "ESM in a CommonJS-loaded file" warning. `passWithNoTests` keeps `npm test` passing until the first test exists; remove it then, so a broken include pattern can't pass silently. |
| 2026-12-16 | **The Prisma version is pinned; `latest` is never installed.** Use 7.10.1, with 6.19.3 as the fallback (see section 10). | `npm view prisma dist-tags` showed `latest` = `8.0.0-rc.43`, a release candidate. An unpinned install would pull pre-release software. |
| 2026-12-16 | **Prompts are logged by a project hook.** A `UserPromptSubmit` hook (`.claude/settings.json` → `.claude/hooks/log-prompt.mjs`) appends every prompt to `docs/prompt-log.md`, and prompts tagged `[key]` to `docs/key-prompts.md` with an empty `Outcome:` line. | This is evidence for AI_WORKLOG (key prompts, per-phase timings). The hook never blocks or changes a prompt: no stdout, always exit 0. It was tested with normal, `[key]`, empty, invalid-JSON and Windows-path inputs. |
| 2026-12-16 | **Working rules** (also in `CLAUDE.md`): Claude runs no git commands, and the user makes every commit; every agreed decision is documented in the repo; Claude asks open questions when unsure; `docs/AI_WORKLOG.md` is edited only by the user. | The user's own steering and commits are part of what is reviewed. |
| 2026-12-16 | **Phase 1: `cacheComponents` and `partialPrefetching` are both off.** | As decided in section 11. The Next 16 docs say `partialPrefetching` only works together with `cacheComponents`, so both came out of `next.config.ts`. |
| 2026-12-16 | **Phase 1: Prisma 7.10.1 kept**, so the 6.19.3 fallback wasn't needed. Setup fit well inside the 15-min time-box. | To learn the exact v7 layout, `prisma init` was run in a scratch folder rather than the project. In the project it would also have added `.claude/skills/`, `.agents/` and `skills-lock.json`. Its bundled seed example builds `PrismaClient()` without a driver adapter, while the v7 Postgres guide requires one; we followed the guide. |
| 2026-12-16 | **Phase 1: `prisma.config.ts` reads `process.env.DATABASE_URL`, not Prisma's `env()` helper.** | `env()` throws when the variable is unset. `prisma generate` runs on `postinstall`, before a fresh clone has a `.env`. Tested by renaming `.env`: generate still succeeds. |
| 2026-12-16 | **Phase 1: the Postgres health check runs over TCP (`pg_isready -h 127.0.0.1`).** | On first start, Postgres runs a temporary socket-only server for init. A socket health check reported "healthy" during it, and the next command failed with "the database system is starting up". This would break `db:setup` on a clean clone. |
| 2026-12-16 | **Phase 1: `.gitignore` gets `!.env.example`.** | The scaffold's `.env*` rule would otherwise have kept `.env.example` out of the repo. |
| 2026-12-16 | **Phase 1: `src/lib/password.ts` (scrypt) and `src/domain/orderRequest.ts` (`requestHash`) were created early.** | The seed needs real password hashes and real request hashes. Both are small and pure, and phases 3 and 5 reuse them; their unit tests come in those phases. |
| 2026-12-16 | **Phase 1: the seed is re-runnable and follows the state machine.** Users are upserted by email and orders by `(customerId, idempotencyKey)`. Each seed order has a full audit trail (created → PROVISIONING → ACTIVE/FAILED). Data: Alice has an ACTIVE Google order and a FAILED Microsoft order (for the retry demo); Bob has one ACTIVE order. | A reviewer can run `db:seed` twice without errors, and the seed data never shows a history the state machine wouldn't allow. |
| 2026-12-17 | **Phase 2: `AppError` carries a code, a message and details, never an HTTP status.** Section 3 had said `AppError('INVALID_TRANSITION', 409, …)`, which contradicted section 7; section 3 is now corrected. | The domain must not know about HTTP. One map in `src/lib/http.ts` (phase 3) turns codes into statuses. |
| 2026-12-17 | **Phase 2: domain types are plain string unions in `src/domain/types.ts`, not Prisma enums.** | This keeps `src/domain` free of Prisma imports. The values must match `schema.prisma`, and the repository layer (phase 3) will check that at compile time. |
| 2026-12-17 | **Phase 2: order creation is modelled as the transition `null → PENDING` (CUSTOMER).** `INVALID_TRANSITION` details include `reason: NO_SUCH_TRANSITION` or `ACTOR_NOT_ALLOWED`. | Creation goes through the same rule table and gets the same audit shape (`fromStatus = null`). The reason tells a missing transition apart from the wrong actor, in both the API response and the tests. |
| 2026-12-17 | **Phase 2: `deriveOutcome` is ACTIVE only if there is at least one mailbox and every one is ACTIVE.** A mailbox still PENDING, or an empty list, gives FAILED. | That situation should never happen, but if it did, the safe mistake is FAILED (the admin retries). The risky mistake would be marking a half-provisioned order ACTIVE. |
| 2026-12-17 | **Phase 2: the state-machine test writes the 5 valid transitions out by hand** instead of reading `TRANSITIONS`, then checks all 60 (from, to, actor) combinations. Checked with a mutation test: letting SYSTEM retry FAILED orders made 2 tests fail, and the file was then restored. | A test derived from the table it tests would still pass if the table were wrong. The mutation check proves the tests can fail. |
| 2026-12-17 | **Phase 2: `passWithNoTests` removed from the Vitest config.** | Real tests exist now (75 unit tests). From here, a broken include pattern fails loudly. |
| 2026-12-17 | **No docstrings or explanatory comments in code.** All files written so far were cleaned up. Five one-line comments were kept, each guarding a non-obvious choice: the TCP health check, `process.env` in `prisma.config.ts`, the hand-written CHECK in the migration, "expected values written by hand" in the state-machine test, and the secret / failure-rate hints in `.env.example`. | User rule. The "why" lives in this plan, not in the code. After the cleanup, `prisma migrate diff` shows no schema change. |
| 2026-12-17 | **Phase 3: the API takes `provider` in any case** (`google`, `GOOGLE`), and stores and returns it uppercase (`GOOGLE`). The domain is trimmed and lowercased before validation and hashing. | The brief writes `google`/`microsoft` in lowercase; the enum is uppercase. Accepting both is friendlier, and canonicalising before hashing means `Acme.com` and `acme.com` count as the same request. |
| 2026-12-17 | **Phase 3: the `Idempotency-Key` header is required** and must be 8–128 characters of `[A-Za-z0-9_-]`. A missing key is `VALIDATION_ERROR`, with the header named in `details`. | Every create needs a key, or a double-submit could make two orders. The format check stops junk keys. The header is validated as an object field, so the error names it. |
| 2026-12-17 | **Phase 3: Prisma stays in the repository.** The repository turns a unique violation (`P2002`) into `{ kind: "duplicate_key" }`, so the service never imports Prisma. The order, its mailboxes and the creation audit row are written with one nested `create`, which is atomic. | This keeps the layering rule. The integration race test confirmed that Prisma 7's `pg` adapter still reports unique violations as `P2002`. |
| 2026-12-17 | **Phase 3: if a duplicate key hits but the existing row can't be found, the service returns `CONFLICT` ("retry").** On key reuse, the error `details` include the existing `orderId`. | The row is missing only if the other transaction rolled back after our insert failed, which is rare. Retrying is then correct. The `orderId` belongs to the same customer, so it's safe to show. |
| 2026-12-17 | **Phase 3: `src/repositories/enumParity.ts` is a compile-time check** that the domain string unions equal the Prisma enums. Verified: adding a fake role makes `tsc` fail. | This closes the gap left by keeping Prisma out of `src/domain` (see the phase 2 entry). |
| 2026-12-17 | **Phase 3: Vitest has two projects, `unit` (no database) and `integration` (Docker Postgres, `mailbox_test`).** `npm test` runs both, and Docker must be running. `npm run test:unit` runs without Docker. Global setup runs `prisma migrate deploy` on the test database. Both the setup and the truncate helper refuse any database whose name doesn't end in `_test`. | The integration test must hit real Postgres (the brief, and the race case). The `_test` guard makes it impossible to wipe the dev data by mistake. |
| 2026-12-17 | **Phase 3: the integration test covers 7 cases:** create, sequential replay, **5 requests with the same key at once** (exactly 1 order and 4 replays), case/space-insensitive replay, key reuse with a different payload (409, original untouched), keys scoped per customer, and admins forbidden. Checked with 2 mutations: dropping `P2002` handling made 4 tests fail; skipping the hash compare made 1 fail. Both files were restored. | The race case is the one that matters most, and the mutations show the tests can actually fail. |
| 2026-12-17 | **Phase 3: checked over HTTP** on a temporary dev server: 201 create; 200 replay with `Idempotent-Replay: true`; 409 key reuse; 400 field errors; 400 missing key; 400 broken JSON; 405 GET. The test order was then deleted from the dev database. | This shows the route handler and the error shape work end to end, not only the service. |
| 2026-12-17 | **Phase 3: until auth lands, `resolveActor()` in `authService` returns the seeded customer Alice** (marked `TODO(auth)`). The seed now uses the shared `mailboxAddresses`, `deriveOutcome` and `failureSummary` helpers instead of its own copies. | Per the plan (section 10); phase 5 removes the stub. Sharing the helpers keeps the seed data identical in format to real data. |
| 2026-12-17 | **Phase 4: the provider abstraction is a Strategy pattern.** `MailboxProvider` (in `src/providers/types.ts`) has one method, `createMailbox({ idempotencyKey, address, domain })`, which returns `{ ok, providerRef }` or `{ ok: false, error }`. `GoogleMockProvider` and `MicrosoftMockProvider` extend a shared `MockProvider`, and each sets only its own ref prefix (`gws-` or `m365-`) and error message. `createProviderRegistry()` returns a `Record<ProviderName, MailboxProvider>`, so adding a provider to the enum without a registry entry is a compile error. The service receives the registry as a dependency. | This follows plan section 6. Injecting the registry lets the integration tests use scripted providers (ok, fail, hang, throw) without patching any modules. |
| 2026-12-17 | **Phase 4: how the mocks behave.** Each call waits `PROVIDER_DELAY_MS` × (0.5 to 1.5), capped at 4 s, then fails with probability `PROVIDER_FAILURE_RATE`. Successful calls are remembered by idempotency key (the mailbox id), so a repeat returns the same ref with no delay. `random` and `sleep` can be injected, so the unit tests are deterministic. There are no special rules based on the domain name. | The cap stays under the worker's 5 s call timeout. Demo determinism comes only from the failure rate (plan section 6). |
| 2026-12-17 | **Phase 4: the worker config is parsed with zod** (`src/lib/env.ts`). Blank values fall back to the defaults: 2000 ms, 0.2, 300 s. Invalid values, such as a rate above 1 or a lease of 0, stop the worker at start-up. The 5 s call timeout and 1 s poll interval are constants in `src/worker/index.ts`. | A typo in `.env` should fail loudly, not silently run with a broken lease or failure rate. |
| 2026-12-17 | **Phase 4: the claim is raw SQL**, `UPDATE … WHERE id = (SELECT … WHERE status='PENDING' ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`. It runs in one interactive transaction with the PENDING → PROVISIONING audit insert. | Prisma has no `SKIP LOCKED`. Tested by mutation: removing `FOR UPDATE SKIP LOCKED` made the concurrency test fail, with two workers claiming the same order. |
| 2026-12-17 | **Phase 4: fencing.** Every write a worker makes after the claim requires its `claimToken` and `status = 'PROVISIONING'`. A mailbox result is a single `UPDATE "Mailbox" … WHERE EXISTS (SELECT 1 FROM "Order" … AND "claimToken" = $token FOR SHARE)`; the finish step is `updateMany` with the same conditions plus the audit row, in one transaction. A write that changes 0 rows means the lease was lost, so the run is discarded and the result is `lease_lost`. | `FOR SHARE` means the reaper can't fail the order between the token check and the mailbox write. Tested by mutation: removing the fence made the lease test fail. |
| 2026-12-17 | **Phase 4: the reaper is one statement.** A data-modifying CTE moves every expired `PROVISIONING` order to `FAILED` (with `lastError = 'lease expired'`) and inserts its SYSTEM audit row, atomically. Every worker runs it once per loop iteration, before claiming. | It is atomic with no interactive transaction. If two workers reap at once, Postgres re-checks the `status` condition, so each order is reaped once. |
| 2026-12-17 | **Phase 4: raw SQL uses `(now() AT TIME ZONE 'UTC')`**, never a bare `now()`. | Prisma stores `TIMESTAMP(3)` without a time zone and holding UTC. A bare `now()` would depend on the session's time zone and could make leases expire early or late. |
| 2026-12-17 | **Phase 4: a re-run skips mailboxes that are already ACTIVE.** It calls the provider only for the rest and derives the outcome from all of the order's mailboxes. Provider timeouts and thrown errors become mailbox failures, with the message stored in `Mailbox.error`. | This is how retries resume (plan section 3). Tested by mutation: re-provisioning ACTIVE mailboxes made the resume test fail. |
| 2026-12-17 | **Phase 4: on SIGINT/SIGTERM, the worker stops claiming and exits after the current mailbox.** The unfinished order stays `PROVISIONING` until its lease expires, and then a reaper fails it. A second Ctrl+C forces exit. | This follows plan section 5, and it is listed in the README's known limitations. The alternative was to fail the order straight away on shutdown; it was rejected to keep one recovery path (the lease). |
| 2026-12-17 | **Phase 4: the integration tests (`tests/integration/provisioning.test.ts`, 8 cases) cover:** the success path with its full audit trail; a partial failure; a timeout and a thrown error; resume without re-provisioning ACTIVE mailboxes; idle; **8 concurrent workers on 4 orders, with each order claimed exactly once**; **a lease that expires mid-run, where the reaper fails the order and the stalled worker's late writes are fenced**; and a valid lease that isn't reaped. The real `npm run worker` was also run against the dev database, once with failure rate 0 (Google and Microsoft orders went ACTIVE) and once with failure rate 1 (FAILED, "3/3 mailboxes failed"). The demo orders were then deleted. | This shows the guarantees hold against real Postgres, not only in unit tests. |
| 2026-12-17 | **Phase 5: the session is an HS256 JWT signed with `jose` (pinned 6.3.1), stored in a cookie named `session`.** The cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` 8 h, and `Secure` in production. The token holds only `sub` (user id), `role`, `iat` and `exp`; no email, following the Next 16 auth guide's advice to keep personal data out of the payload. The payload's shape is checked with zod after the signature, so a validly signed token with an unknown role is rejected. `SESSION_SECRET` must be at least 32 characters, or the app fails loudly. | This follows plan section 8. Signing (not encrypting) is enough, because the token holds no secrets. |
| 2026-12-17 | **Phase 5: every page and API request looks the user up in the database** (`findSessionUser`), and the role used for authorization comes from the database, not the token. A deleted user's cookie stops working at once, and `npm run db:reset` (which gives users new ids) can't leave a stale cookie pointing at a missing user. | It costs one indexed primary-key read per request, which is fine for an internal tool. This keeps role changes and deletions effective immediately. |
| 2026-12-17 | **Phase 5: the proxy (`src/proxy.ts`) only checks the signature.** It skips `/api`, `_next` and files with an extension. With no valid cookie it redirects to `/login?next=<path>`; on `/login` with a valid cookie it redirects to `/`. It never touches the database. Real checks run in pages (`requirePageUser(role?)`), API routes (`requireApiUser()`, which returns 401 JSON rather than a redirect) and services (for example, `createOrder` returns FORBIDDEN for admins). | The Next 16 docs say the proxy runs on every route, including prefetches, so it should only make optimistic checks. API clients need JSON errors, not redirects. |
| 2026-12-17 | **Phase 5: the Next-specific auth code lives in `src/app/_lib/auth.ts`** (a private folder, not a route). `src/lib/session.ts` is plain code with no Next imports, so both the proxy and the unit tests can use it. | `services/` stays free of `next/headers`, and the cookie is only ever read or written in one file. |
| 2026-12-17 | **Phase 5: login doesn't reveal which emails exist.** A wrong password and an unknown email both return 401 "Invalid email or password". An unknown email still runs a scrypt check against a dummy hash, so the response time is about the same. Emails are trimmed and lowercased. | This blocks account discovery through error messages or timing. |
| 2026-12-17 | **Phase 5: `next` redirects are checked** (`safeRedirectPath`): only same-site paths are allowed; `//host`, `/\host` and absolute URLs fall back to `/`. | Without the check, `/login?next=` could be used as an open redirect. |
| 2026-12-17 | **Phase 5: login and logout are JSON route handlers, not server actions.** The login form is a client component that posts JSON and then calls `router.replace(next)` and `router.refresh()`. The header (shown on every page once signed in) shows the user's email and role and has a Sign out button. Until phases 6–7, `/` shows "Welcome, <email>"; it switches to a redirect by role once the order screens exist. | This follows plan section 8 (mutations only through route handlers): one error format, and it works with `curl`. The home page is a placeholder so there is somewhere to land after login. |
| 2026-12-17 | **Phase 5: CSRF.** The `SameSite=Lax` cookie isn't sent with cross-site POSTs, and all state changes are POSTs to `/api/*`. No CSRF token is used. | This is enough for same-site use; a known limitation if the app were ever embedded cross-site. |
| 2026-12-17 | **Phase 5: checks.** 22 new tests: session sign/verify (wrong secret, tampering, expiry, unknown role, cookie options), secret and redirect validation, and `authenticate` against Postgres (same error for a wrong password and an unknown email, a case-insensitive email, a deleted user). Mutation runs all failed the tests: skipping the password check (1 test), a different message for unknown emails (1), ignoring the signature (3) and not validating the role (1). Also checked over HTTP on a dev server, 14 cases: redirects with and without a cookie, `next`, a 401 with the same message for a wrong password and an unknown email, the cookie flags, a 201 order as Alice, a 403 as the admin, a 401 without a cookie, a forged admin token rejected, and logout clearing the cookie. The test order was deleted afterwards. | This shows the auth guarantees hold end to end. |
| 2026-12-17 | **`npm audit`: 3 high-severity findings, all in the Prisma CLI's dependency `effect` (a regex denial-of-service, ReDoS).** They are dev tooling only, not in the app's runtime path, and fixing them would mean leaving the pinned Prisma 7.10.1. Left as they are, and recorded here. | `jose` added no findings. |
| 2026-12-17 | **Phase 6: access rules are pure functions in `src/domain/policies.ts`** (`canViewOrder`, `canViewAllOrders`, `canRetryOrder`, `canCreateOrder`), and services enforce them. Customers who ask for another customer's order get `NOT_FOUND`. `listOrders` always limits customers to their own orders, whatever filters they pass, so phase 7 can reuse the same service. `createOrder` now uses `canCreateOrder` instead of its own role check. | This follows plan sections 7–8. The proxy and the page guards are not the only line of defence. |
| 2026-12-17 | **Phase 6: retry is checked, then applied with compare-and-set.** `retryOrder` checks the policy (`FORBIDDEN`), then that the order exists (`NOT_FOUND`), then `assertTransition(current, PENDING, ADMIN)` (`INVALID_TRANSITION`). Then, in one transaction: `updateMany WHERE id AND status='FAILED'` → `PENDING` with `lastError` cleared; FAILED mailboxes → PENDING with `error` cleared, while ACTIVE ones are kept; and an ADMIN audit row. If 0 rows change, the result is `CONFLICT`. | This follows plan section 3. Five simultaneous retries apply exactly once, with one audit row. Tested by mutation: removing the `status='FAILED'` condition made that test fail. |
| 2026-12-17 | **Phase 6: list filters come from the URL** (`?status=&provider=&page=`) and are parsed by `orderListQuerySchema`. Invalid or blank values are ignored rather than returning an error page, and a page number below 1 becomes 1. 20 per page, sorted by `createdAt DESC, id DESC` so pages are stable. The list and the count run in one `$transaction`. The filter form is a plain `GET` form, so it works without JavaScript and filtered views can be bookmarked. | A hand-edited URL should never crash the admin screen. The existing `[status, createdAt]` and `[provider, createdAt]` indexes cover these queries. |
| 2026-12-17 | **Phase 6: the detail page `/orders/[id]` serves both the owner and admins.** It shows the summary, each mailbox (status, provider ref, error) and the audit timeline. Audit actors are shown as the user's email for CUSTOMER and ADMIN rows, and the worker id for SYSTEM rows. Retry shows only for admins, and only on FAILED orders. There is a **Refresh** button (`router.refresh()` inside a transition) and no polling. The admin home `/` now redirects to `/admin/orders`; the customer home is still a placeholder until phase 7. | This follows plan section 8, with polling cut to stay in budget. |
| 2026-12-17 | **Phase 6: shared components** (`OrderTable`, `OrderFilters`, `Pagination`, `StatusBadge`, `RefreshButton`, `RetryButton`) get their data only through props. The two buttons are client components that call the JSON API and then refresh. | Phase 7's customer list reuses `OrderTable` with the customer column and retry hidden. |
| 2026-12-17 | **Phase 6: checks.** 17 new tests: policies, list-query parsing, and 10 integration tests (the retry flow; retry followed by a worker run that provisions only the failed mailbox, with a 6-row audit trail; retry of non-FAILED orders; forbidden and unknown orders; 5 simultaneous retries; filters; pagination; customer scoping; detail actors; another customer's order returns NOT_FOUND). Mutation runs all failed the tests: no compare-and-set (1 test), resetting ACTIVE mailboxes (2), skipping the view policy (1), an unscoped customer list (1). Five clean runs in a row passed. Also checked over HTTP: admin redirect, the list, filters, ignored junk filters, a customer blocked from `/admin`, the detail page as admin and as owner (no Retry), another customer getting a 404, retry returning 403/401/200/409/404, and the worker finishing the retried order, with the full timeline on the page. The test order was deleted afterwards. | This shows the admin flow works end to end. |
| 2026-12-17 | **Phase 7: customer screens.** `/orders` lists the customer's own orders, reusing `listOrders` (which limits customers to their own orders), `OrderTable` (without the customer and retry columns), the filters and pagination. It has an empty state with a link to place a first order. `/orders/new` holds the create form. `/` now redirects by role (`/admin/orders` or `/orders`). The header shows My orders and New order for customers. Admins who open the customer pages are sent home, which redirects them to the admin list. The detail page links back to My orders, and shows a hint to press Refresh while an order is PENDING or PROVISIONING. | This follows plan section 8, and finishes the redirect-by-role that phase 5 deferred. |
| 2026-12-17 | **Phase 7: the form's idempotency key.** The form holds `crypto.randomUUID()` in state and sends it as `Idempotency-Key`. The rule is in `src/lib/orderSubmission.ts` (`classifySubmitResponse` and `shouldRotateKey`), so it can be unit tested. **A new key** is made after 201 (created), 200 (replay) or 409 `IDEMPOTENCY_KEY_REUSED`. In the 409 case the form says it was already submitted with different details, links to the earlier order, and lets the next submit place a new order. **The same key is kept** after a validation error, 401, `CONFLICT`, a 5xx or a network failure, because nothing was stored or the outcome is unknown, so a resubmit replays. | This follows plan section 4. Rotating on `key_reused` stops the form getting stuck returning 409 for ever. |
| 2026-12-17 | **Phase 7: field errors from the server appear under each field**, which gets a red border and `aria-invalid`. The browser's own checks (`required`, `min`/`max` 1–50) run first. The server's zod schema is still what decides. | The same rules hold for `curl` and for the UI. |
| 2026-12-17 | **Phase 7: checked in a real browser.** Headless Chrome was driven over the DevTools protocol by a throwaway script, using Node's built-in WebSocket and no new dependencies. It confirmed: signed out goes to `/login`; a customer lands on `/orders`; the server's domain error shows under the field; a 400 then a 201 used **the same key**; Back after a success and submitting again used **a new key** and gave 201; a **triple-click sent 3 requests with one key** (201, 200, 200), and the database held exactly one order; an admin lands on `/admin/orders`. Screenshots of every screen were reviewed. They led to two fixes: invalid fields weren't highlighted, and new orders showed "attempt 0" (now "not started yet"). The test orders were deleted afterwards. | Client-side behaviour can't be checked with `curl`. The triple-click result shows that idempotency, not the button being disabled, is what prevents duplicates. |
| 2026-12-17 | **The order domain must have a real top-level domain** (user's choice, option B). Found during manual testing: `xyz.urjrj` passed the format check and was provisioned. Now `createOrderSchema` first checks the format (on failure it stops and shows one message), then uses `domainNameProblem()` (`src/domain/domainName.ts`, built on `tldts` pinned 7.6.9 and its bundled Public Suffix List). It rejects endings that aren't on the official list (`.urjrj`, `.local`, `.baz`): **"\".urjrj\" is not a real top-level domain"**. It also rejects a bare suffix with no name in front: `co.uk` gets "Enter your own domain, not just a suffix like co.uk". Accepted: `acme.com`, `mail.acme.com`, `shop.co.uk`. | Options considered: A, format only (the recommendation); **B, check the ending against the official list (chosen)**; C, a DNS lookup when ordering (rejected: slow, needs the internet, tests become flaky). The list ships with the package, so there are no network calls. It can go out of date as new top-level domains appear, which is fixed by bumping `tldts`. The domain's existence and ownership are still not checked; a real provider would do that. |
| 2026-12-17 | **To check in phase 8: npm "allow-scripts".** While installing `tldts`, this npm version warned that install scripts for `@prisma/engines`, `prisma` and `esbuild` need approval (`npm approve-scripts`). The existing `node_modules` was unaffected, but a clean clone may skip those scripts. The README clean-clone test in phase 8 must confirm that `npm install` → `db:setup` → `dev` → `worker` → `test` all work. | The README must work on a clean machine; the brief lists this as a red flag. |
| 2026-12-17 | **Phase 8: clean-clone check (passed).** Claude runs no git commands, so a clone was simulated: the working tree was copied to a temp folder without anything `.gitignore` excludes (`node_modules`, `.next`, `src/generated`, `.env`), under a different folder name so Docker made a new, empty volume. The README steps were then followed exactly: `npm install` 131 s (`postinstall` generated the Prisma client); `cp .env.example .env`; `npm run db:setup` 10 s (migrated and seeded a fresh volume); typecheck 6 s; `npm test` 176/176 in 10 s; `npm run dev` + `npm run worker` → login 200 → order 201 → worker → ACTIVE → order page 200, with no errors in the dev log; `npm run build` passed (11 dynamic routes + proxy). About 3 minutes in all, with a warm npm cache and the Postgres image already downloaded. The earlier npm "allow-scripts" warning didn't affect a fresh install. | The brief lists "a README that fails on a clean machine" as a red flag. The fixed `container_name` meant the user's container had to be removed for the test (`docker compose down`, keeping its volume); it was restored with `npm run db:up` and the data was intact. The copy and its volume were deleted. |
| 2026-12-17 | **Phase 8: the prompt-log hook never fired in this session.** The script works when piped a test payload, and `.claude/settings.json` is valid. Hooks load when a session starts, and the settings file was created partway through this session, so nothing was logged. The README now says when the hook loads. Per-phase times for AI_WORKLOG were taken from the session transcript's timestamps instead. | Being honest about the evidence: the README had claimed the hook "logs every prompt". |
| 2026-12-17 | **Phase 8: `docs/ARCHITECTURE.md` written.** It names 11 patterns (layered service/repository, state machine, compare-and-set, idempotency key, Strategy and registry, template method, database-as-queue worker, lease and fencing token, a single error type and mapper, policy functions, stateless signed session), each with where it lives, why, and the alternative rejected. It also covers the request and worker flows, and the testing approach. The README was reorganised for reviewers: quick start, tests, features, demo script, settings, API, architecture, how it was built, and the final known limitations. | Brief deliverables. |
