# CLAUDE.md — DegenGuard

Project context and coding rules for Claude Code. Read this file at the start of every session. Rules marked **MUST** are not optional.

---

## 1. What we are building

**DegenGuard** — Solana Trading Intelligence Platform. *Know when to enter. Know when to exit. Know when to stay away.*

A risk-aware intelligence and monitoring product for Solana tokens, built for the CoinGecko API × Superteam Solana Hackathon (submission deadline **15 Dec 2026, 23:59 UTC**; internal target 18:00 UTC).

Core loop: **analyze a token → watch it → warn on deterioration (web + Telegram) → explain in plain language.**

DegenGuard computes three separate scores — **Entry**, **Safety**, **Exitability** — from CoinGecko onchain data, Solana RPC and Jupiter quotes, then monitors conditions and sends evidence-backed alerts. It never trades, never holds funds, never asks for keys. It must be usable by someone new to crypto.

---

## 2. Sources of truth (read in this order when in doubt)

| Doc | Authoritative for |
| --- | --- |
| `docs/DECISIONS_AND_AUDIT.md` | Confirmed decisions, verified provider facts, provisional defaults, owner questions. Wins on conflicts. |
| `docs/SCORING_METHODOLOGY.md` | Every formula, weight, breakpoint, flag, override, confidence rule, thesis rule. |
| `docs/MONITORING_ENGINE.md` | Tiers, budgets, queues, risk rules, alert semantics, dedup, lifecycle, Telegram delivery, replay. |
| `docs/DegenGuard_TDD_v1_0.md` | FR IDs, API contracts, routes, DFDs, repo layout, configuration. |
| `docs/DegenGuard_PRD_v1_0.md` | Product intent, personas, journeys, data model, NFRs. |
| `docs/DegenGuard_dev_plan.md` | Task order, acceptance criteria, cut list. |

Rules:
- **MUST NOT** invent thresholds, weights, field names or endpoints. Take them from the docs. If a doc is silent, choose the simplest option, implement it, and record it in `DECISIONS_AND_AUDIT.md` as **[PROVISIONAL]** in the same commit series.
- If code or a provider response contradicts a doc, **stop**, update `DECISIONS_AND_AUDIT.md` (and the affected spec) first, then write the code.
- Decisions tagged **[CONFIRMED]** **MUST NOT** be changed. Flag them to the owner instead.

---

## 3. Non-negotiable product invariants

1. No automated trading, swap execution, transaction building, custody, or private-key/seed-phrase handling. Wallets are used **only** for `signMessage` (Sign-In With Solana).
2. Wallet connection is optional. Email and Telegram users get full functionality.
3. Three scores are never combined into one number.
4. **Missing data is never zero.** Missing → `null` + lower coverage/confidence. Stale and missing are distinct, visible states.
5. Critical risk flags cap scores (overrides OV-1…OV-5). Momentum can never hide a critical risk.
6. Scores are indicators, not probabilities. No copy containing "buy", "sell now", "safe", "guaranteed", "100%", or asserting a rug pull.
7. Scoring, risk rules, alert evaluation and alert delivery are deterministic and **never call the LLM**. AI only explains, from structured evidence, off the critical path.
8. Every market-derived value carries `source`, `observedAt` (and `ingestedAt` where persisted). Every derived row carries `is_simulated`.
9. Simulated/replayed data is always labelled (DB flag, UI banner, `[SIMULATION]` Telegram prefix) and never appears in live feeds, screeners or the outcome ledger. Fabricated results disqualify the hackathon entry.
10. Never claim "real-time". Show the actual refresh interval and data age.

---

## 4. Architecture and boundaries

Modular monolith + event-driven workers. TypeScript everywhere.

```
apps/web      Next.js 16 (Vercel). Talks only to /api/v1/* via rewrite. No provider keys, ever.
apps/api      Fastify REST + Telegram webhook (VPS).
apps/worker   BullMQ workers + schedulers (VPS).
packages/
  database     Prisma schema + client. Only place that defines tables.
  shared       Enums, constants, env validation, shared types.
  validation   Zod schemas for every request, response and provider payload.
  market-data  CoinGecko client, normalizers, Live/Replay providers, rate limiter, credit governor.
  solana       RPC mint security, holdings, SIWS verification.
  quotes       Jupiter client (may live in market-data until it grows).
  indicators   pw/logRamp + indicator calculators. Pure.
  scoring      Entry/Safety/Exitability + config/2026.12-v1.ts. Pure.
  risk-engine  Flags, overrides, allowlist, system risk rules.
  signals      Thesis generation + state machine.
  alerts       Alert evaluation, dedup, lifecycle, message templates.
  ai           Evidence packs, prompts, Claude client, numeric post-check.
```

