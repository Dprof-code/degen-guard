<!--
DegenGuard — Technical Design Document v1.0
Companion to DegenGuard PRD v1.0
Binding companions: SCORING_METHODOLOGY.md, MONITORING_ENGINE.md, DECISIONS_AND_AUDIT.md
-->

# DegenGuard — Technical Design Document v1.0

*Solana Trading Intelligence Platform*

*FRS · API Spec · Frontend Inventory · Data Flows*

| **Field** | **Value** |
| --- | --- |
| Document | Technical Design Document (TDD) v1.0 |
| Product | DegenGuard — Web Platform + Telegram Bot |
| Backend Stack | Node.js 22 LTS+ · TypeScript 5.x · Fastify · BullMQ · Prisma · PostgreSQL 17 · Redis 7 |
| Frontend Stack | Next.js 16 (App Router) · React 19 · Tailwind CSS · shadcn/ui · TanStack Query · Solana Wallet Adapter |
| External Services | CoinGecko Pro API (Analyst) · Solana RPC (Helius) · Jupiter API · Telegram Bot API · Anthropic API (Claude) · Resend |
| Deployment | Frontend: Vercel · Backend: VPS (Docker Compose: api, worker, postgres, redis, caddy) |
| Companion to | DegenGuard PRD v1.0 |
| Author | Engineering |
| Status | Draft — Ready for Implementation (Claude Code) |

**Table of Contents**

1. Introduction · 2. Amendments to the Handoff · 3. Stack & Deployment Architecture · 4. Configuration System · 5. Functional Requirements Specification · 6. API Specification · 7. Next.js Route Inventory · 8. Data Model & Persistence Notes · 9. Data Flow Diagrams · 10. Traceability Matrix · Appendix A Module Code Map · Appendix B Open Questions · Appendix C Implementation Priority Ordering

---

# 1. Introduction

## 1.1 Purpose of This Document

This TDD is the engineering contract for DegenGuard v1.0. It translates the PRD into (a) numbered, testable functional requirements, (b) explicit API contracts, (c) a Next.js route inventory, (d) persistence notes, and (e) data flow diagrams for critical workflows. Claude Code implements against this document; QA tests are written one per FR identifier.

## 1.2 Document Conventions

- **FR-XXX-NN** — Functional Requirement. Module codes: AUTH, DATA, INTEL, DISC, WATCH, ALERT, COMM, AI, ADMIN, CFG.
- **[P0] / [P1] / [P2]** — must ship for the hackathon / should ship / stretch or post-hackathon.
- **Roles** — GUEST (no session), USER (signed in), ADMIN (operator).
- **Business error codes** — `ERR_*`, listed per endpoint and in §6.3.
- **Binding companions** — where this TDD says "per SCORING §x" or "per MONITORING §x", the companion document is authoritative for formulas, thresholds, rules and semantics. This TDD never restates thresholds that live there.

## 1.3 Relationship to PRD and Companions

The PRD defines what and why. This TDD defines how. `DECISIONS_AND_AUDIT.md` holds confirmed decisions, verified provider facts, provisional defaults and owner questions; any conflict is resolved in that file first.

---

# 2. Amendments to the Handoff

The following resolutions supersede the corresponding statements in `DEGENGUARD_HANDOFF.md`. Rationale lives in DECISIONS_AND_AUDIT §4.

| **#** | **Area** | **Handoff Stated** | **Corrected To** |
| --- | --- | --- | --- |
| C1 | Sign-in | Not specified | Email (code), Solana wallet (SIWS), Telegram Login — one account, many identities. **[CONFIRMED]** |
| C2 | LLM | "LLM with structured inputs" | Claude via Anthropic API; Haiku 5.5 for explanations, Sonnet 5.5 for Q&A. **[CONFIRMED provider / PROVISIONAL models]** |
| C3 | Hosting | Not specified | Vercel (web) + VPS Docker Compose (api, worker, postgres, redis, caddy). **[CONFIRMED]** |
| C4 | Telegram app | Separate `apps/telegram-bot` | Webhook handled in `apps/api`; sending in `apps/worker`. No separate process. |
| C5 | Streaming | "Use streaming where supported" | Polling is primary; CoinGecko WebSocket optional for T1 price behind a flag. |
| C6 | Exitability depth | "Use pool depth" | Jupiter sell quote primary; constant-product estimate fallback, labelled. |
| C7 | Exitability input | Depends on positions | Hypothetical USD size (presets $100/$500/$2,000; default $500); position size when present. |
| C8 | Discovery MVP | One experience | Feed + screener share one Megafilter-backed query; token AI insights P0; market summary P2. |
| C9 | Demo data | "Replay a controlled scenario" | Recorded real responses + labelled simulation steps; `is_simulated` everywhere. |
| C10 | Guest access | Not specified | Guests may analyze and browse; watching/alerts/positions/AI Q&A need sign-in. |
| C11 | Cross-origin | Not specified | Next.js rewrites `/api/*` to the VPS; first-party session cookie; no CORS. |
| C12 | Methodology config | "Configurable" | Scoring parameters are versioned code (`2026.12-v1`), not runtime-editable; operational settings are runtime-editable (§4). |
| C13 | Timeline | 5-day plan | 7-day plan, 9–15 Dec 2026 (PRD §17). |

---

# 3. Stack & Deployment Architecture

## 3.1 Full Stack Summary

| **Layer** | **Technology** | **Version** | **Role** |
| --- | --- | --- | --- |
| Runtime | Node.js | 22 LTS or newer [VERIFY-D1] | API + worker |
| Language | TypeScript | 5.x, `strict: true` | All packages |
| HTTP framework | Fastify + fastify-type-provider-zod | 5.x | REST API, webhook |
| Queue | BullMQ | latest | Jobs, repeatable schedules, priorities |
| ORM | Prisma | latest | Schema, migrations, typed queries |
| Database | PostgreSQL | 17 (18 acceptable) | Primary datastore |
| Cache/queue store | Redis | 7.x | Queues, rate buckets, credit counters, nonces, caches |
| Validation | Zod | latest | Shared request/response/provider schemas |
| Decimal math | decimal.js / Prisma Decimal | — | Prices, quantities, USD |
| Logging | pino | — | Structured JSON logs |
| Frontend | Next.js | 16.x | App Router, RSC |
| UI | Tailwind CSS + shadcn/ui | latest | Design system |
| Client data | TanStack Query | latest | Polling, mutations |
| Charts | lightweight-charts or Recharts | latest | Price/liquidity/score history |
| Wallet | @solana/wallet-adapter (Wallet Standard) | latest | Message signing for SIWS |
| Solana SDK | @solana/kit (or @solana/web3.js) + @solana/spl-token | latest | RPC parsing, signature verification helpers |
| Signature verify | tweetnacl / @noble/ed25519 | latest | SIWS ed25519 |
| Email | Resend | — | Sign-in codes |
| AI | @anthropic-ai/sdk | latest | Claude calls |
| Monorepo | pnpm workspaces + Turborepo | latest | Build orchestration |
| Testing | Vitest + Playwright (smoke) | latest | Unit, integration, E2E smoke |
| Secrets scanning | gitleaks (pre-commit + CI) | — | Rule: never commit keys |
| TLS proxy | Caddy | 2.x | Auto-TLS on VPS |

## 3.2 Repository Layout

```
degenguard/
├── apps/
│   ├── web/            # Next.js 16 (Vercel)
│   ├── api/            # Fastify REST + Telegram webhook
│   └── worker/         # BullMQ workers + schedulers
├── packages/
│   ├── database/       # Prisma schema, client, migrations, seed
│   ├── shared/         # types, constants, enums (severities, flag codes, states)
│   ├── validation/     # Zod schemas shared by api/web/worker
│   ├── market-data/    # CoinGecko client, normalizers, Live/Replay providers, limiter, governor
│   ├── solana/         # RPC mint security, holdings, SIWS verify
│   ├── quotes/         # Jupiter client
│   ├── indicators/     # normalization helpers (pw, logRamp), indicator calculators
│   ├── scoring/        # Entry/Safety/Exitability, config/2026.12-v1.ts
│   ├── risk-engine/    # flags, overrides, allowlist, system risk rules
│   ├── signals/        # thesis generation and state machine
│   ├── alerts/         # alert evaluation, dedup, lifecycle, message templates
│   └── ai/             # prompts, evidence builder, Claude client, numeric post-check
├── fixtures/
│   ├── coingecko/      # golden fixtures
│   ├── recordings/     # recorder output
│   └── scenarios/      # replay YAML
├── infrastructure/
│   └── docker/         # Dockerfiles, compose.yml, compose.local.yml, Caddyfile
├── scripts/            # verify-providers.ts, record.ts, budget.ts, set-webhook.ts
├── docs/               # PRD, TDD, SCORING, MONITORING, DECISIONS, DATABASE_SCHEMA, CLAUDE.md
├── .env.example
├── package.json · pnpm-workspace.yaml · turbo.json
└── README.md           # live + replay + docker instructions, hackathon disclosures
```

Packages are created only when they contain code (handoff §7.4). `quotes` and `signals` may start inside `market-data` and `scoring` respectively.

## 3.3 Deployment Topology

```
                  ┌───────────────────────────┐
 Browser ────────►│ VERCEL — Next.js 16       │
                  │  pages, RSC, static       │
                  │  rewrite /api/* ──────────┼──────┐
                  └───────────────────────────┘      │ HTTPS
                                                     ▼
 Telegram ──── webhook HTTPS ───────────►┌──────────────────────────────┐
                                         │ VPS — Docker Compose         │
                                         │  caddy :443 (auto-TLS)       │
                                         │   ├─► api  (Fastify :4000)   │
                                         │   │                          │
                                         │  worker (BullMQ, schedulers) │
                                         │  postgres :5432 (internal)   │
                                         │  redis    :6379 (internal)   │
                                         └───────┬──────────────────────┘
                                                 │ outbound HTTPS
        ┌──────────────┬──────────────┬──────────┼────────────┬─────────────┐
        ▼              ▼              ▼          ▼            ▼             ▼
   CoinGecko Pro   Helius RPC     Jupiter    Telegram     Anthropic      Resend
   REST (+WS)                     quote      Bot API      (Claude)       (email)
```

