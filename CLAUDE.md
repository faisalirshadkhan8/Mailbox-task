# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Stack

Next.js App Router, strict TypeScript, PostgreSQL via docker-compose, Prisma, zod, Vitest, and Tailwind CSS 4.

jose is pinned to 6.3.1 (HS256 session JWT). tldts is pinned to 7.6.9 (top-level domain check for order domains). zod is pinned to 4.6.7 (use `z.flattenError` and `{ error: "..." }` params; zod 3 APIs differ). Build progress by phase is tracked in the README and `docs/PLAN.md`.

## Architecture

All code lives under `src/` (import alias `@/*` → `./src/*`). Dependencies flow one way:

`app/` → `services/` → `repositories/` → `domain/`

- `app/`: UI and route handlers. A route handler only parses input (zod), calls a service and maps errors to responses.
- `services/`: business logic.
- `repositories/`: data access, and nothing but Prisma.
- `domain/`: pure logic with no I/O, such as the order state machine.
- `providers/`: the `MailboxProvider` strategy, the Google/Microsoft mocks and the registry. Only services use them.
- `lib/`: cross-cutting helpers with no business rules (HTTP error mapping, env parsing, timeout).
- `worker/`: the worker process entrypoint. It calls `provisioningService` only, never repositories.
- `components/`: React components. They get data through props and never call services. Client components (`"use client"`) call the JSON API with `fetch` and then `router.refresh()`.
- Access rules live in `domain/policies.ts` and are enforced in services. A customer asking for someone else's order gets `NOT_FOUND`, not `FORBIDDEN`.
- `app/_lib/auth.ts`: the only code that reads or writes the session cookie (`next/headers`). Pages call `requirePageUser(role?)`, route handlers call `requireApiUser()`; both look the user up in the database, so the role always comes from the DB, not the token.
- `proxy.ts`: an optimistic redirect to `/login` when the session cookie is missing or invalid. It never touches the database and is never the only check.

## Rules

- No business logic in route handlers or components.
- No Prisma outside `repositories/`.
- Never edit a test just to make it pass without asking me.
- Run `npm run typecheck` and `npm test` before saying a task is done.
- Small commits, one concern each. **Claude never runs git commands**, not even read-only ones like `git status`. The user makes every commit. At the end of each step, list the changed files and suggest a commit message.
- Document every decision agreed in conversation in the repo: `docs/PLAN.md` for design and scope changes, this file for working rules, and later `docs/ARCHITECTURE.md` and the README. Don't edit `docs/AI_WORKLOG.md`; it is the user's own.
- When something is unclear, ask open questions instead of assuming.
- No docstrings and no explanatory comments. Names and docs/PLAN.md carry the "why". The only exception is a one-line comment that stops someone from "fixing" something non-obvious back (e.g. the TCP health check, `process.env` in `prisma.config.ts`).

## Commands

Fill these in as they're created.

- `npm run dev`: start the dev server (Turbopack) on http://localhost:3000
- `npm run build`: production build, which also type-checks
- `npm run start`: serve the production build
- `npm run lint`: ESLint over the whole project (flat config); pass a path to lint one file, e.g. `npm run lint -- src/app/page.tsx`
- `npm run worker`: the provisioning worker (`tsx src/worker/index.ts`), a separate long-running process. Settings come from `.env` (`PROVIDER_DELAY_MS`, `PROVIDER_FAILURE_RATE`, `WORKER_LEASE_SECONDS`).
- `npm run typecheck`: `next typegen && tsc --noEmit`. Typegen comes first because route types such as `PageProps` and `LayoutProps` are generated into `.next/types`; without that step `tsc` fails on a fresh clone.
- `npm test`: unit + integration tests (`vitest run`). **Needs Docker Postgres running** (`npm run db:up`). `npm run test:watch` runs it in watch mode.
  - `npm run test:unit`: unit tests only, no database.
  - `npm run test:int`: integration tests only (`tests/integration/`), against `mailbox_test`. Global setup migrates it, and every test truncates it. Refuses any database whose name doesn't end in `_test`.
  - Single file: `npx vitest run src/domain/orderStateMachine.test.ts`
  - Single test by name: `npx vitest run -t "treats ACTIVE as terminal"`
  - Tests are `src/**/*.test.ts(x)`, colocated with the code they test, and run in the `node` environment. Config is in `vitest.config.mts`, which maps the `@/` alias.
  - Expected values in tests are written out by hand (e.g. the 5 valid transitions in `orderStateMachine.test.ts`), never derived from the code under test.
