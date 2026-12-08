<!--
DegenGuard — Product Requirements Document v1.0
Companion documents: DegenGuard_TDD_v1_0.md, DECISIONS_AND_AUDIT.md,
SCORING_METHODOLOGY.md, MONITORING_ENGINE.md
-->

# DegenGuard — Product Requirements Document v1.0

*Solana Trading Intelligence Platform*

*Know when to enter. Know when to exit. Know when to stay away.*

*Web Platform — Node.js/TypeScript API & Workers · Next.js Frontend · Telegram Alerts*

| **Field** | **Value** |
| --- | --- |
| Document | Product Requirements Document (PRD) v1.0 |
| Product | DegenGuard — Web Platform + Telegram Bot |
| Target Market | Global Solana traders; first users from the CoinGecko API × Superteam Solana Hackathon audience |
| Stack | Node.js + TypeScript (API + BullMQ workers) · Next.js 16 (App Router) · PostgreSQL + Prisma · Redis · CoinGecko API · Solana RPC · Jupiter · Telegram Bot API · Claude (Anthropic API) |
| Hosting | Frontend: Vercel · Backend: VPS (Docker Compose) |
| Author | Product Management |
| Status | Draft — Ready for Engineering (Claude Code) |
| Submission deadline | 15 December 2026, 23:59 UTC |
| Classification | Internal |

**Table of Contents**

1. Executive Summary · 2. Problem Statement & Market Context · 3. User Personas & Journeys · 4. System Architecture · 5. DG-DATA — Market Data Engine · 6. DG-INTEL — Intelligence Engine · 7. DG-DISCOVER — Discovery Engine · 8. DG-WATCH — Watchlists, Positions & Wallets · 9. DG-ALERT — Monitoring & Alert Engine · 10. Communication (Web + Telegram) · 11. DG-AI — Explanation Layer · 12. Accounts & Sign-in · 13. Admin & Demo Console · 14. Data Model · 15. API Surface (v1) · 16. Non-Functional Requirements · 17. Release Plan & Milestones · 18. Risks & Mitigations · 19. Success Metrics & KPIs · Appendix A Glossary · Appendix B Decision Log · Appendix C Open Questions

---

# 1. Executive Summary

## 1.1 Product Vision

DegenGuard is not another price chart and not a buy-signal bot. Charts show what happened; signal bots tell people to buy because price is rising. Neither tells a trader whether they could actually get out, whether the token's controls can be abused, or when the reason they bought has stopped being true.

DegenGuard is a **risk-aware intelligence and monitoring layer** for Solana tokens. It turns CoinGecko onchain market data, Solana chain data and live DEX quotes into three separate, explainable scores — **Entry**, **Safety** and **Exitability** — writes down what would invalidate a trade setup, and then watches those conditions continuously, warning the user on the web and on Telegram when things deteriorate.

The user always decides and executes. DegenGuard never trades, never holds funds and never asks for keys.

## 1.2 Strategic Positioning

**What DegenGuard is:** an evidence-first analyst and watchdog. Every number has a source and a timestamp; every score shows its factors; every alert shows its evidence; missing data is shown as missing.

**What DegenGuard is not:** a trading terminal, a copy-trading tool, a custody product, a "100x gem finder", or a price predictor. Every product decision in this document rejects those framings.

## 1.3 Objectives

### 1.3.1 Hackathon objectives (by 15 Dec 2026)

- **Working core loop** — analyze a token → watch it → receive an evidence-backed Telegram warning when it deteriorates → understand the warning in plain language.
- **Judge-runnable** — hosted demo plus `docker compose up` from the README, including a replay mode that runs on recorded CoinGecko data.
- **CoinGecko at the core** — scores, discovery and monitoring visibly built on CoinGecko onchain endpoints, including Analyst-plan endpoints (Megafilter, top holders, holders chart).
- **Meaningful Solana integration** — Sign-In With Solana, read-only wallet holdings, onchain mint verification via Solana RPC, Jupiter quotes for exit estimates.
- **Newcomer-usable** — someone new to crypto can analyze a token and understand the result without help.

### 1.3.2 Three-month product objectives (post-hackathon)

- **North-star metric** — weekly users who receive at least one alert they acknowledge (signal that monitoring is valued, not just viewed).
- **Signal quality** — ≥ 60 % of `critical` liquidity alerts precede a further ≥ 30 % liquidity decline within 24 h (measured on the outcome ledger; target to be calibrated).
- **Noise ceiling** — median user receives ≤ 5 Telegram alerts per day.
- **Retention** — D7 retention of signed-in users ≥ 25 %.

## 1.4 Guiding Principles

| **Principle** | **Operational Meaning** |
| --- | --- |
| Evidence before claims | No score, label, alert or AI sentence without observable, timestamped data behind it. |
| Explainability | Every score exposes factors, contributions, inputs and overrides. "Why?" is always one tap away. |
| Risk-aware intelligence | Critical risks cap scores. High momentum can never hide a mint authority, freeze authority or liquidity collapse. |
| Freshness transparency | Every value shows its age. Stale and missing are distinct visible states. |
| No false certainty | Scores are indicators, not probabilities. No "safe", "guaranteed", "buy" or "rug confirmed" language. |
| User-controlled execution | DegenGuard informs; the user acts. No trading, no custody, no private keys. |
| Wallet is optional | Email and Telegram users get full monitoring. Wallets add convenience, not access. |
| Resilient monitoring | Critical alerts are deterministic and work when the AI provider is down. |
| Beginner-first language | Plain-language labels and one-line explanations sit above the expert detail, never instead of it. |

> If the team is unsure whether a feature belongs in the hackathon build, ask: does it make the analyze → watch → warn → explain loop more trustworthy or easier to understand? If not, it is cut.

## 1.5 Out of Scope for v1.0

- Automated trading, copy trading, order execution, swap buttons, or transaction building.
- Custody, deposits, private-key or seed-phrase handling of any kind.
- Multi-chain support (Solana only).
- ML price-prediction models or "probability of pump" outputs.
- Advanced portfolio PnL and tax reports; full cost-basis reconstruction from wallet history.
- Sophisticated wallet profiling / smart-money tracking.
- Autonomous agents acting on the user's behalf.
- Native mobile apps (responsive web + Telegram are the mobile surfaces).
- Paid plans and billing.

