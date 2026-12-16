# Mailbox Order Manager

> **Demo video:** _coming soon (link added at the end of the build)_

An internal tool for a company that sells pre-warmed Google and Microsoft mailboxes. Customers order mailboxes for a domain. A background worker provisions them through a provider abstraction. Admins see every order, its audit log, and can retry failed ones.

Built as a take-home task with Claude Code as the only AI tool. The brief is in [docs/BRIEF.md](docs/BRIEF.md).

## What it does

- **Login with seeded users and two roles.** Customers see only their own orders; admins see all of them.
- **Idempotent order creation.** A customer orders mailboxes with a domain, a provider (`google` or `microsoft`) and a mailbox count from 1 to 50. Sending the same `Idempotency-Key` twice never creates two orders, even if both requests arrive at the same moment.
- **State machine:** `PENDING → PROVISIONING → ACTIVE | FAILED`, and an admin can retry `FAILED → PENDING`. Invalid transitions are rejected, and every transition is written to an audit log.
- **Background worker.** It claims orders with `FOR UPDATE SKIP LOCKED`, a lease and a fencing token, so two workers running at once never process the same order. It provisions each mailbox through mocked Google and Microsoft providers, which take a few seconds per call and fail about 20% of the time.
- **Screens:**
  - Customer: order list, create form, and order detail with per-mailbox status and audit log.
  - Admin: list with status and provider filters, pagination and a retry button.
- **Validation and errors.** Input is validated with zod, and every error comes back in the same JSON shape.

## Tech stack

Next.js 16 (App Router) · TypeScript (strict) · PostgreSQL 16 in Docker · Prisma 7 · zod · Vitest · Tailwind CSS 4

## Architecture at a glance

```
src/app            UI + thin route handlers: parse → call service → map errors
src/services       business logic (order creation, provisioning, auth)
src/repositories   the only place Prisma is used
src/domain         pure logic: state machine, errors, outcome rules (no Prisma, no Next.js)
src/providers      MailboxProvider interface + Google/Microsoft mocks (Strategy pattern)
src/worker         separate Node process, uses the database as the queue
```

The full design is in [docs/PLAN.md](docs/PLAN.md): data model, state machine table, idempotency, worker claim and lease, error shape, routes, test plan, and a dated decisions log. `docs/ARCHITECTURE.md` (design patterns, and the alternatives we rejected) comes at the end of the build.

## Getting started

**Prerequisites:** Node 24, Docker Desktop (running).

```bash
npm install
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
npm run db:setup              # starts Postgres on port 5433, applies migrations, seeds data
npm run dev                   # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run db:setup` | Start Postgres, apply migrations, seed. Safe to re-run. |
| `npm run db:reset` | Drop everything, re-migrate, re-seed |
| `npm run db:seed` | Re-run the seed (idempotent) |
| `npm run worker` | Start the provisioning worker (a separate process; run it next to `npm run dev`) |
| `npm test` | Unit + integration tests (Docker must be running) |
| `npm run test:unit` | Unit tests only, no database needed |
| `npm run test:int` | Integration tests against the real Postgres (`mailbox_test` database) |
| `npm run typecheck` | Generate Next.js route types, then `tsc --noEmit` |
| `npm run lint` | ESLint |

Postgres uses **host port 5433**, so it doesn't clash with a local Postgres on 5432.

### Seeded logins

| Role | Email | Password |
|---|---|---|
| Admin | `admin@example.com` | `admin123` |
| Customer | `alice@example.com` | `customer123` |
| Customer | `bob@example.com` | `customer123` |

Alice has one ACTIVE and one FAILED order, so the admin retry can be shown right away. Bob has one ACTIVE order.

## Build progress