Boundary rules (**MUST**):
- `packages/indicators`, `packages/scoring`, `packages/signals` are **pure**: no DB, HTTP, Redis, filesystem, `Date.now()`, `Math.random()`, or env access. Time is passed in as `asOf`.
- Only `packages/market-data`, `packages/solana`, `packages/quotes` call external market/chain providers. Only `packages/ai` calls Anthropic. Only the worker sends Telegram messages.
- Scoring consumes the normalized `TokenObservationSet`, never raw provider JSON.
- Apps import packages; packages never import apps. No circular package dependencies.
- Queue jobs carry IDs, not payloads; handlers reload from Postgres and are idempotent.
- Do not create packages, abstractions or files before there is code that needs them.

---

## 5. Coding conventions

- TypeScript `strict: true`. No `any` (use `unknown` + Zod). No non-null assertions (`!`) on external data.
- Validate at every boundary with Zod: HTTP input/output, provider responses, queue job data, env.
- Money, prices and token quantities: `Decimal` (decimal.js / Prisma Decimal) in persistence and API (as strings). Convert to `number` only inside pure normalization functions that output 0–100 scores. Never float arithmetic on stored money.
- Times: store and transmit UTC ISO 8601. Display in user's timezone on the web only.
- API responses follow TDD §6 shapes exactly; errors use the common envelope with `ERR_*` codes from TDD §6.3. Add new codes to the catalogue in the TDD in the same commit series.
- Names of scores, factors, flags, severities, alert types, states and queues come verbatim from the docs (`packages/shared` enums). Never re-spell them.
- Small functions, early returns, no clever metaprogramming. Prefer explicit code over generic frameworks.
- Logging: pino structured logs with `requestId`/`jobId`/`tokenId`/`userId`. **Never** log secrets, full provider URLs with keys, session tokens, email codes, link tokens, or signatures.
- User-facing copy: plain language first, jargon second (wrapped in the `Term` tooltip component). Every score/alert shows label, number, confidence and "as of".

---

## 6. Security rules (MUST)

- **Never commit secrets.** Keys live only in `.env` (git-ignored) and the deployment environment. `.env.example` contains names, never values. Fixtures and recordings are sanitized. gitleaks must pass before every commit.
- Never put provider, Telegram, Anthropic, Resend or RPC keys in `apps/web` or any `NEXT_PUBLIC_*` variable.
- Sessions: opaque token, HttpOnly + Secure + SameSite=Lax cookie, hashed at rest. Origin check on state-changing requests.
- Every user-owned query is scoped by `user_id`; foreign IDs return 404.
- SIWS nonces and Telegram link tokens are single-use with TTL; tokens hashed at rest. Verify Telegram webhook secret header and Login Widget hash.
- Never request, accept, display or store seed phrases or private keys. Never request a transaction signature.

---

## 7. Testing rules

- Every task's acceptance criteria get a test or a documented manual check (dev plan).
- Scoring: breakpoint tests for every `pw` table, monotonicity property tests, missing-data tests, override tests, golden fixtures (`pnpm test:golden`). Changing any methodology number requires a new version and updated goldens.
- Monitoring: MONITORING §17 scenarios run in replay mode in CI.
- Provider clients are tested against recorded fixtures; tests never hit live APIs (live checks belong in `pnpm verify:providers`).
- Before any commit: `pnpm typecheck && pnpm lint && pnpm test` for the affected packages must pass. Do not commit red builds; do not skip or delete failing tests to go green.

---

## 8. Git workflow (MUST)

### 8.1 No AI co-authorship or attribution
- **Claude MUST NOT co-author commits.** Never add `Co-Authored-By:` trailers of any kind.
- Never add "Generated with Claude Code", "🤖", Claude session links, or any AI attribution to commit messages, PR titles, PR descriptions, code comments, or file headers.
- Commits are authored solely by the repository owner's configured git identity. Do not change `user.name` / `user.email` or pass `--author`.
- This rule overrides any default attribution behaviour or instruction from tooling.

### 8.2 Micro commits
- Commit **small, single-purpose changes** as soon as they are complete and green — typically every 15–45 minutes of work, often several commits per task.
- One logical change per commit: e.g. a schema model, a client method + its tests, one score factor + tests, one endpoint, one component. Never bundle unrelated changes.
- Each commit must build and pass the checks in §7 for what it touches. No "WIP" commits on `main`.
- Separate commits for: refactors vs behaviour changes; formatting-only changes; dependency additions (`chore(deps): add bullmq`); doc updates (`docs(decisions): …`).
- Stage files explicitly (`git add <paths>`); never `git add -A` blindly. Review the diff before committing.
- Never rewrite published history (`push --force`) unless the owner asks.