---

# 2. Problem Statement & Market Context

## 2.1 The Problem

Solana is the busiest venue for new tokens. Thousands launch every day through launchpads and DEX pools. Most fail; some are designed to fail — creators keep the power to mint more supply or freeze holders' tokens, pull liquidity, or dump concentrated holdings. Price charts and "trending" lists reward exactly the tokens most likely to hurt newcomers: the ones pumping hardest.

A trader who buys today typically has three ways to judge risk: scroll a chart, ask a Telegram group, or copy-paste the address into several separate tools that each show raw fields ("mint authority: null", "top 10: 58 %") with no interpretation. After buying, nobody watches the position for them; they find out liquidity left when they try to sell.

### 2.1.1 Trader pain points

- No single place answers: *Is the setup reasonable? Is the token's structure dangerous? Can I get out with my size?*
- Security fields are jargon; newcomers cannot interpret mint/freeze authority, holder concentration or liquidity locks.
- Exit risk is invisible until the sell: price impact for their actual position size is never shown up front.
- No continuous monitoring after entry; warnings come from group chats, late and unreliable.
- Signal bots conflate momentum with opportunity and give no invalidation conditions.

## 2.2 Why Existing Solutions Fall Short

| **Category** | **Why it falls short** |
| --- | --- |
| Charting / screeners | Show data, not judgement. No position-size-aware exit view. No monitoring of thesis conditions. |
| Token "scanners" | One-off checks of security fields; jargon-heavy; no market context; no alerts after purchase. |
| Signal / call channels | Momentum-driven, unverifiable, incentive-conflicted; no evidence or invalidation. |
| Trading terminals / bots | Optimise speed of execution, not quality of decision; require funds or keys. |

## 2.3 Opportunity

The long tail of Solana tokens is where newcomers lose money and where CoinGecko's onchain coverage is strongest. A tool that combines CoinGecko's pool, trade, holder and security data with chain verification and live quotes — and then keeps watching — fills a gap between "raw data" and "trust me" calls. The hackathon's lens ("could someone new to crypto use it without help?") is precisely DegenGuard's design centre.

> The winning move is not to find more pumps. It is to be the tool a trader opens before every buy and keeps running after it — because it tells them the truth about getting out.

---

# 3. User Personas & Journeys

DegenGuard has three trader archetypes plus one operator role. Personas capture behaviour that drives design, not demographics.

## 3.1 Persona: Tobi — The Newcomer

| **Attribute** | **Detail** |
| --- | --- |
| Profile | 24, Lagos, bought SOL on an exchange three months ago; uses Phantom on mobile; active in two Telegram crypto groups. |
| Knowledge | Knows "market cap" and "liquidity" as words; does not know what mint authority or price impact mean. |
| Pain | Bought a trending token from a group call; price fell 70 % and the sell cost far more than expected. |
| Goal | Before buying, know in plain words whether a token looks dangerous and whether $100 could be sold back easily. |
| Success looks like | Pastes an address, reads "Very high risk — the creator can still create new tokens" and decides to skip; watches another token and gets a Telegram warning in plain language. |

## 3.2 Persona: Kemi — The Active Memecoin Trader

| **Attribute** | **Detail** |
| --- | --- |
| Profile | 29, trades launchpad and freshly graduated tokens daily; $200–$2,000 positions; desktop + Telegram. |
| Pain | Spends time cross-checking five tools; misses liquidity pulls while away from the screen. |
| Goal | Fast triage of new candidates; automatic warnings on held tokens; clear invalidation levels. |
| Success looks like | Filters the feed to "Hide critical risks, pool age > 6 h, liquidity > $50k", opens two candidates, adds one with an entry-zone alert, receives a `high` sell-pressure alert on another holding. |

## 3.3 Persona: Daniel — The Larger-Position Swing Trader

| **Attribute** | **Detail** |
| --- | --- |
| Profile | 35, trades mid-cap Solana DeFi and established memecoins; $5k–$25k positions. |
| Pain | Position size matters more than price: thin pools make large exits expensive. |
| Goal | Know the realistic loss for selling his size now, and be warned when liquidity deteriorates. |
| Success looks like | Sees "Selling $10,000 now: estimated loss 4.1 % (live Jupiter quote)" and "You could sell about $6,300 with under 3 % loss"; sets a liquidity-change alert. |

## 3.4 Operator: Demo / Admin Operator

| **Attribute** | **Detail** |
| --- | --- |
| Role | Product owner during the hackathon. |
| Responsibilities | Runs replay scenarios for the demo, watches system health, credit usage and latency. |
| Tools | Admin status page, replay console, dead-letter view. |

## 3.5 Core Journey A: Discover and Evaluate

1. Kemi opens **Discover** (curated feed). Default view hides tokens with critical risks.
2. She filters/sorts (e.g. sort by Entry, min liquidity $50k).
3. She opens a token page: three score cards with labels, confidence and "data as of".
4. She expands factor breakdowns, risk flags and freshness; checks the GeckoTerminal Score reference.
5. She reviews the **Setup**: entry zone, confirmations, invalidations, reference levels.
6. She adds the token to a watchlist and creates an `ENTRY_ZONE` alert.
7. She links Telegram if not yet linked.

## 3.6 Core Journey B: Analyze a Token I Already Know (guest allowed)

1. Tobi pastes a Solana mint address on the home page (no sign-in required).
2. Backend validates the address and fetches supported data; UI shows a progress state ("Checking onchain controls…").
3. Scores, flags and plain-language summary appear with missing indicators and confidence.
4. Tobi changes the exit size preset to $100 and sees the estimated loss.
5. Prompt: "Want a warning if this changes? Sign in to watch it." → email, wallet or Telegram sign-in → token watched with default `SAFETY_RISK` alert.

## 3.7 Core Journey C: Monitor a Manually Entered Position

1. Daniel adds token, entry price, quantity and optional purchase date.
2. He sets a target (`TARGET_HIT`) and a stop (`STOP_HIT`) and a `LIQUIDITY_CHANGE` alert.
3. The token moves to monitoring Tier 1 (30 s pool refresh).
4. Exitability on the position page uses his position size.
5. Alerts arrive on web and Telegram with evidence and timestamps.

## 3.8 Core Journey D: Monitor a Wallet (optional)