## 3.4 Backend on the VPS — Operational Notes

- Minimum VPS: 2 vCPU, 4 GB RAM, 40 GB SSD, Ubuntu LTS, Docker Engine + Compose plugin.
- Only ports 80/443 exposed (Caddy). Postgres/Redis bound to the internal Docker network.
- Caddy routes `https://{API_HOST}/api/*` and `/api/v1/telegram/webhook/*` to `api:4000`.
- Containers restart `unless-stopped`; health checks: api `/api/v1/health`, worker heartbeat key in Redis (stale > 60 s = unhealthy).
- Deploy: GitHub Actions builds images → pushes to GHCR → SSH `docker compose pull && docker compose up -d` → `prisma migrate deploy` in a one-off container. Rollback = previous image tag.
- Backups: nightly `pg_dump` to off-box storage (provisional: any S3-compatible bucket).
- Time: all containers UTC.

## 3.5 Frontend on Vercel

- `next.config` rewrite: `/api/:path*` → `https://{API_HOST}/api/:path*`.
- Env: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME`, `NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta`, `API_HOST` (server-only). **No provider keys in the web app.**
- Token pages are dynamic (no ISR); marketing/methodology/glossary pages static.

## 3.6 Environment Matrix

| **Environment** | **Web** | **API** | **Data** |
| --- | --- | --- | --- |
| Local | http://localhost:3000 | http://localhost:4000 | `compose.local.yml` (postgres, redis); `DATA_MODE=replay` default; Telegram long-polling |
| Production (demo) | https://{app}.vercel.app (or owner domain) | https://{API_HOST} | VPS; `DATA_MODE=live`; a labelled simulation needs `DATA_MODE=replay` for the stack, switched temporarily (D-234) |

## 3.7 Judge-runnable setup (README requirements)

1. `cp .env.example .env` — replay mode needs **no keys**.
2. `docker compose -f infrastructure/docker/compose.local.yml up -d` then `pnpm i && pnpm db:migrate && pnpm db:seed && pnpm dev`.
3. Open `http://localhost:3000`, analyze a recorded token, run `pnpm replay liquidity-drain-demo`.
4. Live mode: add `COINGECKO_API_KEY` (+ optional RPC/Jupiter/Telegram/Anthropic keys) and set `DATA_MODE=live`.
5. README sections: what DegenGuard does, CoinGecko endpoints used, Solana integration, hackathon build dates and eligibility statement, simulation disclosure, architecture diagram, limitations.

---

# 4. Configuration System

## 4.1 Two classes of configuration

| **Class** | **Examples** | **Where** | **Editable at runtime?** |
| --- | --- | --- | --- |
| Methodology parameters | Factor weights, breakpoints, flag thresholds, overrides, thesis rules, risk-rule thresholds | `packages/scoring/config/2026.12-v1.ts`, `packages/risk-engine/config/…` | **No.** Change = new version + tests (SCORING §9). |
| Operational settings | Credit budget, tier caps, refresh intervals, WS flag, AI flag, AI budgets, Telegram default severity | `system_settings` table, cached in Redis 60 s | **Yes**, ADMIN only, audited. |
| Secrets & infra | API keys, DB URL, webhook secrets | Environment variables | No (redeploy). |

## 4.2 Operational settings keys

| **Key** | **Type** | **Default** |
| --- | --- | --- |
| `cg.daily_credit_budget` | int | 15000 |
| `cg.rate_limit_fraction` | decimal | 0.8 |
| `cg.websocket_enabled` | bool | false |
| `tiers.t1_cap` / `t2_cap` / `t3_cap` | int | 10 / 30 / 30 |
| `tiers.t1_pool_refresh_s` / `t2` / `t3` | int | 30 / 120 / 600 |
| `discovery.megafilter_interval_min` | int | 10 |
| `discovery.max_candidates_per_day` | int | 200 |
| `ai.enabled` | bool | true |
| `ai.user_requests_per_hour` | int | 10 |
| `ai.daily_token_budget` | int | 2,000,000 |
| `telegram.default_min_severity` | enum(info,warning,high,critical) | high |
| `alerts.default_cooldown_min` | int | 30 |
| `guest.analyze_per_10min_per_ip` | int | 5 |

## 4.3 Data model

```sql
CREATE TABLE system_settings (
  key         TEXT PRIMARY KEY,
  value_type  TEXT NOT NULL CHECK (value_type IN ('bool','int','decimal','string','enum','json')),
  value       TEXT NOT NULL,
  allowed_values TEXT[],
  min_value NUMERIC, max_value NUMERIC,
  description TEXT NOT NULL,
  updated_by  UUID REFERENCES users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Changes also append to audit_events(action='settings.update', payload_hash, old/new in payload).
```

## 4.4 Environment variables (`.env.example`)

`DATA_MODE` (live│replay) · `DATABASE_URL` · `REDIS_URL` · `COINGECKO_API_KEY` · `COINGECKO_BASE_URL=https://pro-api.coingecko.com/api/v3` · `SOLANA_RPC_URL` · `JUPITER_API_KEY` · `JUPITER_BASE_URL=https://api.jup.ag` · `TELEGRAM_BOT_TOKEN` · `TELEGRAM_BOT_USERNAME` · `TELEGRAM_WEBHOOK_SECRET` · `TELEGRAM_WEBHOOK_PATH_SECRET` · `TELEGRAM_MODE` (webhook│polling) · `TELEGRAM_API_BASE_URL` (optional, tests only) · `ANTHROPIC_API_KEY` · `AI_MODEL_FAST=claude-haiku-5-5` · `AI_MODEL_ANALYST=claude-sonnet-5-5` · `RESEND_API_KEY` · `EMAIL_FROM` · `SESSION_SECRET` · `APP_URL` · `API_HOST` · `ADMIN_EMAILS` (comma list; users signing in with these become ADMIN) · `LOG_LEVEL`. Web app only (§3.5): `NEXT_PUBLIC_APP_URL` · `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` · `NEXT_PUBLIC_SOLANA_CLUSTER`. Production compose only: `POSTGRES_PASSWORD`.

---

# 5. Functional Requirements Specification (FRS)

## 5.1 Authentication & Session (AUTH)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-AUTH-01 | P0 | §12.1 | Email sign-in: `POST /auth/email/start` sends a 6-digit code (10-min TTL, single use); `POST /auth/email/verify` creates or finds the user by email identity and starts a session. | Code stored hashed in Redis; 5 wrong attempts lock that code; resend allowed after 30 s; 5 starts / 15 min per email and per IP → `ERR_RATE_LIMITED`. |
| FR-AUTH-02 | P0 | §12.1 | Wallet sign-in (SIWS): `POST /auth/wallet/nonce` returns a message with domain, pubkey, nonce, issued-at, expiration (10 min); `POST /auth/wallet/verify` verifies the ed25519 signature over the exact message. | Wrong domain, expired, reused nonce or bad signature → `ERR_SIGNATURE_INVALID` / `ERR_NONCE_EXPIRED`. Nonce deleted on first use. No transaction is ever requested. |
| FR-AUTH-03 | P0 | §12.1 | Telegram sign-in: verify Login Widget payload hash (HMAC-SHA256 with SHA256(bot token)); `auth_date` ≤ 24 h. | Invalid hash → `ERR_TELEGRAM_HASH_INVALID`. On success the Telegram chat is linked for delivery once the user has started the bot. |
| FR-AUTH-04 | P0 | §12.1 | One user may hold multiple identities (email, wallet(s), telegram). Signed-in users may link additional identities via the same flows with `link=true`. | Linking an identity owned by another user → `ERR_IDENTITY_IN_USE`. Unlinking the last identity → `ERR_LAST_IDENTITY`. |
| FR-AUTH-05 | P0 | §12.1 | Sessions are opaque random tokens in cookie `dg_session` (HttpOnly, Secure, SameSite=Lax, Path=/), stored hashed in `sessions`, 30-day rolling expiry. | Logout revokes the session; revoked/expired → 401 `ERR_UNAUTHENTICATED`. |
| FR-AUTH-06 | P0 | §16.3 | State-changing requests require a matching `Origin` (APP_URL) header. | Mismatch → 403 `ERR_FORBIDDEN`. |
| FR-AUTH-07 | P0 | §12.1 | Guests may call analyze, token reads, discovery feed/screener; all user-owned resources require a session. | Guest calling watchlists → 401. |
| FR-AUTH-08 | P0 | §13 | Users whose verified email is in `ADMIN_EMAILS` receive role ADMIN; admin endpoints require ADMIN. | Non-admin → 403. |
| FR-AUTH-09 | P0 | §16.3 | Authorization: every user-owned resource query is scoped by `user_id`; foreign IDs return 404 `ERR_NOT_FOUND`. | Integration test across two users. |
| FR-AUTH-10 | P1 | §12.1 | `DELETE /me/identities/{id}` unlinks an identity. | Rules of FR-AUTH-04. |