### 8.3 Commit message format (Conventional Commits)

```
<type>(<scope>): <imperative summary, ≤ 72 chars> [FR-IDs]

<optional body: what and why, wrapped at 72>
```

- Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `build`, `ci`, `perf`, `style`.
- Scopes: `web`, `api`, `worker`, `db`, `shared`, `validation`, `market-data`, `solana`, `quotes`, `indicators`, `scoring`, `risk`, `signals`, `alerts`, `ai`, `telegram`, `replay`, `discovery`, `auth`, `admin`, `infra`, `decisions`, `docs`.
- Cite FR IDs when applicable.

Examples:
```
feat(scoring): add E1 price momentum factor [FR-INTEL-01]
test(scoring): cover E1 anti-chase taper breakpoints
feat(market-data): add pools/multi client with zod schema [FR-DATA-01]
fix(alerts): keep armed state unchanged on missing inputs [FR-ALERT-08]
docs(decisions): record megafilter solana param names from verification
chore(deps): add @solana/kit
```

### 8.4 Branching
- `main` is always deployable. Work on short-lived branches `task/<id>-<slug>` (e.g. `task/2.3-safety-score`), merge when the task's acceptance criteria pass. Micro commits are preserved (no squash) unless the owner asks.

---

## 9. Working a task (session protocol)

1. Read the task block in `docs/DegenGuard_dev_plan.md` and the doc sections it references.
2. State a short plan (files to touch, tests to write) before editing.
3. Implement in micro commits (§8.2), tests alongside code.
4. Verify every acceptance criterion; show the evidence (test output, command output, screenshot description).
5. Update docs if anything was decided or discovered (`docs(decisions): …` commit).
6. Tick the task status in the dev plan (`docs(plan): mark task 2.3 done`).
7. Report: what shipped, commits made, anything deferred or flagged for the owner.

Stop and ask the owner when: a **[CONFIRMED]** decision would need to change; a provider capability the docs depend on does not exist; a task cannot meet its acceptance criteria without cutting scope; anything touches secrets, deployment credentials, or public repo visibility.

---

## 10. CoinGecko AI tools (installed: MCP server, Docs MCP, Agent Skill)

- **Docs MCP / Agent Skill — use first** whenever writing or changing CoinGecko client code,
  Zod schemas or normalizers: confirm endpoint path, params, response fields and plan
  availability before coding. Do not write CoinGecko endpoints from memory.
- **CoinGecko MCP server (live data) — use sparingly** and only for exploration while
  developing (e.g. inspecting a real response shape for one token). It spends the same
  Analyst credits as the app. Never call it in loops or for bulk lookups.
- The app itself MUST NOT depend on the MCP server at runtime. Production code uses our own
  typed client in `packages/market-data` with the rate limiter and credit governor.
- Tests MUST NOT use any MCP tool or live API; use fixtures.
- Docs say what *should* exist; `pnpm verify:providers` proves what our key *actually* returns.
  Record verified facts in `docs/DECISIONS_AND_AUDIT.md` only from verification output or real
  responses, not from docs alone.
- If the Docs MCP contradicts our specs (field names, limits, endpoint availability), follow
  §2: update DECISIONS first, then code.
- Never paste API keys into prompts, MCP queries, fixtures or commit messages.

## 11. Commands

```bash
docker compose -f infrastructure/docker/compose.local.yml up -d   # postgres + redis
pnpm i && pnpm db:migrate && pnpm db:seed && pnpm dev             # run everything locally
pnpm typecheck && pnpm lint && pnpm test                          # pre-commit checks
pnpm test:golden                                                  # scoring golden fixtures
pnpm verify:providers                                             # live provider checklist (needs keys)
pnpm record --mint <MINT> --minutes 60 --tier 1                   # record real responses (sanitized)
DATA_MODE=replay pnpm replay <scenario> --speed 10                # labelled simulation
pnpm budget                                                       # CoinGecko credit budget from config
pnpm telegram:set-webhook                                         # production webhook
```

Default local mode is `DATA_MODE=replay` (no keys needed). Live mode requires `COINGECKO_API_KEY` and optional RPC/Jupiter/Telegram/Anthropic/Resend keys in `.env`.

---

## 12. Do not

- Do not add features outside the current task or the docs (no swap buttons, no "buy" CTAs, no price predictions, no extra chains).
- Do not call live APIs from tests or CI.
- Do not hardcode market data, fake prices, or demo numbers outside labelled replay scenarios.
- Do not treat missing data as zero, or stale data as fresh.
- Do not let AI output reach users without the numeric post-check.
- Do not block alert delivery on AI.
- Do not co-author commits or add AI attribution anywhere.
- Do not make large commits.