1. User signs in with (or links) a Solana wallet via a signed message — read-only, no transaction.
2. DegenGuard lists SPL token holdings from Solana RPC.
3. User selects holdings to monitor; each becomes a position with quantity from the wallet and **entry price marked "unknown"** unless entered manually.
4. Cost basis is never invented; PnL is shown only when an entry price exists.

## 3.9 Core Journey E: Deterioration Warning (the demo moment)

1. A watched token's liquidity drops 46 % in 15 minutes.
2. DegenGuard detects the drop, re-fetches to confirm, raises a `critical` risk event, caps Safety and recalculates Exitability.
3. A Telegram message arrives: what changed, why it matters for the user's size, timestamps, link.
4. The web alert page shows the evidence chart and, shortly after, a Claude explanation in plain language.
5. The user decides what to do. DegenGuard does nothing on their behalf.

---

# 4. System Architecture

## 4.1 Architectural Principles

DegenGuard is a **modular monolith with event-driven background workers**, in a TypeScript monorepo. One API process and one worker process share packages for types, validation, scoring and data access. Modules communicate through explicit package interfaces and queued domain events, never by reaching into each other's tables. This keeps the hackathon build simple while allowing workers to scale or split later.

## 4.2 The Six Engines

| **Engine** | **Responsibility** | **Primary Persistence** |
| --- | --- | --- |
| DG-DATA | Provider clients (CoinGecko, Solana RPC, Jupiter), rate limiting, credit governor, validation, normalization, snapshots, replay providers. | PostgreSQL (snapshots) + Redis (buckets, cache) |
| DG-INTEL | Indicators, Entry/Safety/Exitability scores, risk flags, overrides, trading theses. Pure and deterministic. | PostgreSQL (token_scores, trading_theses) |
| DG-DISCOVER | Candidate sweeps (Megafilter, new, trending), screening, lifecycle, curated feed, screener, presets. | PostgreSQL (discovery_candidates, screening_presets) |
| DG-WATCH | Watchlists, manual positions, wallet holdings import, tier assignment inputs. | PostgreSQL |
| DG-ALERT | Monitoring tiers, scheduling, system risk rules, user alerts, dedup/cooldown, lifecycle, notification delivery (web + Telegram). | PostgreSQL (risk_events, alerts, alert_events, notification_logs) + Redis (queues) |
| DG-AI | Claude-based explanations of scores, alerts and tokens using structured evidence only. | PostgreSQL (market_insights) |

Cross-cutting: **AUTH** (email, wallet, Telegram sign-in), **ADMIN** (status, replay, dead letters), **CFG** (operational settings).

## 4.3 Technology Stack

### 4.3.1 Backend — Node.js + TypeScript
- API: Fastify + `fastify-type-provider-zod`; REST under `/api/v1`. **[PROVISIONAL framework choice]**
- Workers: BullMQ on Redis; one worker process hosting all queues with per-queue concurrency.
- ORM: Prisma on PostgreSQL; `Decimal` for money/quantities.
- Validation: Zod schemas shared from `packages/validation` (API, workers, web).
- Logging: pino JSON logs; optional Sentry.

### 4.3.2 Frontend — Next.js 16
- App Router, React Server Components by default; client components for interactive panels.
- Tailwind CSS + shadcn/ui; TanStack Query for client data; charts with a lightweight library (e.g. Recharts or lightweight-charts).
- Solana wallet adapter / Wallet Standard for sign-in message signing only.
- `/api/*` rewritten to the VPS so the browser sees one origin.

### 4.3.3 Data & Infrastructure
- PostgreSQL (Docker, on the VPS) — snapshots, scores, users, alerts.
- Redis — queues, rate-limit buckets, credit counters, nonces, short-lived caches.
- Caddy — TLS termination on the VPS (Telegram webhook requires HTTPS).
- External: CoinGecko Pro API (Analyst), Solana RPC (Helius), Jupiter API, Telegram Bot API, Anthropic API, Resend (email).

## 4.4 High-Level Request Flow — "Analyze a token"

1. Browser posts `POST /api/v1/tokens/analyze { mint }` (Vercel rewrites to VPS).
2. API validates the base58 mint, applies rate limits, checks cache (fresh analysis < 60 s returns immediately).
3. API enqueues `analyze-token` (priority 1) and waits up to 12 s for completion (or returns `202` with a poll URL).
4. Worker fetches token info, pools, candles, trades, holders, RPC mint security and a Jupiter quote via DG-DATA; persists snapshots.
5. DG-INTEL computes scores, flags, overrides and thesis; persists `token_scores`.
6. API returns the analysis with sources, timestamps, confidence and missing-data lists.

---

# 5. DG-DATA — Market Data Engine

## 5.1 Overview
DG-DATA is the only module that talks to external market/chain providers. It outputs **normalized observations** with source, observation time, ingestion time and status (`observed`, `estimated`, `missing`, `stale`, `expired`). Full provider facts: DECISIONS_AND_AUDIT §3.

## 5.2 Sources

| **Source** | **Used for** |
| --- | --- |
| CoinGecko onchain token info | Mint/freeze authority, honeypot, holders count/distribution, GT Score, launchpad details, metadata |
| CoinGecko pools (single, multi, token pools) | Price, price change windows, volume, buy/sell volume, transactions, buyers/sellers, reserve, pool age, locked liquidity |
| CoinGecko OHLCV | 5-minute candles (structure, volatility) |
| CoinGecko trades | Large-sell detection |
| CoinGecko top holders + holders chart | Concentration, holder growth |
| CoinGecko Megafilter / new / trending pools | Discovery candidates |
| CoinGecko WebSocket (optional, flagged) | Tier-1 live price |
| Solana RPC | Authoritative mint/freeze authority, Token-2022 extensions, wallet holdings |
| Jupiter quote API | Exit quotes for position sizes |

## 5.3 Functional Requirements (summary)

- **FR-DATA-01** All provider responses are Zod-validated at the boundary; failures become `missing` values plus a provider-error record, never crashes.
- **FR-DATA-02** All provider calls pass through a per-provider rate limiter and, for CoinGecko, a daily credit governor with a degradation ladder.
- **FR-DATA-03** Snapshots persist source, `observed_at`, `ingested_at`, `is_simulated`.
- **FR-DATA-04** RPC authority values override CoinGecko values; disagreements are logged.
- **FR-DATA-05** `DATA_MODE=replay` swaps all providers for recorded fixtures without code changes elsewhere.
- **FR-DATA-06** A recorder captures real provider responses (keys stripped) for fixtures and demos.