## 5.2 DG-DATA — Market Data (DATA)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-DATA-01 | P0 | §5.3 | Typed clients for every CoinGecko endpoint in DECISIONS §3.1, Solana RPC mint security/holdings, Jupiter quote. | Each client has a Zod response schema; contract tests run against recorded fixtures. |
| FR-DATA-02 | P0 | §5.3 | Provider responses failing validation produce `missing` observations and a `provider_errors` log entry; no exception escapes the job. | Fixture with a removed field → job completes, affected inputs `missing`. |
| FR-DATA-03 | P0 | §5.3 | Per-provider Redis token-bucket rate limiter; CoinGecko capacity = `cg.rate_limit_fraction` × plan limit from `GET /key` (fallback 400/min). Every request consumes a token. | Load test: 1,000 queued calls never exceed configured rate. 429 → bucket paused (MONITORING §3.1). |
| FR-DATA-04 | P0 | §5.3 | Credit governor: daily counter (calls + 0.1 × WS messages) with degradation ladder (MONITORING §3.2). | At 90 % usage T3 jobs are skipped and logged; `/system/status` shows mode. |
| FR-DATA-05 | P0 | §5.3 | Normalizers produce `Observed<T>` values with source, observedAt, ingestedAt, status (SCORING §2.1). | Unit tests per endpoint; holder distribution bucket keys parsed dynamically. |
| FR-DATA-06 | P0 | §5.3 | Snapshots persisted per refresh into `pool_snapshots`, `token_snapshots`, `token_security_snapshots`, `ohlcv_candles`, `holder_snapshots`, `exit_quotes` with `is_simulated`. | Rows queryable by (entity, observed_at). |
| FR-DATA-07 | P0 | §5.3 | Mint security from RPC overrides CoinGecko; disagreement recorded and flagged `DATA_DISAGREEMENT`. | Fixture with mismatch → RPC value used, flag present. |
| FR-DATA-08 | P0 | §5.3 | Primary pool selection per SCORING §2.2. | Fixture with three pools picks highest SOL/USDC/USDT reserve. |
| FR-DATA-09 | P0 | §5.3 | `DATA_MODE=replay` uses Replay providers and ReplayClock; no outbound provider calls. | Network-blocked test passes in replay mode. |
| FR-DATA-10 | P0 | §5.3 | Recorder script writes real responses + fetch timestamps to `fixtures/recordings/…`, stripping keys and auth headers. | gitleaks passes on recordings. |
| FR-DATA-11 | P0 | §5.3 | `scripts/verify-providers.ts` runs DECISIONS §6 checklist and prints PASS/FAIL. | Run on Day 1; results committed to DECISIONS. |
| FR-DATA-12 | P1 | §5.2 | Optional CoinGecko WebSocket client for T1 token prices (`cg.websocket_enabled`), reconnect with backoff, max 100 subscriptions/channel/socket. | With flag off, no socket opened; with flag on, credits counted. |

## 5.3 DG-INTEL — Intelligence (INTEL)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-INTEL-01 | P0 | §6.2 | Compute Entry, Safety, Exitability exactly per SCORING §4 using version `2026.12-v1`. | Golden fixtures produce committed expected outputs. |
| FR-INTEL-02 | P0 | §6.3 | Missing sub-indicators are excluded; coverage and confidence per SCORING §6; coverage < 0.5 → `INSUFFICIENT_DATA`, value null. | Test: removing all E3 inputs lowers coverage by 0.20 and does not set E3 to 0. |
| FR-INTEL-03 | P0 | §6.3 | Risk flags per SCORING §5.1 and overrides OV-1…OV-5 applied in order; each override returned with from/to/reason. | Entry 95 + critical flag → Entry 44 with OV-1 listed. |
| FR-INTEL-04 | P0 | §6.3 | Issuer allowlist downgrades authority flags to `ISSUER_CONTROLS` (info). | USDC fixture: no critical flag. |
| FR-INTEL-05 | P0 | §6.3 | Exitability method hierarchy (Jupiter USDC → Jupiter via SOL → AMM estimate → bonding curve null) with method multipliers. | Jupiter mocked down → `amm_estimate`, confidence reduced. |
| FR-INTEL-06 | P0 | §6.3 | Exit quotes cached 60 s per (token, size bucket); `maxSizeForLossPct(3)` computed (≤4 quotes or closed form). | Two requests within 60 s → one Jupiter call. |
| FR-INTEL-07 | P0 | §6.4 | Thesis generation and state machine per SCORING §7; state changes emit `ThesisStateChanged`. | Invalidating condition → `INVALIDATED` once. |
| FR-INTEL-08 | P0 | §6.3 | Each score result persisted in `token_scores` + `score_components` with version, inputsHash, asOf. | Recompute with same inputs → identical hash and values. |
| FR-INTEL-09 | P0 | §6.3 | Scoring functions are pure (no I/O, time passed in). | Lint rule / test forbids imports of db, http, Date.now in `packages/scoring`. |
| FR-INTEL-10 | P0 | §6.3 | Labels and one-line summaries per SCORING §8 generated deterministically from templates. | Snapshot tests of label/summary strings. |
| FR-INTEL-11 | P1 | §6.3 | Score history endpoint returns time series for each score kind. | 24 h of T2 snapshots → ≥ 12 points. |
| FR-INTEL-12 | P1 | §19.5 | Outcome ledger job evaluates live (non-simulated) scores at +1 h/+6 h/+24 h. | Simulated scores never evaluated. |

## 5.4 DG-DISCOVER — Discovery (DISC)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-DISC-01 | P0 | §7.1 | Scheduled sweeps: Megafilter (Solana, liquidity/volume/age filters), new_pools, trending_pools at configured intervals. | Sweep results upsert `discovery_candidates` without duplicates (unique token_id). |
| FR-DISC-02 | P0 | §7.1 | Eligibility screen (liquidity ≥ $20k, volume 24 h ≥ $25k, pool age ≥ 1 h, honeypot ≠ true) → QUALIFIED or REJECTED with reasons. **[PROVISIONAL thresholds]** | Reasons stored in `reasons_json`. |
| FR-DISC-03 | P0 | §7.1 | Qualified candidates get full analysis (budget-limited, `discovery.max_candidates_per_day`); PUBLISHED when Entry/Safety non-null and confidence ≥ medium. | Daily cap enforced. |
| FR-DISC-04 | P0 | §7.1 | Expire after 6 h failing filters; may re-qualify later. Manual analysis independent of lifecycle. | Manual analyze of a REJECTED token works normally. |
| FR-DISC-05 | P0 | §7.2 | Feed endpoint with tabs, sorts, filters, default `hideCritical=true`, cursor pagination. | Critical-flag tokens absent by default; present with banner when `hideCritical=false`. |
| FR-DISC-06 | P0 | §7.3 | Screener endpoint exposes all filters (PRD §7.3) over published + analyzed candidates. | Combination filter test. |
| FR-DISC-07 | P1 | §7.3 | Saved screening presets CRUD (max 10 per user). | `ERR_LIMIT_REACHED` beyond cap. |
| FR-DISC-08 | P2 | §7.3 | Notify on new preset match (creates `warning`-level alert events). | Off by default. |

## 5.5 DG-WATCH — Watchlists, Positions, Wallets (WATCH)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-WATCH-01 | P0 | §8.1 | Default watchlist auto-created on first sign-in; up to 5 lists × 50 tokens. | Caps → `ERR_LIMIT_REACHED`. |
| FR-WATCH-02 | P0 | §8.1 | Adding a token creates a default `SAFETY_RISK` alert (min severity `high`) unless `createDefaultAlert=false`. | Alert row exists after add. |
| FR-WATCH-03 | P0 | §8.1 | Adding a token not yet analyzed triggers analysis. | Token page available after add. |
| FR-WATCH-04 | P1 | §8.2 | Manual positions CRUD: entry price (optional), quantity, opened_at, note; token moves to T1. | Tier assigner places it in T1 within 60 s. |
| FR-WATCH-05 | P1 | §8.2 | Position view shows value, PnL only when entry price present, exitability at position size. | Null entry price → "Entry price unknown". |
| FR-WATCH-06 | P1 | §8.3 | `GET /wallet/holdings` reads token accounts for the user's signature-verified wallets via RPC, priced via CoinGecko where available. | Unverified wallet addresses rejected. |
| FR-WATCH-07 | P1 | §8.3 | Import holdings → positions with `source=wallet`, `entry_price=null`. | No invented cost basis. |
| FR-WATCH-08 | P0 | §9.2 | Tier assignment inputs exposed to DG-ALERT (positions, watchers, open events). | `assign-tiers` job uses them. |

## 5.6 DG-ALERT — Monitoring & Alerts (ALERT)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-ALERT-01 | P0 | §9.2 | Tier assignment every minute with caps and overflow rules (MONITORING §4). | Overflow users see reduced-interval notice. |
| FR-ALERT-02 | P0 | §9.2 | Repeatable refresh jobs per tier and data kind, keyed to avoid duplicates. | Restart does not duplicate schedules. |
| FR-ALERT-03 | P0 | §9.3 | System risk rules R_* per MONITORING §7 with rule states `clear → candidate → active`. | Replay `liquidity-drain-demo` produces one confirmed critical event. |
| FR-ALERT-04 | P0 | §9.4 | Confirmation fetch (priority 1, 20 s delay) for rules requiring corroboration. | Single-snapshot blip that recovers → no event. |
| FR-ALERT-05 | P0 | §9.3 | Risk events fan out to watchers, position holders and `SAFETY_RISK` subscribers as alert events. | Two watchers → two alert events, one risk event. |
| FR-ALERT-06 | P0 | §9.3 | User alert types and params per MONITORING §8, validated with Zod per type. | Invalid params → 422. |
| FR-ALERT-07 | P0 | §9.4 | Edge-triggered evaluation, re-arm hysteresis, `once`/`repeat` modes (MONITORING §8.1). | Test 3 of MONITORING §17. |
| FR-ALERT-08 | P0 | §9.4 | Missing/expired inputs → evaluation `unknown`, no state change. | Test 4 of MONITORING §17. |
| FR-ALERT-09 | P0 | §9.4 | Dedup key unique constraint; cooldown; escalation supersedes (MONITORING §9). | Duplicate job → one event. |
| FR-ALERT-10 | P0 | §9.4 | Lifecycle OPEN/ACKNOWLEDGED/RESOLVED/SUPERSEDED/EXPIRED with timestamps. | Clear ×2 → RESOLVED. |
| FR-ALERT-11 | P0 | §9.4 | Event payload: severity, title, plainSummary, evidence (metrics, before/after, window, threshold, snapshot IDs, observedAt), suggestedAction template, sourceObservedAt, detectedAt, isSimulated. | Schema-validated before insert. |
| FR-ALERT-12 | P0 | §9.4 | Message templates never assert a rug pull or instruct trades. | Copy lint test on templates (banned words list). |
| FR-ALERT-13 | P0 | §16.6 | Latency fields recorded and aggregated (MONITORING §15). | Admin latency panel shows p50/p95. |
| FR-ALERT-14 | P1 | §9.2 | Optional CoinGecko WS price feed for T1 price alerts. | Works with flag off (polling). |