The build follows the phases in [docs/PLAN.md](docs/PLAN.md#10-phases-and-commits). Each phase ends with small commits.

| Phase | Status |
|---|---|
| 0. Setup: scaffold, CLAUDE.md, plan, prompt-logging hook | Done |
| 1. Database: Docker Postgres, Prisma schema and migration, seed | Done |
| 2. Domain: state machine, AppError, outcome rules (75 unit tests) | Done |
| 3. Idempotent order creation: `POST /api/orders`, integration test incl. 5 concurrent requests | Done |
| 4. Provider abstraction + worker: SKIP LOCKED claim, lease, fencing token, reaper | Done |
| 5. Auth: login/logout, signed session cookie, proxy redirect, role guards | Done |
| 6. Admin screens: order list with filters and pagination, order detail with mailboxes and audit log, retry | Done |
| 7. Customer screens: my orders, create form with a per-submit idempotency key | Done |
| 8. Docs + demo video | Next |

### Sign in

Open http://localhost:3000. You are sent to `/login`; sign in with one of the seeded logins above.

### Customer screens

Sign in as `alice@example.com` / `customer123`. You land on **My orders** (`/orders`), with the same filters and paging as the admin list, limited to your own orders.

- **New order** (`/orders/new`): enter a domain, choose Google Workspace or Microsoft 365, and a number of mailboxes (1–50). Submitting takes you to the order page; start the worker (`npm run worker`) and press **Refresh** to watch it move to `ACTIVE` or `FAILED`.
- **Double submits are safe.** The form sends an `Idempotency-Key` header. Clicking several times, or resubmitting after a network error or a validation error, reuses the same key, so the server returns the same order instead of creating another. After a successful submit the form switches to a new key, so going Back and ordering again creates a new order.

### Admin screens

Sign in as `admin@example.com` / `admin123`. You land on **All orders** (`/admin/orders`):

- **Filter** by status and provider, and page through results 20 at a time. Filters are in the URL, so a filtered view can be bookmarked.
- **Click an order id** to open its detail page (`/orders/<id>`): each mailbox's status, provider ref and error, plus the full audit log (who moved the order between which statuses, and why).
- **Retry** appears on `FAILED` orders, in the list and on the detail page. It moves the order back to `PENDING` and resets only the failed mailboxes; the worker then provisions just those.
- **Refresh** reloads the data; nothing polls automatically.

Customers can open the detail page of their own orders only; anyone else's order shows as not found.

### Run the worker

```bash
npm run worker
```

- **What it does.** Every second it fails any order whose lease has expired, then claims the oldest `PENDING` order and provisions its mailboxes one at a time. You can run several workers at once; they never claim the same order.
- **Ctrl+C** stops it after the current mailbox. The order it was working on stays `PROVISIONING` until its lease expires; the next worker then marks it `FAILED`, and an admin can retry it.
- **Settings** (in `.env`, read at start):

| Variable | Default | Meaning |
|---|---|---|
| `PROVIDER_DELAY_MS` | `2000` | Mock delay per mailbox (jittered ±50%, capped at 4 s) |
| `PROVIDER_FAILURE_RATE` | `0.2` | Chance each mailbox fails: `0` = always succeed, `1` = always fail |
| `WORKER_LEASE_SECONDS` | `300` | How long a claim lasts before the order counts as abandoned |

- **For a predictable demo**, start the worker with the failure rate set for the outcome you want, e.g. `PROVIDER_FAILURE_RATE=0 npm run worker` for a success, `PROVIDER_FAILURE_RATE=1 npm run worker` for a failure. (PowerShell: `$env:PROVIDER_FAILURE_RATE=0; npm run worker`.)

### Try the API (until the screens exist)

Sign in first and keep the session cookie in a file:

```bash
curl -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"customer123"}'

curl -i -b cookies.txt -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: my-first-order-01" \
  -d '{"domain":"example.com","provider":"google","mailboxCount":3}'
```

What to expect:
- **First request:** `201 Created`.
- **The same request again:** `200 OK` with `Idempotent-Replay: true`, and the same order.
- **The same key with a different body:** `409` with `IDEMPOTENCY_KEY_REUSED`.
- **No cookie:** `401`. **Signed in as the admin:** `403` (admins don't create orders).

Errors always look like `{"error":{"code","message","details"?}}`.

## How this was built with Claude Code

- **Plan first.** [docs/PLAN.md](docs/PLAN.md) was written and reviewed before any code. The review changed seven things: cut scope, simplified the worker lease, settled the failure model, and others.
- **Rules for the AI** live in [CLAUDE.md](CLAUDE.md):
  - layering rules
  - no git commands by Claude (every commit is made by hand)
  - decisions documented in the repo
  - no unnecessary comments
- **Decisions log** ([docs/PLAN.md](docs/PLAN.md#12-decisions-log)) records each decision and finding with its reason. Examples:
  - a Docker health check that reported "ready" too early
  - Prisma's npm `latest` tag pointing to a release candidate
  - a plan inconsistency caught in review
- **Prompt log.** A `UserPromptSubmit` hook ([.claude/hooks/log-prompt.mjs](.claude/hooks/log-prompt.mjs)) logs every prompt with a timestamp, as evidence for `docs/AI_WORKLOG.md`.

## Known limitations (so far)

- **Idempotency keys never expire.**
- **No auto-refresh.** Order status changes appear when you press Refresh.
- **A retry clears each failed mailbox's error message.** The audit log keeps the order-level reason (for example "2/3 mailboxes failed") for every attempt.
- **No rate limiting or lockout on login.** Sessions last 8 hours and are not refreshed. Signing out clears the cookie in that browser, but a copied token stays valid until it expires, unless the user is deleted.
- **A fixed 5-minute worker lease.** A crashed worker's order stays `PROVISIONING` for up to 5 minutes before it is marked `FAILED` and can be retried.
- **The mock providers only deduplicate mailboxes within one worker process.**
- **Stopping a worker leaves its current order `PROVISIONING` until the lease expires**, rather than handing it back straight away.
- **A provider call that times out is not cancelled**; the worker stops waiting and records the mailbox as failed. A real provider would need the idempotency key (the mailbox id, which is already sent) to make a retry safe.

The final list is completed in phase 8.