Full FR text and acceptance criteria: TDD §5.2.

---

# 6. DG-INTEL — Intelligence Engine

## 6.1 Overview
DG-INTEL turns observations into three independent scores, risk flags, overrides and a trading thesis. It is pure, deterministic and versioned (`2026.12-v1`). The binding specification is **SCORING_METHODOLOGY.md**; this section summarises product behaviour.

## 6.2 Scores

| **Score** | **Question it answers** | **Factors (weight)** |
| --- | --- | --- |
| Entry (0–100) | Is the observable setup worth investigating now? | Price momentum (25), Volume confirmation (20), Liquidity health (20), Market structure (15), Holder behavior (10), Volatility suitability (10) |
| Safety (0–100, higher = fewer risk signals) | Does the token's structure or behaviour show danger? | Authority & token security (25), Holder concentration (20), Liquidity integrity (25), Trading behavior (15), Pool characteristics (15) |
| Exitability (0–100, per position size) | Could this USD amount be sold now without a large loss? | Execution cost from live quote (60), Volume support (20), Liquidity trend (20) |

## 6.3 Product rules
- Each score shows: number, plain label, confidence (high/medium/low), coverage, factor bars, inputs with sources and timestamps, overrides applied, methodology version.
- **Critical flags** (e.g. active mint/freeze authority, honeypot, permanent delegate, liquidity < $5k, liquidity collapse, dominant holder) cap Safety at 24 and Entry at 44, block setups and hide the token from default feeds.
- Allowlisted regulated issuers (e.g. USDC) show an informational note instead of a critical flag.
- Missing inputs lower coverage and confidence; below 50 % coverage the score shows "Not enough data".
- Exitability uses a live Jupiter quote when possible; otherwise an AMM estimate labelled "Estimated — no live quote".
- The GeckoTerminal Score is displayed beside DegenGuard's scores as an independent CoinGecko reference, not blended in.

## 6.4 Trading Setup (thesis)
Generated only when Entry ≥ 65, Safety ≥ 45, no critical flag and Entry confidence ≥ medium. Contains rationale, entry zone, confirmations, invalidations, reference levels (never "targets"), expiry (24 h), data references and version. States: `ACTIVE`, `CONFIRMED`, `WEAKENING`, `INVALIDATED`, `EXPIRED`, `BLOCKED`, `NO_SETUP`.

## 6.5 Functional Requirements (summary)
FR-INTEL-01…12 (TDD §5.3): factor computation, coverage/confidence, overrides, allowlist, exitability methods and caching, thesis generation, score history, version stamping, deterministic recomputation, and plain-language labels.

---

# 7. DG-DISCOVER — Discovery Engine

## 7.1 Overview
One shared pipeline feeds three experiences: **curated feed**, **screener**, and **AI insights**. Discovery never fully analyzes every Solana token; it uses CoinGecko's server-side filtering first, then staged local screening.

```
Megafilter / new_pools / trending_pools (CoinGecko)
        → Candidate upsert (DISCOVERED)
        → Eligibility screen (liquidity, volume, age, honeypot) → REJECTED | QUALIFIED
        → Full analysis (DG-INTEL) → ANALYZED
        → Publish rules (scores computed, confidence ≥ medium) → PUBLISHED
        → Expiry (no longer meets filters for 6 h) → EXPIRED (may re-enter later)
```

Manual analysis (Journey B) is independent of this lifecycle.

## 7.2 Curated feed
- Tabs: All · Emerging (pool < 72 h) · Momentum (Entry ≥ 65) · Liquidity growth (liquidity +20 % in 6 h) · Established (pool > 30 d, liquidity > $1M).
- Sort: Entry, Safety, Liquidity, Volume growth, Recently discovered.
- Default filter: **Hide critical risks = on**. Turning it off shows a red banner on affected rows.
- Each row: symbol, three score chips with labels, liquidity, 24 h volume, pool age, top flag, "data as of".
- A high-Entry/low-Safety token is shown with an explicit trade-off label ("Strong momentum · High risk") and never in a "Top picks" position.

## 7.3 Screener
Same query engine with all filters exposed: min liquidity, min volume 24 h, pool age range, min Entry, min Safety, exclude critical, liquidity stability (6 h drawdown ≤ X %), positive volume trend, launchpad status. Signed-in users save presets (P1) and may enable "notify me when a new token matches" (P2).

## 7.4 AI insights
- Token-specific insight cards on token pages (P0).
- One market-wide summary of published candidates, refreshed at most hourly (P2, stretch).

## 7.5 Functional Requirements (summary)
FR-DISC-01…08 (TDD §5.4).

---

# 8. DG-WATCH — Watchlists, Positions & Wallets

## 8.1 Watchlists
- Every signed-in user has a default watchlist; up to 5 watchlists, 50 tokens each (hackathon caps).
- Adding a token creates a default `SAFETY_RISK` alert (min severity `high`) unless the user opts out.

## 8.2 Manual positions (P1)
- Fields: token, entry price (USD), quantity, optional purchase date, optional note.
- Derived: current value, unrealized PnL (only with entry price), exitability for the position size.
- Position tokens enter monitoring Tier 1.

## 8.3 Wallet holdings (P1)
- Only wallets proven by signature (sign-in or link) can be read — DegenGuard does not track arbitrary third-party wallets.
- Lists SPL / Token-2022 holdings with USD value where priceable.
- Importing a holding creates a position with quantity from chain and `entry_price = null` ("Entry price unknown — add it to see PnL").

## 8.4 Functional Requirements (summary)
FR-WATCH-01…08 (TDD §5.5).

---

# 9. DG-ALERT — Monitoring & Alert Engine

## 9.1 Overview
The binding specification is **MONITORING_ENGINE.md**. DG-ALERT schedules refreshes by tier, evaluates system risk rules and user alert definitions, creates deduplicated alert events, and delivers them.

## 9.2 Monitoring tiers

