# AI Worklog

## Planning approach
I gave Claude Code the brief and my fixed stack decisions, and asked for a plan with no code. I approved `docs/PLAN.md` only after seven changes, mostly cuts to fit 4 hours. I set rules in `CLAUDE.md`: Claude runs no git, every decision is documented, and it asks when unsure. I built phase by phase, then tested and committed each phase myself before the next.

## Time log
Local time (UTC+5), from session timestamps.

| Phase | Start | End | Duration |
|---|---|---|---|
| 0a Scaffold, npm/SWC fixes | 22:54 | 23:17 | 23m |
| 0b Plan, review, rules, hook | 23:17 | 23:53 | 36m |
| 1 Database and seed | 23:53 | 00:17 | 24m |
| 2 State machine | 00:17 | 00:52 | 35m |
| 3 Idempotent order creation | 00:52 | 01:02 | 10m |
| 4 Providers and worker | 01:02 | 01:16 | 14m |
| 5 Auth | 01:16 | 01:24 | 8m |
| 6 Admin screens | 01:24 | 01:31 | 7m |
| 7 Customer screens | 01:31 | 01:38 | 7m |
| Manual testing (B1–B10), domain fix | 01:38 | 02:11 | 33m |
| 8 Docs | 02:11 | 02:30 | 19m |
| **Total** | **22:54** | **02:30** | **3h 36m** |

## Key prompts
### 1. Planning prompt (plan mode)
**Prompt:**
> I'm building a take-home project with you. The full brief is below. Read it carefully. Do NOT write any code yet. Your job in this step is to produce a plan I will review. …

Full text: [docs/BRIEF.md](BRIEF.md).

**What came back:** an 11-section plan (schema, state machine, idempotency, SKIP LOCKED worker with heartbeat, routes, tests, phases), estimated at 4h 30m.
**What I changed / why:** over budget, so I approved it only with the changes in prompt 2.

### 2. Plan review
**Prompt:**
> No there are some changes we need to do in the Plan. Approve with these changes:
> 1. Budget: apply the cuts now. No optional GET APIs, sequential mailbox processing, manual Refresh button instead of polling (polling only if time remains).
> 2. Worker: keep claim + lease + fencing token + reaper, but drop the heartbeat. Use a 5-minute lease (50 mailboxes × ~4s worst case) and note the trade-off.
> 3. Failure model: keep per-mailbox provider calls. Demo determinism via PROVIDER_FAILURE_RATE only, no special domain rules in the mocks.
> 4. Open questions: lease expiry → FAILED is correct; keys never expire (known limitation); 409 for key reuse; admins don't create orders; turn cacheComponents off in phase 1.
> 5. Git is already initialised and the scaffold + CLAUDE.md are committed. Update Phase 0.
> 6. Regenerate the idempotency key after a successful submit, so going back and submitting a changed form doesn't hit IDEMPOTENCY_KEY_REUSED.
> 7. Check the installed Prisma version first. If Prisma 7 setup costs too much time, pin Prisma 6 and record why.
> Update the plan with these changes, recompute the time estimate, write it to docs/PLAN.md, then stop.

**What came back:** the revised plan at 4h 10m. Prisma 7.10.1 was pinned because npm's `latest` was an 8.0 release candidate.
**What I changed / why:** nothing; this became the build plan.

### 3. Working rules
**Prompt:**
> Please there are some rules you have to follow
> no git command you will run
> everything should be documented as discussed if you are having confusion ask me by asking open questions

**What came back:** the rules in `CLAUDE.md` and a dated decisions log in `PLAN.md`. Each phase then ended with changed files and suggested commits.
**What I changed / why:** nothing; I wanted to own every commit and trace every decision.

### 4. Code-quality steering
**Prompt:**
> i have tested all of them and it fulfills are requirement one more rull please dont add lengthy docstring and useless un neccesary comments scan and remove them

**What came back:** explanatory comments removed, except one-liners guarding non-obvious choices. The rule was added to `CLAUDE.md`.
**What I changed / why:** the code was too chatty; names and `PLAN.md` now carry the "why".

### 5. Bug found in manual testing
**Prompt:**
> i think B7 fails i added this and it created an order

**What came back:** `xyz.urjrj` passed because only the format was checked. Three options: keep it, check the TLD against the Public Suffix List, or a DNS lookup.
**What I changed / why:** I chose the TLD check (`tldts`). A DNS lookup would make requests and tests slow and network-dependent.

## Where Claude Code was wrong
### 1. Docker health check passed too early
- What it did: used a socket `pg_isready`, which passes during Postgres's first-run init.
- How I noticed: migrations after `docker compose up --wait` failed with "the database system is starting up".
- How I fixed it: health check over TCP (`pg_isready -h 127.0.0.1`), verified on a fresh volume.

### 2. The plan contradicted itself
- What it did: section 3 gave `AppError` an HTTP status; section 7 said statuses come only from `src/lib/http.ts`.
- How I noticed: the conflict surfaced while building Phase 2.
- How I fixed it: section 3 now matches section 7; logged in the decisions log.

### 3. `.gitignore` hid `.env.example`
- What it did: the `.env*` rule also ignored `.env.example`.
- How I noticed: setting up env files in Phase 1.
- How I fixed it: added `!.env.example`; the clean-clone test confirmed setup works.

### 4. Validation accepted a fake domain
- What it did: accepted and provisioned `xyz.urjrj`.
- How I noticed: my manual test B7.
- How I fixed it: TLD check with `tldts`, plus tests for `xyz.urjrj`, `.local` and bare `co.uk`.

### 5. BOMs and stale docs
- What it did: PowerShell restores added BOMs to four files; `CLAUDE.md` had outdated lines; the README claimed the prompt hook logged every prompt, but it never fired.
- How I noticed: Claude's checks in Phases 4 and 8, prompted by my documentation rule.
- How I fixed it: stripped the BOMs, corrected `CLAUDE.md`, and made the README accurate about the hook.

## What I changed by hand
- Ran `create-next-app` and the SWC reinstall myself during npm network failures; freed memory when tools crashed.
- Deleted a stray empty git repo in my home folder (`C:\Users\Faisa\.git`), not created by Claude.
- Made every commit.
- Rescoped the plan (prompt 2) and chose the domain fix (prompt 5).
- Tested each phase, then ran B1–B10 by hand: two workers, customer isolation, error shapes, and a real customer account.