## 5.7 Communication (COMM)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-COMM-01 | P0 | §10.1 | In-app notification row per delivered alert event; `GET /notifications?since=` for 15 s polling; unread count. | New event visible ≤ 15 s. |
| FR-COMM-02 | P0 | §10.2 | Telegram linking via single-use deep-link token (32 bytes, hashed, 10-min TTL). | Reused/expired token → bot replies "Link expired"; no link created. |
| FR-COMM-03 | P0 | §10.2 | Webhook verifies `X-Telegram-Bot-Api-Secret-Token` and path secret; responds 200 within 1 s (processing async). | Wrong secret → 401, no processing. |
| FR-COMM-04 | P0 | §10.2 | Delivery via worker with retries 5 s/30 s/2 min/10 min; 429 honours retry_after; 403 marks connection BLOCKED; 400 no retry. | Test 7 of MONITORING §17. |
| FR-COMM-05 | P0 | §10.2 | Per-user throttle 10 messages / 10 min with digest for non-critical overflow; critical never digested. | Burst test. |
| FR-COMM-06 | P0 | §10.2 | Bot commands `/start`, `/watch`, `/analyze`, `/alerts`, `/settings`, `/stop`, `/help`; unlinked users only get `/start`, `/help`. | Command tests with mocked updates. |
| FR-COMM-07 | P0 | §10.2 | Message format per MONITORING §11.3; `[SIMULATION]` prefix when `isSimulated`. | Snapshot test. |
| FR-COMM-08 | P0 | §10.2 | `TELEGRAM_MODE=polling` for local development. | Local bot works without public URL. |

## 5.8 DG-AI — Explanation Layer (AI)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-AI-01 | P0 | §11.2 | `explain-alert` job builds an evidence pack (event evidence, current scores, flags, timestamps) and calls Claude with a structured-output schema `{ summary, whatChanged[], whyItMatters, whatToCheck[], uncertainty, evidenceRefs[] }`. | Output stored in `market_insights` with model, prompt version, evidence hash. |
| FR-AI-02 | P0 | §11.2 | Token insight ("What should I know?") from the latest analysis evidence; cached until scores change. | Second view with unchanged inputsHash → no new call. |
| FR-AI-03 | P0 | §11.3 | Numeric post-check: every number in the output must match (± rounding) a number in the evidence pack; otherwise retry once with a correction note, then fall back to a deterministic template. | Injected hallucinated number is rejected. |
| FR-AI-04 | P0 | §11.3 | System prompt forbids buy/sell recommendations, certainty language and unsupported causes; requires stating missing/stale data. | Red-team prompt tests on fixtures. |
| FR-AI-05 | P0 | §11.3 | AI never on the critical path: alert delivery does not await AI; failures show "Explanation unavailable". | Test 6 of MONITORING §17. |
| FR-AI-06 | P0 | §11.3 | Per-user (`ai.user_requests_per_hour`) and global daily token budgets; `ai.enabled` kill switch. | Over budget → `ERR_AI_QUOTA`. |
| FR-AI-07 | P1 | §11.2 | `POST /ai/ask` bounded Q&A about one token with the same evidence pack; question max 300 chars; answer must cite evidence keys. | Off-topic questions answered with a refusal template. |
| FR-AI-08 | P2 | §11.2 | Market summary over published candidates, at most hourly. | Off by default. |

## 5.9 Admin (ADMIN)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-ADMIN-01 | P0 | §13.2 | Status page: provider health, credits today vs budget, governor mode, queue depths, dead letters, last refresh per tier. | Data ≤ 30 s old. |
| FR-ADMIN-02 | P0 | §13.2 | Latency panel: source/processing/delivery p50/p95 over 1 h and 24 h. | Computed from alert_events + notification_logs. |
| FR-ADMIN-03 | P0 | §13.2 | Replay console: list scenarios, start with speed and target user, stop; runs recorded in `replay_runs`. | Simulation banner visible on affected token pages. |
| FR-ADMIN-04 | P0 | §16.7 | Simulated data excluded from feed, screener, outcome ledger and public counts. | Query tests. |
| FR-ADMIN-05 | P1 | §13.2 | Dead-letter list with retry and discard actions. | Actions audited. |
| FR-ADMIN-06 | P1 | §13.2 | Purge simulated data for a replay run. | Only `is_simulated=true` rows deleted. |

## 5.10 Configuration (CFG)

| **ID** | **P** | **PRD** | **Requirement** | **Acceptance Criteria** |
| --- | --- | --- | --- | --- |
| FR-CFG-01 | P0 | §13.2 | Typed operational settings (§4.2) with type/range validation. | Invalid → 422 per field. |
| FR-CFG-02 | P0 | §13.2 | Reads cached in Redis 60 s, invalidated on write. | Change effective ≤ 60 s without restart. |
| FR-CFG-03 | P0 | §13.2 | Every change audited with actor, old/new, reason (required). | `audit_events` row per change. |
| FR-CFG-04 | P0 | §4.1 | Methodology parameters are not exposed as settings. | No settings key maps to scoring config. |

---

# 6. API Specification

## 6.1 Conventions

- Base path `/api/v1`; JSON; UTF-8.
- Auth: session cookie `dg_session` (§5.1). No bearer tokens for browser clients.
- Every response carries `X-Request-Id`.
- Timestamps ISO 8601 UTC (`2026-12-10T14:17:05Z`).
- **USD amounts and prices are decimal strings** (`"182400.55"`, `"0.0000312"`); token quantities are decimal strings in UI units plus `decimals`; percentages are numbers.
- Pagination: cursor-based `{ "data": [...], "meta": { "nextCursor": "...", "hasMore": true } }`.
- Analysis responses always include `freshness`, `confidence`, `missing[]`, `sources[]`, `scoringVersion`, `isSimulated`.

## 6.2 Common Error Envelope

```json
{
  "error": {
    "code": "ERR_INVALID_MINT",
    "message": "That is not a valid Solana token address.",
    "details": { "field": "mint" },
    "requestId": "01JF2Q..."
  }
}
```

## 6.3 Global Error Catalogue

| **Code** | **HTTP** | **Meaning** |
| --- | --- | --- |
| ERR_UNAUTHENTICATED | 401 | No valid session. |
| ERR_FORBIDDEN | 403 | Not permitted (role, origin). |
| ERR_NOT_FOUND | 404 | Missing or not visible to caller. |
| ERR_VALIDATION | 422 | Body/query failed validation; `details.fields`. |
| ERR_RATE_LIMITED | 429 | Too many requests; `Retry-After` header. |
| ERR_INVALID_MINT | 422 | Not a base58 32-byte address. |
| ERR_TOKEN_NOT_SUPPORTED | 404 | No Solana DEX pool found on CoinGecko for this mint. |
| ERR_PROVIDER_UNAVAILABLE | 503 | Upstream market data unavailable; partial results may be in `details`. |
| ERR_DATA_BUDGET_EXHAUSTED | 503 | Daily data budget reached; cached data only. |
| ERR_LIMIT_REACHED | 409 | User cap reached (watchlists, presets, alerts). |
| ERR_CONFLICT | 409 | The request clashes with the current state (a replay is already running; stop it first). |
| ERR_SIGNATURE_INVALID | 401 | SIWS signature/message invalid. |
| ERR_NONCE_EXPIRED | 401 | SIWS nonce missing/expired/used. |
| ERR_CODE_INVALID | 401 | Email code wrong or expired. |
| ERR_TELEGRAM_HASH_INVALID | 401 | Telegram login payload invalid. |
| ERR_IDENTITY_IN_USE | 409 | Identity belongs to another user. |
| ERR_LAST_IDENTITY | 409 | Cannot unlink last identity. |
| ERR_WALLET_NOT_VERIFIED | 403 | Wallet not proven by signature. |
| ERR_AI_UNAVAILABLE | 503 | AI disabled or provider down. |
| ERR_AI_QUOTA | 429 | AI budget exceeded. |
| ERR_INTERNAL | 500 | Unexpected error (logged). |

## 6.4 Authentication Endpoints

### POST /api/v1/auth/email/start

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| None | GUEST | FR-AUTH-01 |

Request: `{ "email": "tobi@example.com", "link": false }` → Response `200 { "sent": true, "expiresInSeconds": 600, "resendAllowedInSeconds": 30 }`
Errors: 422 `ERR_VALIDATION`, 429 `ERR_RATE_LIMITED`.

### POST /api/v1/auth/email/verify

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| None (session if `link=true`) | GUEST, USER | FR-AUTH-01, FR-AUTH-04, FR-AUTH-05 |

Request: `{ "email": "tobi@example.com", "code": "482917", "link": false }`
Response `200` (sets `dg_session`):
```json
{ "user": { "id": "0193…", "role": "user", "identities": [ { "provider": "email", "subject": "tobi@example.com" } ] }, "isNewUser": true }
```
Errors: 401 `ERR_CODE_INVALID`, 409 `ERR_IDENTITY_IN_USE`, 429 `ERR_RATE_LIMITED`.