| **Tier** | **Members** | **Pool refresh** |
| --- | --- | --- |
| T1 (≤ 10 tokens) | Open positions, tokens with recent high/critical events, demo scenario tokens | 30 s |
| T2 (≤ 40) | Watchlisted / alerted tokens | 2 min |
| T3 (≤ 30) | Published discovery tokens | 10 min |
| T4 | Other candidates | discovery sweeps only |

The UI states the actual refresh interval ("Updated every 30 s from CoinGecko"). DegenGuard never claims tick-level or real-time monitoring.

## 9.3 Alert categories
System risk events (token-level, fanned out to watchers): fast/slow liquidity drop, liquidity floor, sell-pressure spike, price crash, large holder exit, large sell, authority change, new critical flag, safety drop, stale data.
User alerts: price above/below/change, liquidity below/change, volume above, entry zone (with confirmations), target/stop hit, score threshold, safety risk subscription, thesis state.

## 9.4 Alert quality rules
- Edge-triggered with re-arm hysteresis; cooldowns (default 30 min); escalation bypasses cooldown.
- High/critical liquidity and price rules require a confirmation re-fetch.
- Missing or stale data never fires an alert.
- Lifecycle: `OPEN → ACKNOWLEDGED → RESOLVED | SUPERSEDED | EXPIRED`.
- Every event carries evidence, severity, plain summary, suggested action (never a trade instruction), source and detection timestamps.
- Language never asserts a rug pull; it describes observed conditions.

## 9.5 Functional Requirements (summary)
FR-ALERT-01…14 (TDD §5.6).

---

# 10. Communication (Web + Telegram)

## 10.1 Channels
- **In-app notifications** — notification centre with unread badge; polled every 15 s.
- **Telegram** — private bot chat; primary push channel.
- **Email** — sign-in codes only in v1.0 (no alert emails).

## 10.2 Telegram bot
- Linking via single-use deep link (`/start <token>`, 10-min TTL) or automatically when signing in with Telegram.
- Commands: `/start`, `/watch <mint>`, `/analyze <mint>`, `/alerts`, `/settings`, `/stop`, `/help`.
- Defaults: `critical` + `high` delivered; `warning` opt-in; `info` web-only.
- Messages are beginner-readable: what changed, why it matters for the user's size, what they can do, data source and times, link. Simulated events prefixed `[SIMULATION]`.

## 10.3 Functional Requirements (summary)
FR-COMM-01…08 (TDD §5.7).

---

# 11. DG-AI — Explanation Layer

## 11.1 Role
Claude explains; it never decides. Inputs are only structured, timestamped evidence produced by DG-INTEL and DG-ALERT. Outputs separate **observed facts** from **interpretation** and state uncertainty where data is missing or stale.

## 11.2 Capabilities

| **Capability** | **Priority** | **Model (provisional)** |
| --- | --- | --- |
| Explain an alert event in plain language | P0 | `claude-haiku-5-5` |
| Explain a token's scores and main risks ("What should I know?") | P0 | `claude-haiku-5-5` |
| Explain a score change ("Why did Safety drop?") | P1 | `claude-haiku-5-5` |
| "Ask about this token" — bounded Q&A over current evidence (e.g. "Can liquidity support $2,000?") | P1 | `claude-sonnet-5-5` |
| Market-wide summary of published candidates | P2 | `claude-sonnet-5-5` |

## 11.3 Guardrails
- Structured output schema; every number in the answer must reference an evidence key; a post-check rejects answers containing numbers not present in the evidence.
- No recommendations to buy/sell; may describe conditions and what the user could check.
- Rate limits and daily token budgets per user and globally; feature flag to disable AI entirely.
- Model ID, prompt version and evidence hash stored with each output.
- AI is never on the critical path of alert detection or delivery.

## 11.4 Functional Requirements (summary)
FR-AI-01…08 (TDD §5.8).

---

# 12. Accounts & Sign-in

## 12.1 Sign-in methods (confirmed)

| **Method** | **Flow** | **Notes** |
| --- | --- | --- |
| Email | 6-digit code / magic link via Resend; 10-min TTL | No passwords. |
| Solana wallet | Sign-In With Solana message (domain, nonce, issued-at, 10-min expiry); ed25519 verification | No transactions; message only. Wallet becomes a readable holding source. |
| Telegram | Telegram Login Widget; hash verified with bot token; auth_date ≤ 24 h | Also links the bot chat. |

- One user can link multiple identities; any linked identity signs into the same account.
- Guests can analyze tokens and browse discovery; watchlists, alerts, positions and AI Q&A require sign-in.
- Sessions: opaque, HttpOnly cookie, 30-day rolling expiry, revocable.

## 12.2 Functional Requirements (summary)
FR-AUTH-01…10 (TDD §5.1).

---

# 13. Admin & Demo Console

## 13.1 Purpose
A small, role-gated area for the operator: health, credits, latency, dead letters and replay control. It exists to run a stable demo and to debug — not a full back office.

## 13.2 Capabilities
- **System status**: provider health, CoinGecko credits used today vs budget, governor mode, queue depths, dead-letter count, last successful refresh per tier.
- **Latency panel**: source, processing and delivery latency percentiles.
- **Replay console**: list scenarios, start/stop, speed, target user for Telegram delivery; simulation clearly labelled.
- **Operational settings** (CFG): daily credit budget, tier caps, WebSocket flag, AI enabled flag, Telegram warning-level default.

## 13.3 Functional Requirements (summary)
FR-ADMIN-01…06, FR-CFG-01…04 (TDD §5.9–5.10).

---

# 14. Data Model

Logical model; full Prisma schema in `DATABASE_SCHEMA.md` (to be generated from TDD §8). All primary keys are UUIDv7; timestamps `timestamptz` in UTC; money and quantities `Decimal`.

## 14.1 Core Entities

