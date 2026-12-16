I'm building a take-home project with you. The full brief is below. Read it carefully.

Do NOT write any code yet. Your job in this step is to produce a plan I will review.

=== BRIEF START ===  
Whatto build

A small internal tool for a company that sells pre-warmed Google and Microsoft

mailboxes.

Login with seeded users and two roles: customer (sees own orders) and admin (sees

all).

A customer creates an order: domain, provider ( google or microsoft ), mailbox count

(1 to 50). Order creation is idempotent.

Status flow: PENDING → PROVISIONING → ACTIVE or FAILED . An admin can retry

FAILED → PENDING . Invalid transitions are rejected, and every transition is saved to an

audit log.

A background worker provisions mailboxes through a provider abstraction (mocked

Google and Microsoft, a few seconds per call, about 20% random failure). Running it

twice must never process the same order twice.

Screens: customer order list, create form, order detail with per-mailbox status and

audit log; admin list with status and provider filters, pagination and a retry button.

Input validation (for example zod) and consistent error responses.

Technical rules

Strict TypeScript, PostgreSQL with Prisma or Drizzle, migrations and seed data,

docker-compose.yml for Postgres, .env.example .

Layered code: no business logic in route handlers or components.

Unit tests for the state machine and one integration test for order creation.

Full Stack Engineer Test Task: Mailbox Order Manager (Next.js + PostgreSQL, built with Claude Code)

Page 1 of 3

docs/[ARCHITECTURE.md](http://ARCHITECTURE.md) : name each design pattern you used (for example Strategy,

state machine, repository or service layer, queue and worker), where it lives, why you

chose it, and one alternative you rejected.

Claude Code evidence

[CLAUDE.md](http://CLAUDE.md) in the repo root.

docs/AI_[WORKLOG.md](http://WORKLOG.md) : your planning approach, 3 to 5 key prompts, at least 2 times

Claude Code was wrong and how you fixed it, what you changed by hand, and time per

phase with a total.

Small, meaningful commits (no single giant commit).

Whatto submit

GitHub repo shared with us, and a README that runs on a clean clone in under 10

minutes: setup, migrations, seed, how to start the app and worker, admin and customer

logins, how to run tests, known limitations.

A 2 to 3 minute demo video linked at the top of the README: customer creates an

order, one success and one failure, admin sees the audit log and retries, tests run.

If you reach 4 hours, stop and list what is unfinished. Priority order: order creation and

state machine, provider abstraction and worker, admin list with retry and audit log,

customer views, tests.

How we review

Area Weight

Approach with Claude Code (planning, steering,

critical review)

25%

Design patterns and architecture 20%

Correctness and robustness (idempotency, safe

worker)

20%

Code quality and tests 15%

Time management against scope delivered 10%

Full Stack Engineer Test Task: Mailbox Order Manager (Next.js + PostgreSQL, built with Claude Code)

Page 2 of 3

Red flags: one giant commit, business logic in route handlers, no sign the AI output was

reviewed, a README that fails on a clean machine.

Rules: Claude Code is your onlyAI coding tool. The work must be your own, and you must

be able to explain every part in a follow-up call.

=== BRIEF END ===

Decisions I've already made (don't change these without asking):

- Next.js App Router, strict TypeScript, PostgreSQL via docker-compose (no Supabase, no hosted DB)
- Prisma for ORM and migrations, zod for validation, Vitest for tests
- Simple credentials login with a signed session cookie against seeded users (no NextAuth)
- Layers: src/app (UI + thin route handlers/server actions: parse → call service → map errors)

  → src/services (business logic) → src/repositories (only place Prisma is used)

  → src/domain (pure logic, e.g. state machine, no Prisma/Next imports)
- The worker is a separate Node script run with its own npm command, using the DB as the queue

Create docs/[PLAN.md](http://PLAN.md) containing:

1. Prisma data model: User (role), Order (status + provider enums, idempotency key),

   Mailbox (per-mailbox status), AuditLog (from, to, actor, timestamp). Include indexes

     and unique constraints and say why each exists.
2. Folder structure by layer, with one line per folder on what belongs there.
3. State machine: a table of every valid transition, who can trigger it (system/admin),

   and what happens on an invalid one.
4. Idempotency design: how createOrder behaves when the same key arrives twice,

   including two requests at the exact same moment, and when the same key comes

     with a different payload.
5. Worker design: how an order is claimed so that two workers running at once can

   never process the same order, where transactions start and end, and why provider

     calls are outside transactions. Mention what happens if a worker crashes mid-order.
6. Provider abstraction: the interface and how Google/Microsoft mocks plug in.
7. Error handling: the AppError type and the single consistent JSON error shape.
8. List of routes / server actions and pages, with which role can use each.
9. Test plan: unit tests for the state machine, one integration test for idempotent

   order creation against the real docker Postgres.
10. Phases in this priority order, each with the commit(s) it ends with:

    db + seed → state machine → order creation → providers + worker → auth →
    ```
    admin screens → customer screens → docs.
    ```
11. Open questions or risks you see.

Keep it concise and concrete. After writing it, stop and wait for my review.