### POST /api/v1/auth/wallet/nonce

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| None | GUEST, USER | FR-AUTH-02 |

Request: `{ "publicKey": "7xKX…" }` → Response:
```json
{
  "nonce": "f3c9…",
  "message": "degenguard.app wants you to sign in with your Solana account:\n7xKX…\n\nSign in to DegenGuard. This does not send a transaction or cost fees.\n\nURI: https://degenguard.app\nVersion: 1\nNonce: f3c9…\nIssued At: 2026-12-10T14:00:00Z\nExpiration Time: 2026-12-10T14:10:00Z",
  "expiresAt": "2026-12-10T14:10:00Z"
}
```

### POST /api/v1/auth/wallet/verify

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| None (session if `link=true`) | GUEST, USER | FR-AUTH-02, FR-AUTH-04 |

Request: `{ "publicKey": "7xKX…", "message": "<exact message>", "signature": "<base58>", "link": false }` → Response as email verify.
Errors: 401 `ERR_SIGNATURE_INVALID`, 401 `ERR_NONCE_EXPIRED`, 409 `ERR_IDENTITY_IN_USE`.

### POST /api/v1/auth/telegram/verify

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| None (session if `link=true`) | GUEST, USER | FR-AUTH-03, FR-AUTH-04 |

Request: Telegram widget payload `{ "id": 123, "first_name": "Tobi", "username": "tobi", "auth_date": 1765375200, "hash": "…", "link": false }` → Response as email verify.
Errors: 401 `ERR_TELEGRAM_HASH_INVALID`.

### POST /api/v1/auth/logout · GET /api/v1/me · PATCH /api/v1/me/settings · DELETE /api/v1/me/identities/{id}

| **Endpoint** | **Auth** | **FR** | **Notes** |
| --- | --- | --- | --- |
| POST /auth/logout | USER | FR-AUTH-05 | 204; clears cookie. |
| GET /me | USER | FR-AUTH-04 | `{ user, identities[], settings, telegram: { linked, status, username } }` |
| PATCH /me/settings | USER | — | `{ defaultExitSizeUsd?, telegramMinSeverity?, hideCriticalDefault?, timezone? }` |
| DELETE /me/identities/{id} | USER | FR-AUTH-10 | 409 `ERR_LAST_IDENTITY`. |

## 6.5 Token & Intelligence Endpoints

### POST /api/v1/tokens/analyze

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| Optional | GUEST, USER | FR-DATA-01…08, FR-INTEL-01…10 |

Request: `{ "mint": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "positionSizeUsd": "500" }`
Behaviour: returns cached analysis if `asOf` < 60 s; otherwise enqueues `analyze-token` (priority 1) and waits ≤ 12 s. If not complete → `202 { "status": "PENDING", "pollUrl": "/api/v1/tokens/{mint}" }`. The response also carries a top-level `asOf`.

Response `200`:
```json
{
  "token": { "mint": "Dez…", "symbol": "BONK", "name": "Bonk", "decimals": 5, "program": "spl", "isSimulated": false },
  "primaryPool": { "address": "…", "dex": "raydium", "dexType": "cpmm", "quote": "SOL", "createdAt": "2023-…" },
  "market": {
    "priceUsd": "0.0000213", "liquidityUsd": "8123456.10", "volume24hUsd": "15234000.00",
    "priceChange": { "m15": -0.4, "h1": 1.2, "h6": 3.5, "h24": -2.1 },
    "fdvUsd": "1840000000", "poolAgeHours": 17520
  },
  "scores": {
    "entry":       { "kind": "entry", "value": 62, "status": "OK", "label": "Mixed — be careful", "confidence": { "value": 0.82, "label": "high" }, "coverage": 0.9, "factors": [ … ], "overrides": [], "flags": [], "scoringVersion": "2026.12-v1", "asOf": "2026-12-10T14:17:05Z" },
    "safety":      { "kind": "safety", "value": 81, "…": "…" },
    "exitability": { "kind": "exitability", "value": 97, "method": "jupiter_quote", "positionSizeUsd": 500, "…": "…" }
  },
  "exit": { "positionSizeUsd": "500", "estimatedLossPct": 0.31, "estimatedReceiveUsd": "498.45", "maxSizeForLossPct3": "412000", "method": "jupiter_quote", "observedAt": "2026-12-10T14:17:02Z" },
  "flags": [ { "code": "ISSUER_CONTROLS", "severity": "info", "message": "…" } ],
  "thesis": { "state": "NO_SETUP", "reasons": ["Entry below 65"] },
  "summary": "Large, liquid pool with steady trading. Momentum is mixed right now.",
  "references": { "gtScore": 88.9, "gtScoreDetails": { "pool": 87.5, "transaction": 70, "creation": 100, "info": 100, "holders": 81 } },
  "freshness": { "oldestInputAgeSeconds": 42, "staleInputs": [], "updatedEvery": "on demand" },
  "missing": [ { "key": "lockedLiquidityPct", "reason": "Not reported by provider" } ],
  "sources": [ { "provider": "coingecko", "endpoint": "pool", "observedAt": "…" }, { "provider": "solana_rpc", "endpoint": "getAccountInfo", "observedAt": "…" }, { "provider": "jupiter", "endpoint": "quote", "observedAt": "…" } ],
  "isSimulated": false
}
```
Errors: 422 `ERR_INVALID_MINT`, 404 `ERR_TOKEN_NOT_SUPPORTED`, 429 `ERR_RATE_LIMITED`, 503 `ERR_PROVIDER_UNAVAILABLE` / `ERR_DATA_BUDGET_EXHAUSTED`.

### Other token endpoints

| **Method** | **Path** | **Auth** | **FR** | **Response / Notes** |
| --- | --- | --- | --- | --- |
| GET | /tokens/{mint} | Optional | FR-INTEL-08 | Latest analysis (same shape); 404 if never analyzed; `status: PENDING` while running. |
| GET | /tokens/{mint}/exitability?sizeUsd= | Optional | FR-INTEL-05, 06 | `{ exitability: ScoreResult, exit: {...} }`; sizeUsd 10–1,000,000. |
| GET | /tokens/{mint}/history?kind=&range=24h│7d | Optional | FR-INTEL-11 | `{ points: [{ asOf, value, confidence }] }` + liquidity/price series. |
| GET | /tokens/{mint}/thesis | Optional | FR-INTEL-07 | Thesis object or `{ state: "NO_SETUP", reasons }`. |
| GET | /tokens/{mint}/risk-events | Optional | FR-ALERT-03 | Open and recent risk events with evidence. |

## 6.6 Discovery Endpoints

### GET /api/v1/discovery/feed

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| Optional | GUEST, USER | FR-DISC-05 |

Query: `tab=all│emerging│momentum│liquidity_growth│established`, `sort=entry│safety│liquidity│volume_growth│recent`, `hideCritical=true`, `minLiquidityUsd`, `minVolume24hUsd`, `minEntry`, `minSafety`, `cursor`, `limit≤50`.
Response:
```json
{ "data": [ { "mint": "…", "symbol": "…", "scores": { "entry": 71, "safety": 58, "exitability": 88 }, "labels": { "entry": "Decent setup", "safety": "Caution" }, "tradeOff": "Strong momentum · Caution", "liquidityUsd": "245000", "volume24hUsd": "610000", "poolAgeHours": 30, "topFlag": { "code": "CONCENTRATED_HOLDERS", "severity": "warning" }, "asOf": "…" } ],
  "meta": { "nextCursor": "…", "hasMore": true, "updatedEvery": "10 min" } }
```

| **Method** | **Path** | **Auth** | **FR** | **Notes** |
| --- | --- | --- | --- | --- |
| GET | /discovery/screener | Optional | FR-DISC-06 | Feed filters + `poolAgeMinH`, `poolAgeMaxH`, `maxLiqDrawdown6hPct`, `volumeTrend=positive`, `launchpad=include│exclude│only`. |
| GET/POST | /discovery/presets | USER | FR-DISC-07 | `{ name, filters, notifyOnMatch }`. |
| PATCH/DELETE | /discovery/presets/{id} | USER | FR-DISC-07 | |
| GET | /discovery/insights | Optional | FR-AI-08 | 404 when feature off. |

## 6.7 Watchlist, Position and Wallet Endpoints

| **Method** | **Path** | **Auth** | **FR** | **Request → Response** |
| --- | --- | --- | --- | --- |
| GET | /watchlists | USER | FR-WATCH-01 | `{ data: [{ id, name, tokens: [{ mint, symbol, scores, latestFlag, tier }] }] }` |
| POST | /watchlists | USER | FR-WATCH-01 | `{ name }` → watchlist |
| PATCH/DELETE | /watchlists/{id} | USER | FR-WATCH-01 | |
| POST | /watchlists/{id}/tokens | USER | FR-WATCH-02, 03 | `{ mint, createDefaultAlert?: true }` → `{ watchlistToken, defaultAlertId }`; 409 `ERR_LIMIT_REACHED` |
| DELETE | /watchlists/{id}/tokens/{mint} | USER | FR-WATCH-01 | 204 |
| GET/POST | /positions | USER | FR-WATCH-04 | POST `{ mint, quantity, entryPriceUsd?, openedAt?, note? }` |
| GET/PATCH/DELETE | /positions/{id} | USER | FR-WATCH-04, 05 | GET includes `valueUsd`, `pnl` (nullable), `exit` at position size |
| GET | /wallet/holdings | USER | FR-WATCH-06 | `{ wallets: [{ publicKey, holdings: [{ mint, symbol, quantity, valueUsd, priced: bool }] }] }`; 403 `ERR_WALLET_NOT_VERIFIED` |
| POST | /wallet/holdings/import | USER | FR-WATCH-07 | `{ publicKey, mints: [] }` → positions created |