| **Table** | **Key Columns** | **Notes** |
| --- | --- | --- |
| users | id, display_name, role (user│admin), created_at, last_seen_at | No required email. |
| auth_identities | id, user_id, provider (email│wallet│telegram), subject (email│pubkey│telegram_id), verified_at, metadata | Unique (provider, subject). |
| sessions | id, user_id, token_hash, expires_at, revoked_at, ip, user_agent | Opaque session cookie. |
| user_settings | user_id, default_exit_size_usd, telegram_min_severity, hide_critical_default, timezone | |
| telegram_connections | user_id, chat_id, username, status (ACTIVE│PAUSED│BLOCKED), linked_at | Unique chat_id. |
| tokens | id, mint, symbol, name, decimals, program (spl│token2022), is_simulated, first_seen_at | Unique mint. |
| pools | id, address, token_id, dex_id, dex_type, quote_mint, created_at_onchain | Unique address. |
| pool_snapshots | id, pool_id, observed_at, ingested_at, price_usd, reserve_usd, volume_json, txns_json, price_change_json, locked_liquidity_pct, source, is_simulated | High volume; retention 14 d. |
| token_snapshots | id, token_id, observed_at, liquidity_usd_total, fdv_usd, market_cap_usd, holder_count, distribution_json, gt_score, gt_details_json, launchpad_json, is_simulated | |
| token_security_snapshots | id, token_id, observed_at, mint_authority, freeze_authority, is_honeypot, extensions_json, source | RPC vs CoinGecko recorded. |
| ohlcv_candles | pool_id, timeframe, ts, o, h, l, c, v | PK (pool_id, timeframe, ts). |
| holder_snapshots | id, token_id, observed_at, holders_json (top ≤40) | |
| exit_quotes | id, token_id, size_usd, method, loss_pct, out_usd, observed_at, raw_ref | 60 s cache mirror. |
| token_scores | id, token_id, kind, value, status, confidence, coverage, label, flags[], overrides_json, position_size_usd, scoring_version, inputs_hash, as_of, is_simulated | Historical; never updated in place. |
| score_components | id, token_score_id, factor_code, weight, value, contribution, coverage, inputs_json | |
| trading_theses | id, token_id, state, entry_zone_json, confirmations_json, invalidations_json, reference_levels_json, rationale_json, scoring_version, expires_at, created_at | |
| risk_events | id, token_id, rule_code, severity, state, evidence_json, first_detected_at, last_updated_at, resolved_at, is_simulated | Token-level. |
| market_insights | id, subject_type (token│alert_event│market), subject_id, model, prompt_version, evidence_hash, body_json, created_at | AI outputs. |
| discovery_candidates | id, token_id, pool_id, state, source, reasons_json, discovered_at, state_changed_at | Lifecycle §7.1. |
| screening_presets | id, user_id, name, filters_json, notify_on_match | |
| watchlists / watchlist_tokens | id, user_id, name / watchlist_id, token_id, added_at | |
| positions | id, user_id, token_id, source (manual│wallet), wallet_pubkey, entry_price_usd, quantity, opened_at, status | Independent of wallet connection. |
| alerts | id, user_id, token_id, position_id, type, params_json, mode, cooldown_minutes, channels[], status, armed, epoch, last_value, last_evaluated_at | Definitions + evaluation state. |
| alert_events | id, user_id, alert_id, risk_event_id, token_id, severity, state, title, plain_summary, evidence_json, suggested_action, dedup_key (unique), source_observed_at, detected_at, is_simulated | |
| notifications | id, user_id, alert_event_id, read_at, created_at | In-app. |
| notification_logs | id, alert_event_id, channel, attempt, status, http_status, error, latency_ms, created_at | |
| api_usage_daily | date, provider, calls, credits, errors, rate_limited | Credit governor history. |
| signal_outcomes | id, token_score_id, horizon (1h│6h│24h), return_pct, max_drawdown_pct, liquidity_change_pct, evaluated_at | Live data only. |
| replay_runs | id, scenario, started_by, started_at, ended_at, speed, status | |
| audit_events | id, actor_user_id, action, target_type, target_id, payload_hash, created_at | Append-only. |

## 14.2 Indexes & Performance
- Unique: tokens.mint, pools.address, auth_identities(provider, subject), alert_events.dedup_key, telegram_connections.chat_id.
- Time-series: (pool_id, observed_at DESC), (token_id, observed_at DESC), (token_id, kind, as_of DESC) on token_scores.
- Worker lookups: alerts(token_id) WHERE status='ACTIVE'; risk_events(token_id, rule_code) WHERE state<>'RESOLVED'; discovery_candidates(state, state_changed_at).
- BRIN on snapshot `observed_at` columns.

## 14.3 Data Retention
- Raw pool/token snapshots: 14 days; 5-minute rollups: 90 days.
- Scores, theses, risk events, alert events, notification logs: retained.
- Sessions: deleted 7 days after expiry. Nonces/link tokens: Redis TTL only.
- Simulated rows: purgeable per replay run.

---

# 15. API Surface (v1)

All endpoints under `/api/v1`, JSON, session-cookie auth unless noted. Full contracts in TDD §6.

## 15.1 Authentication
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| POST | /auth/email/start | Send email sign-in code |
| POST | /auth/email/verify | Verify code, start session |
| POST | /auth/wallet/nonce | Issue SIWS nonce + message |
| POST | /auth/wallet/verify | Verify signature, start session / link |
| POST | /auth/telegram/verify | Verify Telegram Login Widget payload |
| POST | /auth/logout | End session |
| GET | /me | Current user, identities, settings |
| PATCH | /me/settings | Update settings |
| DELETE | /me/identities/{id} | Unlink identity (not the last one) |

## 15.2 Tokens & Intelligence
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| POST | /tokens/analyze | Analyze a mint (guest allowed) |
| GET | /tokens/{mint} | Latest analysis |
| GET | /tokens/{mint}/exitability?sizeUsd= | Exitability for a size |
| GET | /tokens/{mint}/history | Score history |
| GET | /tokens/{mint}/thesis | Current setup |
| GET | /tokens/{mint}/risk-events | Token risk events |

## 15.3 Discovery
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| GET | /discovery/feed | Curated feed |
| GET | /discovery/screener | Screener query |
| GET/POST/PATCH/DELETE | /discovery/presets | Saved presets |
| GET | /discovery/insights | Market insight (P2) |

## 15.4 Watchlists, Positions, Wallet
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| GET/POST | /watchlists | List / create |
| PATCH/DELETE | /watchlists/{id} | Rename / delete |
| POST | /watchlists/{id}/tokens | Add token |
| DELETE | /watchlists/{id}/tokens/{mint} | Remove token |
| GET/POST | /positions | List / create |
| GET/PATCH/DELETE | /positions/{id} | Read / update / close |
| GET | /wallet/holdings | Holdings of signed wallets |
| POST | /wallet/holdings/import | Create positions from holdings |