- Database: Postgres 16 in Docker on **host port 5433**. Databases `mailbox` (dev) and `mailbox_test` (integration tests, created by `docker/postgres-init/`). Copy `.env.example` to `.env` first.
  - `npm run db:setup`: start Postgres, apply migrations and seed. This is the clean-clone path.
  - `npm run db:up`: `docker compose up -d --wait` (the health check is over TCP, so `--wait` really waits for first-run init).
  - `npm run db:migrate`: `prisma migrate deploy`. `npm run db:migrate:dev` creates new migrations.
  - `npm run db:seed`: re-runnable. Logins: `admin@example.com` / `admin123`, `alice@example.com` and `bob@example.com` / `customer123`.
  - `npm run db:reset`: drop everything, re-migrate, re-seed.

## Prisma 7 specifics

- Pinned to **7.10.1** (`--save-exact`). npm's `latest` tag is an 8.0 release candidate, so never run an unpinned install.
- `prisma.config.ts` holds the schema path, migrations path, seed command and datasource URL. Prisma 7 doesn't read `.env` by itself; the config imports `dotenv/config`.
- The client is generated into `src/generated/prisma/` (gitignored, created on `npm install` via `postinstall`). Import from `@/generated/prisma/client` and `@/generated/prisma/enums`.
- Prisma 7 needs a driver adapter: `new PrismaClient({ adapter: new PrismaPg({ connectionString }) })`.
- Prisma has no CHECK syntax. The `mailboxCount BETWEEN 1 AND 50` CHECK is hand-written in the init migration. For any future constraint like it, use `migrate dev --create-only`, edit the SQL, then apply.
- `prisma/seed.ts` uses Prisma directly. That's allowed because it's tooling. The "no Prisma outside `repositories/`" rule covers app code under `src/`.

## Next.js version caveats

Next.js 16 differs from older versions you may know (see the AGENTS.md rules above). Before using a Next.js API, check the bundled docs in `node_modules/next/dist/docs/` (`index.md`, `llms.txt`, and the `app/` and `architecture/` folders). Settings in this project that change behaviour:

- `cacheComponents` and `partialPrefetching` are **off** (decided in the plan review), so pages render dynamically per request the classic way. Don't turn them on without asking.
- Tailwind runs through a Turbopack loader rule for `*.css` (`@tailwindcss/turbopack`). There is no PostCSS config. Theme tokens are declared with `@theme inline` in `src/app/globals.css`.
- Route props use the global generated types, e.g. `LayoutProps<"/">` in `layout.tsx`. Use `PageProps<"/route">` and `LayoutProps<"/route">` instead of hand-written prop types.
- ESLint 10 runs with `eslint-config-next` (core-web-vitals and typescript). npm prints `ERESOLVE` peer warnings for its ESLint plugins, which only declare support up to ESLint 9. These warnings are expected.

## Conventions

- Fonts come from `next/font/google` (Geist and Geist Mono), exposed as CSS variables `--font-geist-sans` and `--font-geist-mono`.

## Environment notes (Windows)

This machine's connection to the npm registry is unreliable. If `npm install` hangs or fails with `ECONNRESET`, set `$env:NODE_OPTIONS="--dns-result-order=ipv4first"` first. If an interrupted install leaves a truncated native binary, the dev server fails with "Failed to load SWC binary" or "not a valid Win32 application". To fix that, delete `node_modules/@next/swc-win32-x64-msvc` and run `npm install` again; the file should be about 115 MB.

- **Vitest from Git Bash:** `cd /e/mailbox/...` then `npx vitest` fails every file with "Cannot read properties of undefined (reading 'config')". Use `cd E:/mailbox/...` (or PowerShell, or `npm test`); the code is fine.
- **PowerShell 5.1 `Set-Content -Encoding utf8` writes a BOM.** Write files with the editor tools, Node or Bash instead.
- **tsx runs this package as CommonJS** (no `"type": "module"`), so scripts it runs cannot use top-level `await`; wrap them in an async function.