## 6.8 Alert and Notification Endpoints

### POST /api/v1/alerts

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| Session | USER | FR-ALERT-06, FR-ALERT-07 |

Request (example `ENTRY_ZONE`):
```json
{
  "mint": "…", "type": "ENTRY_ZONE",
  "params": { "low": "0.0123", "high": "0.0131", "minVolumeAccel": 1.5, "minSafety": 45 },
  "mode": "repeat", "cooldownMinutes": 30, "channels": ["web", "telegram"]
}
```
Response `201 { "alert": { "id": "…", "status": "ACTIVE", "armed": true, … } }`
Errors: 422 `ERR_VALIDATION` (per-type params), 409 `ERR_LIMIT_REACHED` (100 alerts/user).

| **Method** | **Path** | **Auth** | **FR** | **Notes** |
| --- | --- | --- | --- | --- |
| GET | /alerts?mint=&status= | USER | FR-ALERT-06 | Definitions with last evaluation state. |
| GET/PATCH/DELETE | /alerts/{id} | USER | FR-ALERT-06 | PATCH can pause/resume or change params (resets armed, epoch++). |
| GET | /alerts/events?state=&severity=&cursor=&limit= | USER | FR-ALERT-10 | `{ data: [event], nextCursor }`, newest first. |
| GET | /alerts/events/{id} | USER | FR-ALERT-11 | Full evidence, deliveries, AI explanation if ready. |
| POST | /alerts/events/{id}/ack | USER | FR-ALERT-10 | `{ event }`; OPEN → ACKNOWLEDGED, other states unchanged. |
| GET | /notifications?since= | USER | FR-COMM-01 | `{ data: [...], unread: n, serverTime }` |
| POST | /notifications/read | USER | FR-COMM-01 | `{ ids: [...] }` or `{ all: true }` → `{ updated: n }` |

## 6.9 Telegram Endpoints

| **Method** | **Path** | **Auth** | **FR** | **Notes** |
| --- | --- | --- | --- | --- |
| POST | /telegram/link | USER | FR-COMM-02 | → `{ deepLink: "https://t.me/{bot}?start={token}", expiresAt }` |
| DELETE | /telegram/link | USER | — | Unlinks chat; 204. |
| POST | /telegram/webhook/{pathSecret} | Secret header | FR-COMM-03, 06 | Always 200 for valid secret; 401 otherwise. |

## 6.10 AI Endpoints

### POST /api/v1/ai/explain

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| Optional for `token`, USER for `alert_event` | GUEST, USER | FR-AI-01, FR-AI-02, FR-AI-03, FR-AI-06 |

Request: `{ "subject": "token" | "alert_event" | "score_change", "id": "<mint or event id>", "scoreKind"?: "safety" }`
Response:
```json
{
  "insight": {
    "summary": "Liquidity in the main pool fell sharply in 15 minutes.",
    "whatChanged": ["Pool liquidity went from $182,400 to $98,500 between 14:02 and 14:17 UTC."],
    "whyItMatters": "With less liquidity, selling $500 now costs about 4.8% instead of 1.2%.",
    "whatToCheck": ["Whether liquidity keeps falling over the next refreshes", "Your position size versus current liquidity"],
    "uncertainty": "Holder data was last updated 3 hours ago.",
    "evidenceRefs": ["liquidity.before", "liquidity.after", "exit.lossPct.before", "exit.lossPct.after"],
    "model": "claude-haiku-5-5", "promptVersion": "explain-v1", "createdAt": "…"
  },
  "cached": false
}
```
Errors: 503 `ERR_AI_UNAVAILABLE`, 429 `ERR_AI_QUOTA`.

### POST /api/v1/ai/ask

| **Auth** | **Roles** | **FR Mapping** |
| --- | --- | --- |
| Session | USER | FR-AI-07 |

Request: `{ "mint": "…", "question": "Can liquidity support a $2,000 position?" }` (≤ 300 chars) → `{ answer, evidenceRefs[], uncertainty, model }`.

## 6.11 System and Admin Endpoints

| **Method** | **Path** | **Auth** | **FR** | **Notes** |
| --- | --- | --- | --- | --- |
| GET | /health | None | — | `{ ok, db, redis, workerHeartbeatAgeS }` |
| GET | /system/status | None | FR-DATA-04 | `{ dataMode, governorMode, degraded: bool, tierIntervals }` |
| GET | /admin/status | ADMIN | FR-ADMIN-01, 02 | Providers, credits, queues, dead letters, latency |
| GET/PATCH | /admin/settings · /admin/settings/{key} | ADMIN | FR-CFG-01…03 | PATCH `{ value, reason }` |
| GET | /admin/replay/scenarios | ADMIN | FR-ADMIN-03 | |
| POST | /admin/replay/{scenario}/start | ADMIN | FR-ADMIN-03 | `{ speed: 1–20, targetUserId? }` → `{ runId }` |
| POST | /admin/replay/{runId}/stop | ADMIN | FR-ADMIN-03 | |
| DELETE | /admin/replay/{runId}/data | ADMIN | FR-ADMIN-06 | Purge simulated rows |
| GET/POST | /admin/dead-letters · /admin/dead-letters/{id}/retry│discard | ADMIN | FR-ADMIN-05 | |

## 6.12 Rate Limits (API)

| **Scope** | **Limit** |
| --- | --- |
| `POST /tokens/analyze` guest | 5 / 10 min / IP |
| `POST /tokens/analyze` user | 10 / min / user |
| Auth start/verify | 5 / 15 min / identifier and / IP |
| AI explain/ask | `ai.user_requests_per_hour` / user; guests 3 / hour / IP (token explain only) |
| General authenticated | 120 / min / user |
| Webhook | Not rate-limited (secret-verified) |

---

# 7. Next.js Route Inventory

## 7.1 Project Structure

```
apps/web/app/
├── (marketing)/
│   ├── page.tsx                  # /  (hero + paste-address box + live feed preview)
│   ├── how-it-works/page.tsx
│   ├── methodology/page.tsx      # public scoring explainer (from SCORING doc)
│   ├── glossary/page.tsx
│   └── legal/[slug]/page.tsx     # terms, privacy, disclaimer
├── (auth)/
│   └── login/page.tsx            # email / wallet / Telegram tabs
├── (app)/
│   ├── layout.tsx                # AppShell, notifications poller, disclaimer footer
│   ├── discover/page.tsx
│   ├── screener/page.tsx
│   ├── t/[mint]/page.tsx         # token analysis
│   ├── t/[mint]/ask/page.tsx     # AI Q&A (P1)
│   ├── watchlist/page.tsx
│   ├── positions/page.tsx        # P1
│   ├── positions/[id]/page.tsx   # P1
│   ├── wallet/page.tsx           # P1 holdings import
│   ├── alerts/page.tsx           # definitions + events tabs
│   ├── alerts/events/[id]/page.tsx
│   ├── onboarding/page.tsx       # first sign-in: link Telegram, pick default size
│   └── settings/page.tsx         # profile, connections, notifications
├── (admin)/admin/
│   ├── layout.tsx                # ADMIN gate
│   ├── status/page.tsx
│   ├── replay/page.tsx
│   └── settings/page.tsx
└── proxy.ts                      # Next.js 16 request proxy: session presence check, redirects
```

## 7.2 Conventions
- RSC fetches via an internal server fetch helper forwarding the session cookie; client mutations via TanStack Query to `/api/v1/*` (same origin through rewrite).
- Access: `proxy.ts` redirects unauthenticated users away from USER pages; layouts re-check; the API is the hard boundary.
- Every score/alert component renders label + number + confidence + "as of" + simulation banner when applicable.

## 7.3 Public / Marketing Routes

| **Route** | **Roles** | **Components** | **API Endpoints** |
| --- | --- | --- | --- |
| / | GUEST + any | Hero, PasteAddressBox, ThreeScoresExplainer, FeedPreview, DisclaimerFooter | POST /tokens/analyze, GET /discovery/feed?limit=5 |
| /how-it-works | GUEST | StepList (Analyze → Watch → Warn → Explain), FAQ | — |
| /methodology | GUEST | ScoreFactorTables, OverridesTable, VersionBadge | — (static from docs) |
| /glossary | GUEST | GlossaryList (anchors used by tooltips) | — |
| /legal/[slug] | GUEST | MarkdownDoc | — |

## 7.4 Authentication Routes

| **Route** | **Roles** | **Components** | **API Endpoints** |
| --- | --- | --- | --- |
| /login | GUEST | SignInTabs: EmailCodeForm, WalletSignInButton ("No transaction, no fees"), TelegramLoginWidget | POST /auth/email/start, /auth/email/verify, /auth/wallet/nonce, /auth/wallet/verify, /auth/telegram/verify |

## 7.5 App Routes