## 15.5 Alerts & Notifications
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| GET/POST | /alerts | List / create definitions |
| GET/PATCH/DELETE | /alerts/{id} | Read / update / delete |
| GET | /alerts/events | Alert event history |
| GET | /alerts/events/{id} | Event detail with evidence |
| POST | /alerts/events/{id}/ack | Acknowledge |
| GET | /notifications?since= | In-app notifications (poll) |
| POST | /notifications/read | Mark read |

## 15.6 Integrations
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| POST | /telegram/link | Create deep-link token |
| DELETE | /telegram/link | Unlink |
| POST | /telegram/webhook/{pathSecret} | Telegram updates (secret header) |

## 15.7 AI
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| POST | /ai/explain | Explain a token, alert event or score change |
| POST | /ai/ask | Bounded Q&A about a token |

## 15.8 System & Admin
| **Method** | **Path** | **Purpose** |
| --- | --- | --- |
| GET | /health | Liveness/readiness |
| GET | /system/status | Public freshness + degraded-mode banner data |
| GET | /admin/status | Full operator status |
| GET/PATCH | /admin/settings | Operational settings |
| GET | /admin/replay/scenarios | List scenarios |
| POST | /admin/replay/{scenario}/start · /admin/replay/{runId}/stop | Control replay |
| GET | /admin/dead-letters | Failed jobs |

---

# 16. Non-Functional Requirements

## 16.1 Performance
- Token analysis (cold): p95 ≤ 12 s end-to-end; warm cache: p95 ≤ 500 ms.
- Read endpoints p95 ≤ 300 ms; write endpoints p95 ≤ 600 ms (excluding upstream).
- Processing latency (snapshot ingested → alert event created): p95 ≤ 5 s.
- Delivery latency (event created → Telegram accepted): p95 ≤ 5 s when Telegram healthy.
- Web LCP ≤ 2.5 s on throttled 4G for home, token page, discover.

## 16.2 Availability & Reliability
- Hackathon target: demo environment healthy throughout judging (15–22 Dec); health checks + restart policies.
- All jobs idempotent; retries with exponential backoff and jitter; dead-letter after final attempt.
- Graceful degradation per MONITORING_ENGINE §16.
- Postgres daily backup to off-box storage.

## 16.3 Security
- TLS everywhere; HSTS on the web domain.
- Provider, Telegram, Anthropic, Resend and RPC keys server-side only; never in the repo (`.env.example` only), never in logs, never sent to the browser.
- HttpOnly, Secure, SameSite=Lax session cookie; Origin check on state-changing requests.
- SIWS nonces single-use, 10-min TTL; Telegram login hash and webhook secret verified; link tokens hashed at rest.
- Rate limits: analyze 10/min per user, 5/10 min per guest IP; AI 10/hour per user; auth 5/15 min per identifier.
- No private keys or seed phrases requested, accepted or stored — UI copy says so at wallet connect.
- Dependency audit in CI; secret scanning pre-commit (e.g. gitleaks).

## 16.4 Accessibility & Beginner UX
- WCAG 2.1 AA for core screens; colour never the only signal (labels + icons on scores and severities).
- Plain-language label and one-line summary on every score and alert; glossary tooltips for jargon.
- Position sizes in USD presets; numbers formatted with thousands separators and units.

## 16.5 Localization
- English (v1.0). Times shown in user's local timezone with UTC on hover.

## 16.6 Observability
- Structured logs with request/job IDs; metrics for latencies, provider errors, 429s, credits, queue depth, dead letters (MONITORING_ENGINE §15).

## 16.7 Compliance & Disclosure
- Persistent "Not financial advice. DegenGuard does not trade for you." footer and in Telegram `/help`.
- Terms and privacy page: what data is stored (identities, watchlists, alerts), no custody.
- Hackathon rules: no committed keys; no fabricated results — simulations always labelled.

---

# 17. Release Plan & Milestones

## 17.1 Hackathon trains (dates 2026, UTC)

| **Train** | **Date** | **Deliverable** | **Exit Criteria** |
| --- | --- | --- | --- |
| R0 — Specs | Tue 8 Dec | Decision register, scoring, monitoring, PRD, TDD | Docs committed |
| R1 — Foundation & Data | Wed 9 Dec | Monorepo, Compose, Prisma, Redis/BullMQ, DG-DATA clients, limiter, governor, verification script, recorder, `POST /tokens/analyze` (raw) | Address analyzed; snapshots persisted with timestamps; verification checklist done |
| R2 — Intelligence | Thu 10 Dec | DG-INTEL v1, RPC verification, Jupiter exitability, thesis, token page UI | Token page shows three scores, flags, freshness, size presets |
| R3 — Accounts & Monitoring | Fri 11 Dec | Auth (3 methods), watchlists, tiers, scheduler, risk rules, user alerts, dedup, alert history; Megafilter feed + screener | Watched token triggers deterministic alert |
| R4 — Telegram & Replay | Sat 12 Dec | Telegram link/delivery/retries/logs; replay engine + scenarios; manual positions | Replayed deterioration reaches Telegram |
| R5 — AI & UX | Sun 13 Dec | Claude explanations, token insights, Ask (P1); beginner UX pass; wallet holdings | Newcomer can complete Journeys B and E unaided |
| R6 — Hardening & Demo | Mon 14 Dec | Tests, failure drills, deploy, README, demo video; freeze 20:00 UTC | Judge runs from README; backup video recorded |
| R7 — Submit | Tue 15 Dec | Fixes only; submit by 18:00 UTC | Submitted |

## 17.2 Critical Path Dependencies
- CoinGecko hackathon API key (Analyst) — blocker for R1 live mode. Replay fixtures unblock UI work.
- Helius (RPC) and Jupiter API keys — blocker for R2 security/exitability (fallbacks exist).
- Telegram bot token (BotFather) + domain set for Login Widget — blocker for R3/R4.
- VPS with Docker and a hostname for TLS — blocker for R4 webhook.
- Anthropic API key — blocker for R5 only.
- Resend key + verified sender — blocker for email sign-in (wallet/Telegram sign-in unaffected).

## 17.3 Post-hackathon roadmap
Phase 1 core hardening → Phase 2 positions/wallet analytics → Phase 3 signal performance & calibration → Phase 4 personalized AI analyst → Phase 5 advanced anomaly detection → Phase 6 expansion (per handoff §17).

