# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Stack

Next.js App Router, strict TypeScript, PostgreSQL via docker-compose, Prisma, zod, Vitest, and Tailwind CSS 4.

The project was just scaffolded with `create-next-app`. Next.js, React, TypeScript, Tailwind, ESLint and Vitest are installed. Postgres, Prisma and zod are the intended stack but have not been added yet.

## Architecture

All code lives under `src/` (import alias `@/*` → `./src/*`). Dependencies flow one way:

`app/` → `services/` → `repositories/` → `domain/`

- `app/`: UI and route handlers. A route handler only parses input (zod), calls a service and maps errors to responses.
- `services/`: business logic.
- `repositories/`: data access, and nothing but Prisma.
- `domain/`: pure logic with no I/O, such as the order state machine.

## Rules

- No business logic in route handlers or components.
- No Prisma outside `repositories/`.
- Never edit a test just to make it pass without asking me.
- Run `npm run typecheck` and `npm test` before saying a task is done.
- Small commits, one concern each.

## Commands

Fill these in as they're created.

- `npm run dev`: start the dev server (Turbopack) on http://localhost:3000
- `npm run build`: production build, which also type-checks
- `npm run start`: serve the production build
- `npm run lint`: ESLint over the whole project (flat config); pass a path to lint one file, e.g. `npm run lint -- src/app/page.tsx`
- `npm run typecheck`: `next typegen && tsc --noEmit`. Typegen comes first because route types such as `PageProps` and `LayoutProps` are generated into `.next/types`; without that step `tsc` fails on a fresh clone.
- `npm test`: Vitest, a single run (`vitest run`). `npm run test:watch` runs it in watch mode.
  - Single file: `npx vitest run src/domain/order.test.ts`
  - Single test by name: `npx vitest run -t "rejects shipping a cancelled order"`
  - Tests are `src/**/*.test.ts(x)`, colocated with the code they test, and run in the `node` environment. Config is in `vitest.config.mts`, which maps the `@/` alias. `passWithNoTests` is on only until the first real test exists.
- Database (docker-compose, Prisma migrate and generate): _not yet defined_

## Next.js version caveats

Next.js 16 differs from older versions you may know (see the AGENTS.md rules above). Before using a Next.js API, check the bundled docs in `node_modules/next/dist/docs/` (`index.md`, `llms.txt`, and the `app/` and `architecture/` folders). Settings in this project that change behaviour:

- `next.config.ts` enables `cacheComponents` and `partialPrefetching`. With Cache Components, components that read dynamic data must be wrapped in `<Suspense>` or opt into caching with `"use cache"`. Read the docs before fetching data in a page.
- Tailwind runs through a Turbopack loader rule for `*.css` (`@tailwindcss/turbopack`). There is no PostCSS config. Theme tokens are declared with `@theme inline` in `src/app/globals.css`.
- Route props use the global generated types, e.g. `LayoutProps<"/">` in `layout.tsx`. Use `PageProps<"/route">` and `LayoutProps<"/route">` instead of hand-written prop types.
- ESLint 10 runs with `eslint-config-next` (core-web-vitals and typescript). npm prints `ERESOLVE` peer warnings for its ESLint plugins, which only declare support up to ESLint 9. These warnings are expected.

## Conventions

- Fonts come from `next/font/google` (Geist and Geist Mono), exposed as CSS variables `--font-geist-sans` and `--font-geist-mono`.

## Environment notes (Windows)

This machine's connection to the npm registry is unreliable. If `npm install` hangs or fails with `ECONNRESET`, set `$env:NODE_OPTIONS="--dns-result-order=ipv4first"` first. If an interrupted install leaves a truncated native binary, the dev server fails with "Failed to load SWC binary" or "not a valid Win32 application". To fix that, delete `node_modules/@next/swc-win32-x64-msvc` and run `npm install` again; the file should be about 115 MB.