| **Route** | **Roles** | **Components** | **API Endpoints** |
| --- | --- | --- | --- |
| /discover | GUEST, USER | FeedTabs, SortSelect, HideCriticalToggle, TokenRow (ScoreChips, TradeOffLabel, TopFlag, AsOf), EmptyState | GET /discovery/feed |
| /screener | GUEST, USER | FilterPanel, ResultsTable, SavePresetButton (USER) | GET /discovery/screener, /discovery/presets |
| /t/[mint] | GUEST, USER | TokenHeader, SimulationBanner, ScoreCard×3 (FactorBars, OverridesList, ConfidenceChip), ExitSizePicker, ExitEstimatePanel, RiskFlagsList, SetupPanel (thesis), GTScoreReference, FreshnessPanel, MissingDataList, HistoryCharts, AIInsightCard, WatchButton, CreateAlertDrawer | GET/POST /tokens/…, GET /tokens/{mint}/exitability, /history, /thesis, /risk-events, POST /ai/explain, POST /watchlists/{id}/tokens, POST /alerts |
| /t/[mint]/ask | USER | AskBox, AnswerWithEvidence | POST /ai/ask |
| /watchlist | USER | WatchlistTabs, WatchedTokenRow (scores, tier interval, latest event) | GET /watchlists, PATCH/DELETE … |
| /positions | USER | PositionsTable, AddPositionDrawer | GET/POST /positions |
| /positions/[id] | USER | PositionHeader, PnLCard (nullable), ExitAtSizeCard, PositionAlerts | GET /positions/{id}, /alerts?mint= |
| /wallet | USER | ConnectedWallets, HoldingsTable, ImportButton, NoKeysNotice | GET /wallet/holdings, POST /wallet/holdings/import |
| /alerts | USER | AlertDefinitionsTable, EventsTable (severity, state, simulated tag), AckButton | GET /alerts, /alerts/events, POST /alerts/events/{id}/ack |
| /alerts/events/[id] | USER | EventHeader, EvidenceChart (before/after), EvidenceTable, DeliveryLog, AIExplanation, SuggestedAction | GET /alerts/events/{id}, POST /ai/explain |
| /onboarding | USER | LinkTelegramStep, DefaultSizeStep, WatchFirstTokenStep | POST /telegram/link, PATCH /me/settings |
| /settings | USER | ProfileForm, ConnectionsPanel (email, wallets, Telegram), NotificationPrefs | GET /me, PATCH /me/settings, DELETE /me/identities/{id}, POST/DELETE /telegram/link |

## 7.6 Admin Routes

| **Route** | **Roles** | **Components** | **API Endpoints** |
| --- | --- | --- | --- |
| /admin/status | ADMIN | ProviderHealthTiles, CreditGauge, GovernorMode, QueueDepths, DeadLetterList, LatencyPanel | GET /admin/status, /admin/dead-letters |
| /admin/replay | ADMIN | ScenarioList, StartForm (speed, target user), RunsTable, PurgeButton | GET /admin/replay/scenarios, POST start/stop, DELETE data |
| /admin/settings | ADMIN | SettingsTable (typed editors, reason required) | GET/PATCH /admin/settings |

## 7.7 Cross-Cutting Frontend Concerns

- **Beginner UX kit**: `<Term id="mint-authority">` tooltip component linking to /glossary; `<ScoreLabel>`; `<AsOf>` relative time with UTC title; `<SeverityBadge>` with icon + word.
- **Wallet**: Wallet Adapter used only for `signMessage`; UI states "DegenGuard never asks for your seed phrase or a transaction."
- **Notifications**: single poller in `(app)/layout.tsx` (15 s, paused when tab hidden).
- **Simulation**: any payload with `isSimulated=true` renders a persistent amber "SIMULATION — recorded data with scripted changes" banner.
- **Errors**: map `ERR_*` codes to friendly copy; never show raw provider errors.

---

# 8. Data Model & Persistence Notes

The logical model is PRD §14. `DATABASE_SCHEMA.md` will contain the full Prisma schema. Binding rules for that schema:

- UUIDv7 primary keys (generated in app or `uuidv7()` on PG 18); public identifiers are mints/addresses for market entities.
- `Decimal(38,18)` for token prices and quantities; `Decimal(20,2)` for USD aggregates.
- Enums in `packages/shared` and Prisma: `Severity(info,warning,high,critical)`, `ScoreKind`, `ScoreStatus`, `ThesisState`, `RiskEventState(clear,candidate,active,resolved)`, `AlertType`, `AlertStatus(ACTIVE,PAUSED,FIRED,DELETED)`, `AlertEventState(OPEN,ACKNOWLEDGED,RESOLVED,SUPERSEDED,EXPIRED)`, `CandidateState(DISCOVERED,REJECTED,QUALIFIED,ANALYZED,PUBLISHED,EXPIRED)`, `IdentityProvider(email,wallet,telegram)`, `TelegramStatus(ACTIVE,PAUSED,BLOCKED)`, `DataStatus(observed,estimated,missing,stale,expired)`.
- `is_simulated BOOLEAN NOT NULL DEFAULT false` on tokens, all snapshot tables, token_scores, trading_theses, risk_events, alert_events, notifications.
- `audit_events` append-only (no UPDATE/DELETE in application code; DB role without those grants if time permits).
- Retention job deletes raw snapshots > 14 days after rolling up to 5-minute aggregates.

---

# 9. Data Flow Diagrams

## 9.1 Conventions

| **Symbol** | **Meaning** |
| --- | --- |
| [Web] | Next.js 16 on Vercel |
| [API] | Fastify on VPS |
| [Worker] | BullMQ worker on VPS |
| [PG] / [Redis] | PostgreSQL / Redis |
| [CG] | CoinGecko Pro REST |
| [RPC] | Solana RPC (Helius) |
| [JUP] | Jupiter quote API |
| [TG] | Telegram Bot API |
| [CL] | Anthropic API (Claude) |

## 9.2 DFD-1: Analyze a Token (Journey B)

```
[Web] paste mint ──(1) POST /api/v1/tokens/analyze──► [API]
                                                       │ (2) validate base58, rate limit
                                                       │ (3) cache hit < 60 s? ──yes──► 200 cached
                                                       ▼ no
                                               [Redis] queue token-analysis
                                               job analyze-token (prio 1)
                                                       │ (4) API waits ≤ 12 s (job events)
                                                       ▼
                                               [Worker] DG-DATA
             ┌──────────────┬────────────┬─────────────┼─────────────┬──────────────┐
             ▼              ▼            ▼             ▼             ▼              ▼
        [CG] token     [CG] token    [CG] pools    [CG] OHLCV    [CG] top_holders [RPC] getAccountInfo
        info           pools         (primary)     + trades      + holders_chart   (mint security)
             └──────────────┴────────────┴──────┬──────┴─────────────┴──────────────┘
                                                │ (5) validate → normalize → snapshots
                                                ▼
                                            [JUP] sell quote for positionSizeUsd
                                                │ (6)
                                                ▼
                                        DG-INTEL pure scoring
                                        scores, flags, overrides, thesis
                                                │ (7) INSERT token_scores, score_components,
                                                │     trading_theses (one TX)
                                                ▼
                                        job complete ──► [API] 200 analysis
                                                          (or 202 + pollUrl if > 12 s)
```

Narrative: (1) Guest or user submits a mint. (2) API validates and rate-limits. (3) Fresh cached analysis returns immediately. (4) Otherwise a priority-1 job runs while the API waits. (5) DG-DATA calls providers through the limiter and governor, validates and persists snapshots; failures become missing values. (6) Jupiter quote for the requested size (cached 60 s). (7) DG-INTEL computes results deterministically and persists them; API responds with sources, freshness and missing data.

## 9.3 DFD-2: Monitoring Tick → Risk Event → Telegram (Journey E)

```
[Worker] scheduler (T1 every 30 s)
   │ (1) refresh-pools (pools/multi, ≤50 addresses)
   ▼
[CG] ──► normalize ──► [PG] pool_snapshots ──(2) SnapshotsPersisted
                                                   │
                                                   ▼
                                     score-token (pure) ──► [PG] token_scores
                                                   │ (3) ScoresUpdated / FlagsChanged
                                                   ▼
                                     evaluate-risk: R_LIQ_DROP_FAST
                                     liquidity ≤ 75 % of 15-min-ago → state candidate
                                                   │ (4) enqueue confirm-risk (prio 1, +20 s)
                                                   ▼
                                     [CG] re-fetch pool → still ≤ 60 % → state active, severity critical
                                                   │ (5) INSERT risk_events (evidence, snapshot IDs)
                                                   ▼
                                     fanout-risk-event → for each watcher/holder:
                                       dedupKey → INSERT alert_events (unique) ; notifications row
                                                   │ (6)
                       ┌───────────────────────────┼───────────────────────────┐
                       ▼                           ▼                           ▼
              deliver-telegram (prio 1)     [Web] poll /notifications   explain-alert (prio 6)
              [TG] sendMessage               shows event ≤ 15 s          [CL] structured output
              notification_logs row                                       numeric post-check
              (retries per §5.7)                                          [PG] market_insights
```

Narrative: (1) T1 refresh fetches batched pools. (2) Snapshots persisted. (3) Scores recomputed; flags compared. (4) Fast liquidity drop enters `candidate`; a confirmation re-fetch is queued. (5) Confirmed drop becomes an active `critical` risk event with evidence. (6) Fan-out creates per-user alert events (dedup-protected); Telegram delivery and web notification proceed immediately; Claude explanation runs asynchronously and never blocks delivery.

## 9.4 DFD-3: Sign-In With Solana

```
[Web] Connect wallet (adapter) ──(1) POST /auth/wallet/nonce {publicKey}──► [API]
                                                   │ (2) nonce → [Redis] SET nonce:{n} pubkey EX 600
                                                   ▼
                                          message (domain, pubkey, nonce, issuedAt, expiry)
[Web] wallet.signMessage(message) ◄────────────────┘
   │ (3) user approves in wallet (no transaction, no fee)
   ▼
POST /auth/wallet/verify {publicKey, message, signature} ──► [API]
   │ (4) parse message: domain == APP_URL host, expiry valid, nonce exists & matches pubkey
   │ (5) ed25519 verify(signature, message, publicKey)
   │ (6) [Redis] DEL nonce (single use)
   │ (7) [PG] upsert auth_identities(wallet, pubkey) → user; INSERT sessions
   ▼
Set-Cookie dg_session ──► [Web] redirect /onboarding or /discover
```

## 9.5 DFD-4: Telegram Linking

