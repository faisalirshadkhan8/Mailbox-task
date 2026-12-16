# Mailbox Order Manager

> **Demo video (2–3 min):** _link to be added_

An internal tool for a company that sells pre-warmed Google and Microsoft mailboxes. Customers order mailboxes for a domain. A background worker provisions them through a provider abstraction. Admins see every order, its audit log, and can retry failed ones.

Built as a take-home task with Claude Code as the only AI tool. The brief is in [docs/BRIEF.md](docs/BRIEF.md). The design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PLAN.md](docs/PLAN.md).

## Quick start (clean clone, about 5 minutes)

**Prerequisites:** Node.js 24 (npm 11) and Docker Desktop, running.

```bash
npm install                    # also generates the Prisma client
cp .env.example .env           # PowerShell: Copy-Item .env.example .env
npm run db:setup               # Postgres in Docker on port 5433 + migrations + seed
npm run dev                    # app on http://localhost:3000
```

In a **second terminal**, start the worker that provisions orders:

```bash
npm run worker
```

Open http://localhost:3000 and sign in:

| Role | Email | Password | Lands on |
|---|---|---|---|
| Admin | `admin@example.com` | `admin123` | All orders (`/admin/orders`) |
| Customer | `alice@example.com` | `customer123` | My orders: one ACTIVE and one FAILED order |
| Customer | `bob@example.com` | `customer123` | My orders: one ACTIVE order |

Postgres uses **host port 5433**, so it doesn't clash with a local Postgres on 5432. `.env.example` works as it is for local use. For anything shared, generate a real `SESSION_SECRET` (the command is in the file).

## Run the tests

```bash
npm test               # all tests: unit + integration (Docker must be running)
npm run test:unit      # unit tests only, no database needed
npm run test:int       # integration tests against the real Postgres (mailbox_test database)
npm run typecheck      # Next.js route types + tsc --noEmit
npm run lint
```

The integration tests use a separate `mailbox_test` database, migrated automatically and emptied before each test. They refuse to run against any database whose name doesn't end in `_test`, so your dev data is safe.

## What it does