---

# 18. Risks & Mitigations

| **Risk** | **Likelihood** | **Impact** | **Mitigation** |
| --- | --- | --- | --- |
| Demo seen as fabricated results | Medium | Critical (disqualification) | Recorded real data; every simulation labelled in DB, UI, Telegram, README and voice-over. |
| CoinGecko credits exhausted | Medium | High | Credit governor, tier caps, replay mode for development, batched pool refresh. |
| Provider fields differ from docs | Medium | Medium | Day-1 verification script; Zod validation; missing-data handling. |
| False-positive alerts annoy users | High | Medium | Confirmation fetches, corroboration, hysteresis, cooldowns, digesting. |
| Missed deterioration (false negative) | Medium | High | T1 30 s refresh for positions; liquidity-floor rule; honest freshness copy. |
| Scores misread as advice or probabilities | Medium | High | Label copy, disclaimers, no "buy" language, methodology page. |
| AI invents numbers | Medium | High | Evidence-only inputs, structured output, numeric post-check, AI off the critical path. |
| Scope overrun in 7 days | High | High | P0 list, freeze date, replay-first demo, cut P2 first. |
| Telegram webhook/TLS setup issues | Medium | Medium | Long-polling fallback; Caddy auto-TLS; test on Day 4. |
| Eligibility (reused pre-Dec code) | Unknown | Critical | Owner question O-1; fresh repo; README states build dates. |
| Key leaks | Low | Critical | `.env` git-ignored, gitleaks, server-only usage, no keys in fixtures. |

> The existential risk for DegenGuard is not a competitor. It is becoming a signal bot. If any feature makes it easier to act on momentum while hiding risk, it is wrong — even if it demos well.

---

# 19. Success Metrics & KPIs

## 19.1 North-Star Metric
> Weekly users who acknowledge at least one alert (post-hackathon). During the hackathon: a complete, judge-runnable analyze → watch → warn → explain loop.

## 19.2 Input Metrics
- Tokens analyzed per active user per week.
- Watch conversion — analyses followed by "watch" within the session.
- Telegram link rate among signed-in users (target ≥ 50 %).
- Time to first insight — paste → scores rendered (p50 ≤ 6 s).

## 19.3 Output / Quality Metrics
- Alert precision on the outcome ledger (critical liquidity alerts followed by further decline).
- Median Telegram alerts per user per day (≤ 5).
- Acknowledgement rate of `high`/`critical` alerts.
- Share of score results with confidence `low` (target ≤ 20 % for watched tokens).

## 19.4 Health Metrics
- Source / processing / delivery latency p95 (§16.1).
- Provider error rate and 429 count per day.
- Credits used vs budget.
- Dead-letter jobs (target 0 unresolved at demo time).

## 19.5 Evaluation discipline
Scoring parameter changes create a new methodology version and are evaluated on recorded fixtures and the outcome ledger before release. No "win rate" marketing claims are made from hackathon-scale data.

---

# Appendix A. Glossary

| **Term** | **Definition** |
| --- | --- |
| Mint | A Solana token's address (its "contract address"). |
| Mint authority | The power to create new tokens. If active, supply can be inflated. |
| Freeze authority | The power to freeze holders' token accounts, which can stop them selling. |
| Token-2022 | Newer Solana token program with extensions (e.g. transfer fees, permanent delegate). |
| Permanent delegate | A Token-2022 extension letting one address move or burn anyone's tokens. |
| Liquidity (pool reserve) | Value held in a DEX pool that trades can draw from. |
| Price impact / loss on sale | How much worse the sale price is than the current price because of your trade size, plus fees. |
| Exitability | DegenGuard's score for how easily a given USD amount could be sold now. |
| Holder concentration | Share of supply held by the largest wallets (excluding pool accounts where known). |
| Bonding curve | Launchpad pricing before a token "graduates" to a regular DEX pool. |
| GeckoTerminal Score | CoinGecko's own token health score, shown as a reference. |
| Setup (thesis) | DegenGuard's recorded entry zone, confirmations and invalidations for a token. |
| Invalidation | A condition that, if it happens, means the setup no longer holds. |
| Tier | How often DegenGuard refreshes a token's data. |
| Simulation | A labelled replay in which recorded data is modified to demonstrate detection. |
| SIWS | Sign-In With Solana — proving wallet ownership by signing a message (no transaction). |

# Appendix B. Decision Log

| **#** | **Decision** | **Rationale** |
| --- | --- | --- |
| D1 | Modular monolith + workers, not microservices | 7-day build, one developer + Claude Code, shared types. |
| D2 | Node.js/TypeScript backend | Shared Zod types with Next.js; strong Solana and BullMQ ecosystem. |
| D3 | Three separate scores, never combined | Explainability; prevents momentum hiding risk. |
| D4 | Deterministic scoring and alerting; AI explains only | Reliability, auditability, hackathon "no fabricated results". |
| D5 | Polling primary, WebSocket optional | WS is beta, no SLA, billed per message. |
| D6 | Jupiter quotes for exitability; AMM estimate fallback | Position-size realism beats reserve ratios. |
| D7 | RPC authority verification overrides CoinGecko | Chain is ground truth; strengthens Solana integration. |
| D8 | Email + wallet + Telegram sign-in, wallet optional | Confirmed by owner; supports newcomers without wallets. |
| D9 | Vercel frontend + VPS backend with `/api` rewrite | Confirmed hosting; same-origin cookies, no CORS. |
| D10 | Replay with recorded data and labelled simulation | Stable demo without fabricating results. |
| D11 | Guest analysis allowed | Lowers newcomer friction; judges can try instantly. |
| D12 | Methodology parameters in versioned code, not admin-editable | Score history must be reproducible. |

# Appendix C. Open Questions

- **O-1** Will any pre-1-Dec code be reused? (Eligibility.) Assumed: no.
- **O-2** Domain for web/API? Assumed: `*.vercel.app` + free hostname for VPS.
- **O-3** Which track is entered? Assumed: consumer/newcomer-lens track.
- Should OV-4 (cap Safety at 64 when authority is unverified) remain? (SCORING_METHODOLOGY §5.2.)
- Should screener "notify on new match" ship (P2) if R5 finishes early?