```
[Web] /settings "Connect Telegram" ──(1) POST /telegram/link──► [API]
     │ (2) token = random 32B; [Redis] SET tglink:{sha256(token)} userId EX 600
     ▼
deepLink https://t.me/{bot}?start={token} ──► user opens Telegram, taps Start
     │ (3) [TG] update /start {token} ──► POST /telegram/webhook/{pathSecret} (secret header)
     ▼
[API] verify secret → enqueue telegram-update → 200
     │ (4) [Worker] lookup tglink hash → userId; DEL key (single use)
     │ (5) [PG] upsert telegram_connections(user, chat_id, ACTIVE)
     │ (6) [TG] sendMessage "Connected. You'll get high and critical alerts here."
     ▼
[Web] settings poll shows "Telegram connected"
```

## 9.6 DFD-5: Exitability for a Chosen Size

```
[Web] ExitSizePicker $2,000 ──► GET /tokens/{mint}/exitability?sizeUsd=2000
   │ (1) bucket = 2,000 ; [Redis] quote:{mint}:2000 fresh (< 60 s)? → use
   ▼ miss
[Worker/API] amount = 2000 / priceUsd × 10^decimals
   │ (2) [JUP] /swap/v1/quote input=mint output=USDC slippageBps=5000
   │      no route → quote to SOL → convert with SOL price
   │      error/timeout → AMM estimate on primary pool (labelled)
   │ (3) lossPct = (1 − outUsd/2000)·100 ; X1/X2/X3 → Exitability ; OV-2/OV-3
   │ (4) maxSizeForLossPct(3) via ≤ 4 cached quotes (binary search) or closed form
   ▼
200 { exitability, exit: { estimatedLossPct, estimatedReceiveUsd, maxSizeForLossPct3, method, observedAt } }
```

## 9.7 DFD-6: Discovery Sweep

```
[Worker] every 10 min sweep-megafilter (networks=solana, liquidity/volume/age filters, sort volume)
   + sweep-new-pools + sweep-trending
   │ (1) [CG] results → upsert tokens/pools → discovery_candidates DISCOVERED
   ▼
screen-candidate (budget-limited) → eligibility rules → QUALIFIED | REJECTED(reasons)
   │ (2) QUALIFIED → analyze-token (prio 5) → scores
   ▼
publish rules → PUBLISHED (tier T3) ; feed/screener queries read PUBLISHED + ANALYZED
   │ (3) maintenance: failing filters 6 h → EXPIRED
```

## 9.8 DFD-7: Replay Scenario (Demo)

```
[Web] /admin/replay start "liquidity-drain-demo" speed 10 target=me
   │ (1) POST /admin/replay/liquidity-drain-demo/start ──► [API] INSERT replay_runs
   ▼
[Worker] ReplayProviderSet(recording, steps) + ReplayClock(speed)
   │ (2) creates SIM- token (is_simulated=true), T1 tier
   │ (3) same pipeline as DFD-2: snapshots → scores → risk → alerts → Telegram "[SIMULATION] …"
   ▼
[Web] token page shows SIMULATION banner; alert events tagged simulated; excluded from feed/ledger
   │ (4) stop → run ended; optional purge of simulated rows
```

## 9.9 DFD-8: AI Explanation Guardrail

```
explain-alert job
   │ (1) build evidence pack (JSON: keyed numbers with units/timestamps, flags, missing list)
   ▼
[CL] system prompt (no advice, no certainty, cite evidence keys) + evidence + output schema
   │ (2) structured JSON
   ▼
numeric post-check: extract numbers from text → each must match an evidence value (± rounding)
   │ pass → store market_insights
   │ fail → one retry with correction note → fail again → deterministic template text
   ▼
[PG] market_insights (model, promptVersion, evidenceHash) → shown on event/token page
```

---

# 10. Traceability Matrix

| **PRD Section** | **Functional Requirements** | **Primary API Endpoints** | **Primary Routes** |
| --- | --- | --- | --- |
| §3.5 Discover & evaluate | FR-DISC-05, FR-INTEL-01…10, FR-WATCH-02, FR-ALERT-06 | GET /discovery/feed, GET /tokens/{mint}, POST /watchlists/{id}/tokens, POST /alerts | /discover, /t/[mint] |
| §3.6 Analyze known token | FR-AUTH-07, FR-DATA-01…08, FR-INTEL-01…10 | POST /tokens/analyze, GET /tokens/{mint}/exitability | /, /t/[mint], /login |
| §3.7 Manual position | FR-WATCH-04, 05, FR-ALERT-01, 06 | /positions, /alerts | /positions, /positions/[id] |
| §3.8 Wallet monitoring | FR-AUTH-02, FR-WATCH-06, 07 | /auth/wallet/*, /wallet/holdings, /wallet/holdings/import | /login, /wallet |
| §3.9 Deterioration warning | FR-ALERT-01…13, FR-COMM-01…07, FR-AI-01…05 | /alerts/events, /notifications, /telegram/webhook, /ai/explain | /alerts, /alerts/events/[id] |
| §5 DG-DATA | All FR-DATA-* | (internal) /system/status | — |
| §6 DG-INTEL | All FR-INTEL-* | /tokens/* | /t/[mint], /methodology |
| §7 DG-DISCOVER | All FR-DISC-* | /discovery/* | /discover, /screener |
| §8 DG-WATCH | All FR-WATCH-* | /watchlists/*, /positions/*, /wallet/* | /watchlist, /positions, /wallet |
| §9 DG-ALERT | All FR-ALERT-* | /alerts/* | /alerts/* |
| §10 Communication | All FR-COMM-* | /notifications, /telegram/* | (app) layout, /settings, /onboarding |
| §11 DG-AI | All FR-AI-* | /ai/explain, /ai/ask, /discovery/insights | /t/[mint], /t/[mint]/ask, /alerts/events/[id] |
| §12 Accounts | All FR-AUTH-* | /auth/*, /me/* | /login, /settings |
| §13 Admin | All FR-ADMIN-*, FR-CFG-* | /admin/* | /admin/* |
| §16 NFR | FR-AUTH-05, 06, FR-DATA-03, 04, FR-ALERT-13 | all | all |

---

# Appendix A. Module Code Map

| **Module Code** | **PRD Engine** | **Package(s)** | **Next.js Area** |
| --- | --- | --- | --- |
| AUTH | Accounts | apps/api/modules/auth, packages/solana (SIWS) | (auth), /settings |
| DATA | DG-DATA | packages/market-data, packages/solana, packages/quotes | — |
| INTEL | DG-INTEL | packages/indicators, packages/scoring, packages/risk-engine, packages/signals | /t/[mint], /methodology |
| DISC | DG-DISCOVER | apps/worker/discovery, apps/api/modules/discovery | /discover, /screener |
| WATCH | DG-WATCH | apps/api/modules/watch | /watchlist, /positions, /wallet |
| ALERT | DG-ALERT | packages/alerts, apps/worker/monitoring | /alerts |
| COMM | Communication | apps/api/modules/telegram, apps/worker/notifications | (app) layout, /onboarding |
| AI | DG-AI | packages/ai, apps/worker/ai | AIInsightCard, /t/[mint]/ask |
| ADMIN | Admin & Demo | apps/api/modules/admin, apps/worker/replay | (admin) |
| CFG | Configuration | apps/api/modules/settings | /admin/settings |

# Appendix B. Open Questions

- **O-1** Any pre-1-Dec code reused? (Eligibility; DECISIONS §5.2.)
- **O-2** Domain availability (Telegram Login Widget requires BotFather `/setdomain`; VPS TLS hostname).
- **O-3** Track entered.
- Fastify vs Express/Hono: Fastify chosen for schema-first Zod integration; Claude Code may substitute Hono if preferred — contracts in §6 are binding, framework is not.
- Jupiter Swap V2 quote-only path if v1 `/quote` is withdrawn (DECISIONS §3.2).
- Whether to keep OV-4 (Safety cap 64 when authority unverified).
- CoinGecko WebSocket for T1 after Day-1 message-rate measurement.

# Appendix C. Implementation Priority Ordering

Front-loads the riskiest unknowns (provider data and scoring) so the demo loop exists early.

- **R1 (Wed 9 Dec)** — Monorepo, Compose, Prisma base schema, Redis/BullMQ, env validation, gitleaks; DG-DATA clients + Zod + limiter + governor; verify-providers script; recorder; snapshot persistence; `POST /tokens/analyze` returning normalized data. FR-DATA-01…11.
- **R2 (Thu 10 Dec)** — Indicators + scoring + risk flags/overrides + allowlist + Jupiter exitability + thesis; golden fixtures; token page UI with beginner labels. FR-INTEL-01…10.
- **R3 (Fri 11 Dec)** — Auth (email, SIWS, Telegram widget), sessions; watchlists; tier assigner + schedulers; risk rules; user alerts; dedup/lifecycle; alerts UI; discovery sweeps + feed + screener. FR-AUTH-*, FR-WATCH-01…03, 08, FR-ALERT-01…13, FR-DISC-01…06.
- **R4 (Sat 12 Dec)** — Telegram link/webhook/commands/delivery/retries/throttle; replay providers + scenarios + admin replay; manual positions. FR-COMM-*, FR-ADMIN-01…04, FR-WATCH-04…05.
- **R5 (Sun 13 Dec)** — Claude explain + token insight + numeric post-check + budgets; Ask (P1); wallet holdings (P1); onboarding; glossary/methodology pages. FR-AI-01…07, FR-WATCH-06…07.
- **R6 (Mon 14 Dec)** — Test suite per MONITORING §17 and SCORING §10; failure drills; deploy Vercel + VPS; set Telegram webhook; README; record demo; **freeze 20:00 UTC**.
- **R7 (Tue 15 Dec)** — Fixes only; submit by 18:00 UTC.

P2 items (FR-DISC-08, FR-AI-08, WS feed) only if R6 exit criteria are met early.