- **Two roles.** Customers see only their own orders (another customer's order shows as *not found*). Admins see everything.
- **Idempotent order creation.** Domain, provider (`google` or `microsoft`) and 1–50 mailboxes. The form sends an `Idempotency-Key`: double clicks and resubmits after a network error return the same order, and the database guarantees one order even for simultaneous requests. A new key is used after each successful order.
- **State machine.** `PENDING → PROVISIONING → ACTIVE | FAILED`; an admin can retry `FAILED → PENDING`. Invalid transitions are rejected (`409 INVALID_TRANSITION`). Every transition is written to an audit log with who made it and why.
- **Background worker.** It claims orders with `FOR UPDATE SKIP LOCKED`, a lease and a fencing token, so several workers can run at once and never process the same order. Each mailbox goes through a mocked Google or Microsoft provider: a few seconds per call, about 20% failures.
- **Screens.**
  - **Customer:** My orders (filters, pages), New order form, order detail with each mailbox's status and the audit log.
  - **Admin:** All orders with status and provider filters, pagination and Retry, plus the same detail page.
  - **Refresh** reloads the data.
- **Validation and errors.** zod validates every input. Every error has the same JSON shape: `{"error":{"code","message","details"?}}`.

## Demo script: one success, one failure, then a retry

The mock's failure rate is set with an environment variable, so you choose the outcome:

```bash
PROVIDER_FAILURE_RATE=0 npm run worker      # every mailbox succeeds
PROVIDER_FAILURE_RATE=1 npm run worker      # every mailbox fails
# PowerShell: $env:PROVIDER_FAILURE_RATE=0; npm run worker
```

1. Start the worker with rate `0`. As Alice, open **New order**, order `success-demo.com` with 3 mailboxes, and press **Refresh**: the order becomes **ACTIVE**.
2. Restart the worker with rate `1`. Order `failure-demo.com` and press **Refresh**: the order becomes **FAILED**, with each mailbox's error.
3. Restart the worker with rate `0`. As admin, filter by `FAILED`, open the order, read the audit log and click **Retry**. Press **Refresh**: the order is **ACTIVE**, at attempt 2, with the retry in the audit log.
4. Run `npm test`.

## Worker settings

Set these in `.env`, or in the environment; they are read when the worker starts.

| Variable | Default | Meaning |
|---|---|---|
| `PROVIDER_DELAY_MS` | `2000` | Mock delay per mailbox (±50% jitter, capped at 4 s; each call times out at 5 s) |
| `PROVIDER_FAILURE_RATE` | `0.2` | Chance each mailbox fails: `0` = never, `1` = always |
| `WORKER_LEASE_SECONDS` | `300` | How long a claim lasts before a crashed worker's order is marked `FAILED` |

**Ctrl+C** stops the worker after the current mailbox. Press it again to force it to stop.

## All commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app (Turbopack) on http://localhost:3000 |
| `npm run worker` | Start a provisioning worker (run as many as you like) |
| `npm run db:setup` | Start Postgres, apply migrations, seed. Safe to re-run. |
| `npm run db:reset` | Drop everything, re-migrate and re-seed |
| `npm run db:seed` | Re-run the seed (safe to repeat) |
| `npm test` / `test:unit` / `test:int` | Tests (see above) |
| `npm run typecheck` / `lint` | Static checks |
| `npm run build` / `start` | Production build and server |

## Using the API directly

The UI uses the same JSON endpoints as `curl`.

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
- **First request:** `201`.
- **The same request again:** `200` with `Idempotent-Replay: true`, and the same order.
- **The same key with a different body:** `409 IDEMPOTENCY_KEY_REUSED`.
- **No cookie:** `401`. **As the admin:** `403`, because admins don't create orders.

Admins retry with `POST /api/admin/orders/<id>/retry`. Retrying an order that isn't `FAILED` gives `409 INVALID_TRANSITION`.

## Architecture at a glance

```
src/app            pages + thin route handlers: parse (zod) → call service → map errors
src/services       business logic: orders, provisioning, auth
src/repositories   the only place Prisma is used (plus raw SQL for SKIP LOCKED, fencing, reaper)
src/domain         pure logic: state machine, policies, errors, outcome rules
src/providers      MailboxProvider interface + Google/Microsoft mocks (Strategy)
src/worker         the worker process; Postgres is the queue
src/proxy.ts       redirects signed-out users to /login (optimistic only)
```

The patterns, where each one lives, why it was chosen and the alternative rejected are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How this was built with Claude Code

- **Plan first.** [docs/PLAN.md](docs/PLAN.md) was written and reviewed before any code. The review changed seven things, including the scope cuts, a simpler lease (no heartbeat) and the failure model.
- **Rules for the AI** are in [CLAUDE.md](CLAUDE.md):
  - the layering rules
  - Claude runs no git commands (every commit was made by hand)
  - every decision is documented in the repo
  - no unnecessary comments
- **Review, not trust.** Each safety mechanism was checked by breaking it on purpose and watching its test fail. Each phase was also exercised over HTTP; the create form was checked in headless Chrome.
- **Decisions log.** [docs/PLAN.md §12](docs/PLAN.md#12-decisions-log) records each decision and finding, with its reason. It includes several of Claude's own mistakes found by review, and one validation gap the user found by hand (`xyz.urjrj` was accepted).
- **Worklog.** Prompts, corrections and time per phase are in [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md). A `UserPromptSubmit` hook ([.claude/hooks/log-prompt.mjs](.claude/hooks/log-prompt.mjs)) logs prompts to `docs/prompt-log.md`. It loads when a Claude Code session starts.

## Known limitations

- **No auto-refresh.** Status changes appear when you press Refresh. Polling was cut to stay within the time budget.
- **Idempotency keys never expire.**
- **Domains are checked for format and a real top-level domain** (Public Suffix List), not for existence or ownership. `xyz.urjrj` is rejected; `made-up-name.com` is accepted.
- **Fixed 5-minute worker lease, no heartbeat.**
  - A crashed or stopped worker's order stays `PROVISIONING` for up to 5 minutes. Then it's marked `FAILED` and can be retried.
  - Raising the 50-mailbox limit or the 5 s call timeout would need a longer lease.
- **Timeouts don't cancel provider calls.** The worker stops waiting and records a failure. The mailbox id is sent as an idempotency key, so a real provider could make the retry safe. The mocks only remember keys within one worker process.
- **A retry clears each failed mailbox's error message.** The audit log keeps the order-level reason for every attempt.
- **Auth is minimal.**
  - There is no rate limiting or lockout on login, and no sign-up page.
  - Sessions last 8 hours and are not refreshed.
  - A copied token stays valid until it expires, unless the user is deleted.
- **`npm audit` reports 3 high-severity findings in the Prisma CLI's `effect` dependency.** It's a dev tool only, and fixing it would mean leaving the pinned Prisma 7.10.1.
- **Windows note:** if Vitest is run from Git Bash after `cd /e/...`, every test file fails. Use `npm test`, PowerShell, or `cd E:/...`.
