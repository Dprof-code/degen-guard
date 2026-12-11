# DegenGuard — Handoff Audit & Decision Register

**Status:** Living document. Supersedes nothing in `DEGENGUARD_HANDOFF.md`; it resolves, clarifies and records.
**Last updated:** 2026-12-08
**Owner:** Adedamola (product owner)

Legend used in all DegenGuard docs:

| Tag | Meaning |
|---|---|
| **[CONFIRMED]** | Agreed by the product owner. Do not change without approval. |
| **[VERIFIED]** | Checked against current external documentation on 2026-12-08 (source listed). Still re-check on Day 1 with the real API key. |
| **[PROVISIONAL]** | Design proposal or default chosen to keep work moving. May be changed by the implementer with a note in this file. |
| **[OWNER]** | Needs product-owner input. Work around it, do not invent an answer. |
| **[VERIFY-D1]** | Must be confirmed by a live call during Day 1 before code depends on it. |

---

## 1. Hackathon facts (drive every priority)

| Fact | Value | Tag |
|---|---|---|
| Event | CoinGecko API × Superteam Solana Hackathon, 1–15 Dec 2026 | VERIFIED (CoinGecko access form) |
| Submission deadline | **15 Dec 2026, 23:59 UTC** (= 16 Dec 00:59 Lagos) via Superteam Earn | VERIFIED |
| Internal target | Submit by **15 Dec 18:00 UTC**; feature freeze 14 Dec 20:00 UTC | PROVISIONAL |
| API access | Complimentary Analyst plan through 31 Dec 2026; REST + WebSocket, **no webhooks** | VERIFIED |
| Eligibility | Nigeria is not on CoinGecko's excluded-countries list (list can change without notice) | VERIFIED |
| Must use CoinGecko as a core part of the product | Yes | CONFIRMED (rules) |
| Must use Solana meaningfully | Onchain data, wallet connect, signing, payments, programs, Actions/Blinks | CONFIRMED (rules) |
| Existing projects | Only a new, clearly separate feature built from 1 Dec, described in README | CONFIRMED (rules) |
| Never commit API keys; leaked keys or fabricated results disqualify | Yes | CONFIRMED (rules) |

### Judging criteria → what each means for DegenGuard

| Criterion | Design consequence |
|---|---|
| Usefulness (would someone use it next week?) | Ship the core loop: analyze → watch → get a Telegram warning. Breadth is secondary. |
| CoinGecko data at work | Scores visibly built from CoinGecko onchain data; every number shows its CoinGecko source + timestamp. Use Analyst-exclusive endpoints (Megafilter, top holders, holders chart) where they add real value. Show GeckoTerminal Score as a reference beside our own scores. |
| Execution (works end to end; judge can run from README) | Hosted demo **and** `docker compose up` local run. A `DATA_MODE=replay` mode runs on recorded CoinGecko data so a judge without a key still sees the full loop. |
| Solana integration | Wallet sign-in (Sign-In With Solana), read-only wallet holdings, **onchain mint verification via Solana RPC** (mint/freeze authority, Token-2022 extensions), Jupiter quotes for exitability. |
| Design and demo | Clear 3-minute replayed-deterioration story (handoff §15). |
| **Track lens: could someone new to crypto use it without help?** | **New requirement, not in the handoff.** Plain-language labels, a one-line "what this means" under every score, tooltips for jargon (liquidity, slippage, mint authority), safe defaults (feed hides critical-risk tokens), position-size presets instead of raw token amounts, alerts written for beginners. See §5, D-19. |

---

## 2. Confirmed product decisions

All decisions in handoff §2 remain **[CONFIRMED]**. Added on 2026-12-08:

| # | Area | Decision |
|---|---|---|
| C-1 | Sign-in | Users can sign in with **email, Solana wallet signature, or Telegram**. One account can link all three. Wallet sign-in remains optional — email or Telegram users get full monitoring. |
| C-2 | LLM | **Claude (Anthropic API)** is the LLM provider. |
| C-3 | Hosting | **Web frontend on Vercel; backend (API, worker, Postgres, Redis) on a VPS.** |
| C-4 | Coding | Claude Code implements. These docs are its specification. |
| C-5 | Doc format | All plans/specs/handoffs stay in `.md`. |

---

## 3. Verified provider facts (2026-12-08)

All values must be re-confirmed with the real key on Day 1 (`GET /api/v3/key` returns the key's plan, rate limit and monthly credits).

### 3.1 CoinGecko (Pro base URL `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`)

| Endpoint | What we use it for | Notes | Tag |
|---|---|---|---|
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint authority, freeze authority, `is_honeypot`, holder count + distribution buckets, `gt_score` + `gt_score_details`, launchpad details, socials | Authorities are the strings `"yes"` (active) or `"no"` (revoked). `is_honeypot` was `"unknown"` for all four tokens tried; other values not yet seen **[VERIFY: honeypot]**. Holder data is **Beta**. Buckets on Solana: `top_10`, `11_20`, `21_40`, `rest` (parse dynamically). `gt_score_details`: pool, transaction, creation, info, holders. `launchpad_details` is absent for a token that never used a launchpad. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` and `/tokens/{address}/pools` | Price, FDV, market cap, token's pools | `last_trade_timestamp` (Unix seconds, as a string) is returned only with `include_inactive_source=true`, which we do not send yet. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/pools/{address}` | `reserve_in_usd`, `price_change_percentage` (m5…h24), buy/sell volume per window, transactions (buys/sells, buyers/sellers), `pool_created_at`, `locked_liquidity_percentage` | `buy_volume_usd` / `sell_volume_usd` / `net_buy_volume_usd` per window need `include_volume_breakdown=true`. `include_composition=true` returns the base/quote liquidity split. `transactions` has buys, sells, buyers, sellers, unique_traders. `locked_liquidity_percentage` is updated daily and was `null` on the sampled pool. The response has no data timestamp. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | Batch refresh of monitored pools | Max **50** addresses per call; 51 answers HTTP 400. Takes the same `include_volume_breakdown` and `include_composition` params as the single pool endpoint. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` | 5-minute candles for structure/volatility | Rows are `[time, o, h, l, c, v]`, newest first. With `include_empty_intervals=true` the 5-minute series has no gaps. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/pools/{pool}/trades` | Last 300 trades (large-sell detection) | Returns 300 trades with `kind` (buy/sell), `volume_in_usd`, `block_timestamp`. Anomalous trades are excluded by default and we keep it so; none were flagged on the sampled pool. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top holders with balances and % | Analyst+. Solana max 40 holders. **Liquidity pools appear as holders, labelled `LP`** (the address is the pool address), so concentration must exclude them. | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=7` | Holder-count trend | Analyst+. `days` = 7, 30, max. | VERIFIED |
| `GET /onchain/pools/megafilter` | Discovery feed + screener | Analyst+. `networks=solana`, `reserve_in_usd_min`, `h24_volume_usd_min`, `pool_created_hour_max` and `sort=h24_volume_usd_desc` work as named; 20 per page. `pool_created_hour_min` not exercised. `checks=no_honeypot` is not supported for Solana (docs). | VERIFIED (live, 8 Dec) |
| `GET /onchain/networks/solana/new_pools`, `/trending_pools` | Discovery candidates | `new_pools` covers the past 48 h; 20 per page. | VERIFIED |
| WebSocket `wss://stream.coingecko.com/v1` | Optional live price/trades for top tier | **Beta, no SLA.** Max 100 subscriptions per channel per socket. **0.1 credit per message received.** Channels include `OnchainSimpleTokenPrice` and `OnchainTrade`. | VERIFIED |
| Plan limits | Analyst list price: 500 calls/min, 500k credits/month; 1 call = 1 credit. All requests count toward rate limit, including 4xx/5xx, but only successful (200) requests use credits. | This key: **500 calls/min, 500,000 credits/month** (plan reported as `Other`). 1 credit per HTTP 200, including `/key`; a 400 cost nothing. All requests count toward the rate limit (docs). | VERIFIED (live, 8 Dec) |

### 3.2 Jupiter (exit quotes)

| Fact | Tag |
|---|---|
| `api.jup.ag` requires an `x-api-key`; free keys at portal.jup.ag. `lite-api.jup.ag` is being deprecated. | VERIFIED |
| `GET /swap/v1/quote` (Metis) works but Jupiter marks Metis as superseded by Swap V2. We only need quotes, never transactions. Use v1 `/quote`; evaluate a V2 quote-only path if v1 fails. | VERIFIED (live, 8 Dec): v1 answers with our key |
| Free-tier rate limit: documented as 1 request/s (60/min). Our key allowed 10 requests per 10 s, then HTTP 429 with `x-ratelimit-reset` (Unix seconds) and no `retry-after`. | VERIFIED (live, 8 Dec) |
| $100 and $2,000 sells of an SPL and a Token-2022 mint returned `outAmount`, `priceImpactPct` and `routePlan` in 170–490 ms. An untradable token returns HTTP 400 with `errorCode: TOKEN_NOT_TRADABLE`; a size larger than the routes can absorb returns HTTP 400 with `ROUTE_PLAN_DOES_NOT_CONSUME_ALL_THE_AMOUNT` (seen 9 Dec on a collapsed token) and is treated as no quote, not as a provider fault. The unit of `priceImpactPct` is not documented; scoring computes loss from `outAmount` and does not use it. | VERIFIED (live, 8 Dec) |

### 3.3 Solana RPC

Used for: `getAccountInfo` (jsonParsed) on the mint → authoritative mint/freeze authority, supply, decimals, owning program (SPL Token vs Token-2022) and Token-2022 extensions; wallet holdings (`getTokenAccountsByOwner`); SIWS signature verification is local (ed25519), no RPC needed.
Provider: **[PROVISIONAL]** Helius free tier (key server-side). Public mainnet RPC is too rate-limited for production.
**VERIFIED (live, 8 Dec):** `getAccountInfo` jsonParsed returns `data.program` (`spl-token` / `spl-token-2022`), authorities as an address or `null`, and `extensions[]` of `{extension, state}`; an unset transfer hook has `programId: null`. Free-plan limit is 10 requests/s (Helius docs).

---

## 4. Contradictions found in the handoff and their resolution

| # | Contradiction / gap | Resolution | Tag |
|---|---|---|---|
| A-1 | Exitability is **must-ship** and position-size-aware, but manual positions are "stage carefully". | Exitability takes a **hypothetical position size** on the token page (presets $100 / $500 / $2,000 + custom; default $500). When a manual position exists, its size is used. Positions are not required for exitability. | PROVISIONAL |
| A-2 | Severe-priority list says "2. Manual token monitoring" while "Manual position tracking" is staged. | They are different things. *Manual token monitoring* = watchlist a pasted address (must ship). *Position tracking* = entry price + quantity (staged, but cheap; build on Day 3 if stable). | PROVISIONAL |
| A-3 | §4 says all three discovery experiences are required; §13 says at least one. | Product direction keeps all three. MVP ships the **curated feed and the screener as the same Megafilter-backed query** (screener = feed with filters exposed; nearly free). Token-specific AI insights ship; market-wide AI report is stretch. | PROVISIONAL |
| A-4 | Five-day plan vs. actual calendar (7 days left, today is docs day). | Re-dated plan in §7. | PROVISIONAL |
| A-5 | "Use streaming where supported." CoinGecko WebSocket is beta, no SLA, and billed per message. | **Polling is the primary path.** WebSocket is an optional enhancement for Tier-1 price only, behind a feature flag with a credit cap. Monitoring must work with WS off. | PROVISIONAL |
| A-6 | Exitability must use "pool depth", but CoinGecko provides reserves, not depth curves. | Primary method: **Jupiter sell quote** for the exact size. Fallback: constant-product estimate from quote-side reserve, labelled *Estimated*, lower confidence, further reduced for concentrated-liquidity pools. | PROVISIONAL |
| A-7 | Liquidity-change indicators need liquidity history; CoinGecko pool endpoints return current reserve only. | We build liquidity history from **our own snapshots**. Newly analyzed tokens show "trend data builds over the next 15 min" and have lower confidence. | PROVISIONAL |
| A-8 | Entry "holder behavior" and Safety "holder concentration" (and Entry momentum vs Safety trading behavior) could double-count. | Explicit split: Entry uses **flows and growth** (holder growth, buyer/seller balance, momentum); Safety uses **structure and anomalies** (concentration, abnormal selling, large sells). The same raw input may feed both scores only with a different role; scores are never summed. See SCORING_METHODOLOGY §3. | PROVISIONAL |
| A-9 | Mint/freeze authority = critical risk, but legitimate stablecoins (USDC, USDT, PYUSD) keep both (PYUSD also has a permanent delegate). | Curated **issuer allowlist** downgrades those to an informational note with an explanation. | PROVISIONAL |
| A-10 | Top-holder concentration is distorted by pool vaults, burn addresses, CEX wallets. | Exclude known pool addresses (we know the token's pools) and burn addresses; show the provider `label`. If only bucket percentages are available, use them as-is and label "includes pool accounts". | PROVISIONAL |
| A-11 | "Do not invent or hardcode live market data" vs. a replayed deterioration demo; hackathon disqualifies **fabricated results**. | Replay uses **recorded real CoinGecko responses**. Any synthetic deterioration is a clearly labelled **SIMULATION** (`is_simulated` flag on every row; UI watermark; Telegram prefix `[SIMULATION]`); simulated data never enters live feeds or the outcome ledger. Say so in the demo voice-over and README. | PROVISIONAL (strongly recommended) |
| A-12 | Monorepo lists a separate `apps/telegram-bot`. Webhooks need a public HTTPS endpoint that already exists on the API. | Telegram webhook handler lives in `apps/api`; sending happens in `apps/worker`. No separate bot process for the MVP. | PROVISIONAL |
| A-13 | Telegram as a sign-in method means some users have no email. | Account model uses an **auth identities** table (provider = email / wallet / telegram). Users table has no required email. (DATABASE_SCHEMA.md.) | PROVISIONAL |
| A-14 | Vercel (web) + VPS (API) = cross-site cookies and CORS. | Next.js **rewrites `/api/*` to the VPS** so the browser sees one origin; session cookie is first-party, `HttpOnly`, `Secure`, `SameSite=Lax`. In-app alerts use short polling (15 s) in the MVP, not SSE through the proxy. | PROVISIONAL |
| A-15 | Handoff never mentions disclaimers; scores could read as advice. | Persistent "Not financial advice. DegenGuard does not trade for you." footer; terminology uses **"Setup"** never "Buy signal". | PROVISIONAL |
| A-16 | Credits are shared between development and production use of one key. | Develop against recorded fixtures (`DATA_MODE=replay`) wherever possible; a **credit governor** enforces a daily budget (MONITORING_ENGINE §3). | PROVISIONAL |

---

## 5. Missing decisions

### 5.1 Resolved with provisional defaults (implementer may proceed)

| # | Decision | Default |
|---|---|---|
| D-1 | Email sign-in style | Passwordless magic link / 6-digit code via **Resend**. |
| D-2 | Wallet sign-in protocol | Sign-In With Solana message (domain, nonce, issued-at, expiry 10 min), verified server-side with ed25519. Nonce single-use, stored in Redis. |
| D-3 | Telegram sign-in | Telegram Login Widget, hash verified with bot token per Telegram spec; also deep-link linking for existing accounts. |
| D-4 | Claude models | `claude-haiku-5-5` for alert explanations and short token insights; `claude-sonnet-5-5` for the interactive "Ask about this token" analyst. Model ID stored with every AI output. |
| D-5 | Solana RPC | Helius free tier. |
| D-6 | Default exitability size | $500; presets $100 / $500 / $2,000. |
| D-7 | Quote currency for exit quotes | Sell token → USDC. If no route, try token → SOL and convert. |
| D-8 | Scoring version | `2026.12-v1` (SCORING_METHODOLOGY §9). |
| D-9 | Telegram delivery defaults | Critical + High alerts on by default; Warning opt-in; Info web-only. |
| D-10 | Monitored-token caps (credit-driven) | Tier 1 ≤ 10 tokens, Tier 2 ≤ 40, Tier 3 ≤ 30 (MONITORING_ENGINE §4). |
| D-11 | Snapshot retention | Raw snapshots 14 days; 5-min rollups 90 days; scores and alert events kept. |
| D-12 | Deployment of backend | Docker Compose on the VPS: `api`, `worker`, `postgres`, `redis`, `caddy` (TLS). |
| D-13 | Telegram transport | Webhook with `secret_token`; long-polling fallback for local dev. |
| D-14 | Beginner UX | Plain-language score labels and per-score one-liners (SCORING_METHODOLOGY §8); glossary tooltips; feed defaults to "Hide critical risks". |
| D-15 | Analytics language | All times shown in the user's local time with UTC on hover; stored in UTC. |

### 5.2 Needs product-owner input **[OWNER]**

| # | Question | Why it matters | Assumed until answered |
|---|---|---|---|
| O-1 | Will **any** code, schema or UI be reused from work started before 1 Dec 2026 (e.g. the earlier memecoin alert system)? | Rule: existing projects may only enter with a new, clearly separate feature built from 1 Dec, described in the README. Reuse without disclosure risks disqualification. | Fresh repository, first commit 8 Dec 2026; nothing reused. |
| O-2 | Do you have (or will you buy) a **domain**? | Telegram Login Widget needs a domain registered with BotFather; the VPS needs a hostname for TLS (Telegram webhooks require HTTPS). | Web on `*.vercel.app`; API on a free DNS name for the VPS (e.g. a DuckDNS/sslip.io hostname) with Caddy auto-TLS. |
| O-3 | Which hackathon **track** are you entering? | Affects demo emphasis only. | A consumer-facing track whose lens is "usable by someone new to crypto". |
| O-4 | **Answered 9 Dec [CONFIRMED]:** the issuer allowlist also covers a Token-2022 permanent delegate. | Without it PYUSD would score Exitability 0. | Listed issuers get `ISSUER_CONTROLS` (info); every other token keeps `PERMANENT_DELEGATE` (critical). Its S1 sub-score for listed issuers is 60, like the authorities **[PROVISIONAL]**. No scoring code exists yet, so the methodology stays `2026.12-v1`. |
| O-5 | **Answered 9 Dec [CONFIRMED]:** Entry confidence is limited to `medium` until there is liquidity history. | The §6.2 formula alone gave a first analysis `high`, against the sentence beneath it. | Applied when the 1 h liquidity change is missing: confidence value at most 0.79 **[PROVISIONAL]**. No score has been stored, so the version stays `2026.12-v1`. |
| O-6 | **Answered 9 Dec [CONFIRMED]:** a large 24 h price fall raises a `high` flag, `PRICE_COLLAPSE`, so OV-5 caps Safety at 54. | A recorded token down 95 % in a day scored Safety 89 with no flag. | The threshold, a fall of 70 % or more, is **[PROVISIONAL]**. No score has been stored, so the version stays `2026.12-v1`. |

### 5.3 Decided during Task 1.1 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-16 | A workspace package is created only when it has code. Task 1.1 creates `packages/shared` only, not the other packages and apps its task block lists. |
| D-17 | `RiskEventState` follows TDD §8 (`clear, candidate, active, resolved`). MONITORING §7 returns a resolved rule to `clear`; reconcile before the `risk_events` model is written. |
| D-18 | The daily credit budget is only the runtime setting `cg.daily_credit_budget` (TDD §4.2). There is no `CG_DAILY_CREDIT_BUDGET` environment variable. |
| D-20 | `.env.example` carries localhost defaults for `DATABASE_URL` and `REDIS_URL` so replay mode runs as copied. `compose.local.yml` must match them. It also lists the `NEXT_PUBLIC_*` names from TDD §3.5. |
| D-21 | Env validation requires `COINGECKO_API_KEY` when `DATA_MODE=live`, and both webhook secrets when a bot token is set with `TELEGRAM_MODE=webhook` (default `polling`). `SESSION_SECRET` stays optional until sign-in is built. |
| D-22 | gitleaks uses its default rules plus rules for CoinGecko keys and API keys in URL query strings. |
| D-23 | Local compose publishes Postgres on host port **5440** and Redis on **6390**, to avoid clashing with other local instances. `.env.example` matches. |
| D-24 | Production compose reads the root `.env` (`docker compose --env-file .env -f infrastructure/docker/compose.yml …`) and needs `POSTGRES_PASSWORD` (hex, because it goes into a URL) and `API_HOST`. |
| D-25 | The Dockerfiles expect packages `@degenguard/api` and `@degenguard/worker` with `dist/index.js`, a worker `dist/healthcheck.js`, and `"files": ["dist"]` in every deployed package. The images cannot be built from the repo until Task 1.4 adds those apps. |

### 5.4 Decided during Task 1.3 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-26 | Prisma is pinned to **7.10.1**. npm's `latest` tag was an 8.0 release candidate that needs a newer Node 22 than the one in use. |
| D-27 | Additions beyond PRD §14: `provider_errors` columns; `quote_liquidity_usd`; `holder_count_series_json`; `audit_events.payload_json`; provenance columns on `tokens`, `pools` and candles. `is_honeypot` is a nullable boolean (null = unknown). |
| D-28 | `pnpm db:migrate` runs `prisma migrate deploy`. The seed only inserts missing settings. `pnpm test:db` needs local Postgres and is not part of `pnpm test`. |

### 5.5 Decided during Task 1.4 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-29 | Governor modes are named `normal`, `slow`, `restricted`, `reduced` (the four rows of MONITORING §3.2). `/system/status` reports `degraded` for any mode but `normal`, and `tierIntervals` as `{ t1, t2, t3 }` seconds. |
| D-30 | `/health` returns 200 when database and Redis respond, else 503. A stale worker does not fail it; the worker has its own check on the `degenguard:worker:heartbeat` key. |
| D-31 | Request ids are server-generated UUIDs. Other unreadable requests (bad JSON, too large) answer `ERR_VALIDATION`. Rate limits are opt-in per route. |
| D-32 | The API trusts one proxy hop (Caddy) in production. **Open:** behind the Vercel rewrite the address seen is Vercel's, so per-IP limits need the real client address before launch. |

### 5.6 Decided during Task 1.5 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-33 | The rate limiter allows a burst of 10 % of the rate and refills at the remaining 90 %, so no 60-second window exceeds the limit. A request waits at most 30 s for a token. |
| D-34 | CoinGecko schemas come from the published OpenAPI spec and are unconfirmed until Task 1.6. An unreadable field becomes missing and is logged; a list row that cannot be identified is dropped. A 404 is not logged as a provider error. |
| D-35 | Every HTTP 200 counts as 1 credit, including `/key` (confirm in Task 1.6). 70 % and 85 % start the next ladder step; above 95 % pauses Tier 2, Tier 3 and discovery. The client does not stop at 100 %; callers decide when to answer `ERR_DATA_BUDGET_EXHAUSTED`. |
| D-36 | The worker copies usage counters to `api_usage_daily` at start, hourly and at shutdown, with a plain timer rather than a queue job. |

### 5.7 Decided during Task 1.6 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-37 | Scripts live in `scripts/` (the TDD layout said `infrastructure/scripts/`). Saved provider samples are trimmed, and token names, descriptions and links are replaced: new tokens can carry spam or name real people. |

### 5.8 Decided during Task 1.7 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-38 | App limits are 80 % of the free tiers with bursts of 2: Jupiter 48/min, Solana RPC 480/min, shared through Redis. |
| D-39 | The Jupiter client and the 60 s quote cache live in `packages/market-data`. The cache is per process; a missing quote is not cached; sizes above $25,000 are cached under their own size. |
| D-40 | Token-2022: `transferFeeBps` is the higher of the current and scheduled fee. A transfer hook with no program, or a permanent delegate with no address, counts as absent. An extension we cannot read makes the whole mint check unavailable, never "absent". |

### 5.9 Decided during Task 1.8 **[PROVISIONAL]**

| # | Decision |
|---|---|
| D-41 | The primary pool must have the analyzed token as its base side (otherwise price changes and buy/sell counts are inverted). No eligible pool → `ERR_TOKEN_NOT_SUPPORTED`. |
| D-42 | DEX type from `dex_id`: `raydium`, `pumpswap` → cpmm; `raydium-clmm`, `orca` → clmm; `meteora` → dlmm; `pump-fun`, `meteora-dbc` → bonding_curve; anything else unknown. Not verified against the DEXes. |
| D-43 | Trades are not persisted (no table). Pool rows are written only for pools where the token is the base side. Values too large for their column are stored as null. A top-5 total with a pool missing is marked `estimated`. An answered token info with no `launchpad_details` means not a launchpad token. |
| D-44 | Until scoring exists the analysis omits scores, thesis, summary, confidence and `scoringVersion`, and adds `asOf`. The worker leaves each outcome in Redis (60 s per mint and size); the last good one is kept 24 h for `GET /tokens/{mint}`. |
| D-45 | The exit estimate is one Jupiter quote to USDC for the exact size; a slightly negative loss is possible. SOL and AMM fallbacks arrive with Exitability. |
| D-46 | A user analysis is refused (`ERR_DATA_BUDGET_EXHAUSTED`) only once the whole daily budget is used. In replay mode it answers `ERR_PROVIDER_UNAVAILABLE` until the replay provider exists. |

### 5.10 Decided during Task 1.9 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-47 | A recording keeps one JSON file per response (provider, request without host or credentials, fetch time, status, body) under `coingecko/`, `jupiter/` and `solana/`, plus a `recording.json` manifest. Bodies are unmodified, token names and descriptions included. `GET /key` is never saved. The folder name is the start time in ISO 8601 basic format (`20261209T101500Z`). |
| D-48 | MONITORING gives no exit-quote cadence: the recorder asks for all eight size buckets every 5 minutes, without delaying pool refreshes. Pools are refreshed with `pools/multi` for the primary and top-5 pools of that token. |

### 5.11 Decided during Task 2.1 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-49 | 3 h VWAP weights each 5-minute candle's typical price `(high+low+close)/3` by tokens traded (`volumeUsd / price`). Swing low/high are the lowest low and highest high of the window. |
| D-50 | VWAP, swing levels and drawdown use whatever candles exist, up to 36. Higher lows and realized volatility need all 36; volatility is the sample standard deviation of the 35 log returns. |
| D-51 | A change over a window compares the current value with the latest snapshot at least one window old and at most two; otherwise it is missing. |
| D-52 | Liquidity max drawdown (S3) is missing until the 6 h history spans at least 1 h, so a few seconds of snapshots cannot score as stable. |

### 5.12 Decided during Task 2.2 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-53 | The stale share in §6.2 is measured over the inputs used, each counted by its weight in the score. Coverage and confidence are rounded to 4 decimals before the 0.50 and label thresholds. |
| D-54 | A computed sub-indicator is `stale` if any observation behind it is stale, takes their oldest `observedAt`, and has source `derived` when they differ. Holder growth compares the latest point of the holder series with the point 24 h earlier, never with `holderCount`. |

### 5.13 Decided during Task 2.3 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-55 | A top holder is a pool when CoinGecko labels it `LP` (seen in recordings) or its address is the primary pool; the burn account is the incinerator. Top-10 comes from `top_holders`; without it S2 uses CoinGecko's `top_10` as `estimated`, and the holder flags stay silent. |
| D-56 | The allowlist holds the USDC, USDT and PYUSD mints only. |
| D-57 | `LIQUIDITY_COLLAPSE`: this reading and the snapshot before it are both at most 50 % of the earlier peak within 1 h. `LIQUIDITY_DROP`: at most 75 % of the 15 min peak. `DATA_STALE`: half or more of the inputs a factor used are stale. |
| D-58 | Several Token-2022 extensions score as the worst one. A configured transfer fee of 0 counts as "≤ 100 bps". |
| D-59 | An override is listed only when it changes a score, and only OV-2 sets a score that had no estimate. The first-analysis confidence limit (O-5) applies to Entry only. |

### 5.14 Decided during Task 2.4 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-60 | `pool_fee_percentage` was null in all 8 recordings. When it is not reported, `amm_estimate` assumes a 1 % fee and says so, rather than leaving the fee out. |
| D-61 | Exit quotes are asked for the size bucket and cached 60 s in Redis per mint and bucket; the loss is applied to the exact size, which can only overstate it. Replaces the exact-size quote of D-45. |
| D-62 | The SOL fallback is converted with a 1 SOL → USDC quote. A pre-graduation launchpad token gets no estimate even if Jupiter would quote it. |
| D-63 | `maxSizeForLossPct3` from Jupiter is the largest size bucket with at most 3 % loss (binary search, 4 quotes at most): `25000` means "at least", `0` means even $100 loses more. For `amm_estimate` it is `Rq·p/(1−p)` with `p = (3 % − fee)`. |
| D-64 | `GET /tokens/{mint}/exitability` runs the same analysis job as `POST /tokens/analyze` for that size. `exit` carries a `note` for estimates. |

### 5.15 Decided during Task 2.5 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-65 | A score sentence is its override reason, else the best factor (65 or more) and the worst (below 45) from fixed phrases. The overall `summary` is the gravest critical or high warning, else the Safety sentence, then the Entry label. |
| D-66 | `inputsHash` covers the observation set (without `ingestedAt`) and the position size. `token_scores` also keeps `method` and `snapshot_refs_json`. |

### 5.16 Decided during Task 2.6 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-67 | A quote that returns more than the size (seen as −0.4 % and −0.6 % in recordings) is shown as 0 % loss. |
| D-68 | Golden fixtures replay a recording's first response of each kind through the real clients and normalizers, and live in `fixtures/golden/` (all 8 recordings). |

### 5.17 Decided during Task 2.7 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-69 | A critical flag gives `BLOCKED` (for a new or a live setup); the other invalidations give `INVALIDATED`. Both and `EXPIRED` are final; the next evaluation may create a new setup. |
| D-70 | `WEAKENING` does not recover. Missing inputs neither confirm nor cancel; a missing Entry score keeps the low-Entry run as it is. The 5-min close is the last finished candle. |
| D-71 | Only real setups are stored; `NO_SETUP` and a never-created `BLOCKED` are computed each time. `GET /tokens/{mint}/thesis` returns the thesis of the latest analysis. |

### 5.18 Decided during Task 2.8 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-72 | The web app forwards `/api/*` to `API_ORIGIN` (default `http://127.0.0.1:4000`), a server-side, non-secret setting. `proxy.ts` sits at the app root, where Next.js 16 looks for it. |
| D-73 | shadcn-style components are written by hand on Radix, only the ones used. Fonts are installed packages, so builds need no font service. Light theme only. |

### 5.19 Decided during Task 2.9 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-74 | The token page asks for the default $500 analysis, then polls `GET /tokens/{mint}` every 2 s for up to 60 s while it is pending. A "not found" after pending means the job ended without a result and is shown as data unavailable. Other sizes use `GET /tokens/{mint}/exitability`. |
| D-75 | Quotes stop at the $25,000 bucket, so a maximum of `25000` is shown as "$25,000 or more". |
| D-76 | Entry uses one blue scale and Safety and Exitability a red-to-green scale, so a strong setup never looks like a go signal. Every colour is paired with words. |

### 5.20 Decided during Task 3.1 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-77 | Sign-in codes are 6 digits, valid 10 minutes, stored in Redis as a hash bound to the address. Five wrong guesses delete the code and lock the address for 10 minutes. A new code can be requested after 30 seconds; one IP may request 10 an hour. |
| D-78 | The Origin check covers every state-changing account route, not the open token check (`POST /tokens/analyze`), which changes nothing for the caller. |
| D-79 | With no `RESEND_API_KEY`, local runs write the code to `.local-outbox/last-email.txt` (git-ignored, never the logs). Production refuses to start without Resend. |
| D-80 | A session's expiry is pushed forward at most once an hour while it is in use. Logout revokes the row and clears the cookie. |

### 5.21 Decided during Task 3.2 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-81 | The SIWS domain and URI come from `APP_URL` (host and origin), so a message written for another site is refused. A message must match the exact layout the server writes; any extra, reordered or changed line is `ERR_SIGNATURE_INVALID`. |
| D-82 | A nonce is taken once: it is deleted as soon as it is read, even if the signature then fails. It is bound to the public key it was issued for. A missing nonce or one past its expiry is `ERR_NONCE_EXPIRED`. One IP may ask for 30 nonces an hour. |
| D-83 | Ed25519 verification uses Node's built-in `crypto` (no extra dependency), with the raw key wrapped as SPKI. |

### 5.22 Decided during Task 3.3 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-84 | Telegram payloads are checked over every field Telegram sent (so new widget fields do not break the check). `auth_date` more than 60 s in the future is refused as well as one over 24 h old. |
| D-85 | With no `TELEGRAM_BOT_TOKEN`, `POST /auth/telegram/verify` answers `ERR_PROVIDER_UNAVAILABLE` (503). |
| D-86 | `DELETE /me/identities/{id}` answers 404 for an identity that is not the caller's, and `ERR_LAST_IDENTITY` when it is their only one. |

### 5.23 Decided during Task 3.4 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-87 | Wallets are found through the Wallet Standard (`@wallet-standard/app`) and asked only for `solana:signMessage`; the heavier `wallet-adapter-react` is not used. A wallet without that feature is not listed. |
| D-88 | The Telegram tab and widget appear only when `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` is set (the bot username is public, not a secret). The widget also needs the site domain registered with the bot in BotFather, so it cannot be tried on localhost. |
| D-89 | `proxy.ts` redirects guests (no `dg_session` cookie) from `/settings`, `/watchlist`, `/alerts`, `/positions`, `/onboarding` and `/admin` to `/login?next=…`. It checks only that the cookie exists; the API decides. `next` must be a path on this site. |
| D-90 | Signing out from `/settings` goes to the home page; only a guest arriving on `/settings` is sent to `/login`. |

### 5.24 Decided during Task 3.5 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-91 | Caps are constants in `packages/shared` (`USER_LIMITS`): 5 watchlists per user, 50 tokens per list, 100 alerts per user. They are not runtime settings. A full alert allowance skips the default alert instead of failing the add. |
| D-92 | A new user gets a default list called "My watchlist" when the account is created; accounts that predate this get one the first time they open `GET /watchlists`. |
| D-93 | Adding a token nobody has analyzed starts the normal $500 analysis and waits up to 15 s for it to be stored. If it does not finish: `ERR_TOKEN_NOT_SUPPORTED` when the stored outcome says no pool exists, otherwise `ERR_PROVIDER_UNAVAILABLE`. |
| D-94 | The default alert is one `SAFETY_RISK` alert (min severity `high`, channels web and Telegram, mode `repeat`, cooldown 30 min) per user and token, however many lists hold the token. Adding a token that is already on the list answers 200 and changes nothing. |
| D-95 | When a token leaves the user's last list, its default `SAFETY_RISK` alert is set to `DELETED`, so an unwatched token stops alerting. Other alert types are never removed by this. |
| D-96 | `GET /watchlists` returns `latestFlag: null` and `tier: null` until the risk engine (3.7) and tier assigner (3.6) exist, and an `isSimulated` flag on each token. Scores are the newest stored ones, `null` when none. |

### 5.25 Decided during Task 3.6 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-97 | A tier that is full passes its overflow to the next tier down and the row is marked `capacity_limited`. A token that fits no tier is not monitored (no `token_monitoring` row). |
| D-98 | The latest responses of a monitored token are kept in Redis (`sources:v1:<mint>`, 3 days) after every full analysis. A refresh fetches one kind of data, merges it into that copy, and asks `score-token` to score again. A token with no copy is sent to a full analysis first. |
| D-99 | `refresh-pools` fetches every top pool of every token in the tier (not only the primary one) with `pools/multi` in batches of 50, because liquidity and volume are summed over the top pools. A token is updated only when all its pools came back. |
| D-100 | Governor gating: tier 1 always runs; tiers 2 and 3 follow the policy factors in `governorPolicy` (null pauses the tier, 2 runs every other tick, chosen from the clock so no state is kept). |
| D-101 | `score-token` takes a new Jupiter exit quote when the cached one is over 60 s old, and writes only the stored rows its refresh fetched. Trades refreshes write nothing, they only feed the scores. |
| D-102 | Each repeating job has a stable scheduler id (`refresh-pools:t2`, `assign-tiers`), so a restart updates schedules in place. Verified live: 11 market-data schedulers and 1 maintenance scheduler before and after a restart. |
| D-103 | The budget script counts 2.5 pools per token and 2 calls for each token-info and holders refresh. |
| D-104 | **Owner decision, 2026-12-09:** the tier 2 cap default is 30 (was 40), in `packages/database` settings and TDD §configuration. At 10 / 30 / 30 the script reports 15,478 calls/day against 15,000 (103 %). |

**Still open (from Task 3.6):** at full caps (10 / 30 / 30) the plan needs 103 % of the daily credit budget, about 478 calls a day over, so the acceptance line "budget output ≤ configured budget" holds only below full caps. At full load the governor slows tiers 2 and 3. A tier 2 cap near 24 would fit, or tier 2 candles could move from 30 to 60 min. Also open: tier 2 candles every 30 min are older than the 10 min candle freshness window.

### 5.26 Decided during Task 3.7 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-105 | The alert event dedup key is `sha256(source | sourceId | tokenId | riskEventId | severity)` with `sourceId` = the user ID for risk events, because the unique constraint is global and two users must each get an event (MONITORING §9 lists no user in the key). |
| D-106 | Rule state lives in `risk_rule_states` (one row per token and rule, with a small JSON memo and a clear counter). `risk_events` holds only events that became `active`, then `resolved`. A candidate that does not hold is dropped and leaves no event, so a blip is invisible to users. |
| D-107 | Rule thresholds are in `packages/risk-engine/src/config/rules.ts` (`RULES_VERSION` 2026.12-v1), not in the scoring config file, so tuning them does not change the scoring version or its goldens. |
| D-108 | Confirmation: `fetch` rules (R_LIQ_DROP_FAST, R_PRICE_CRASH, R_AUTHORITY_CHANGE) become candidates, a `confirm-risk` job runs 20 s later (priority 1) fetching the token's pools and RPC security, and the following evaluation, flagged `confirming`, decides. `consecutive` rules (R_LIQ_DROP_SLOW, R_LIQ_FLOOR) become active on the next evaluation that still fires. No confirmation fetch result means nothing is decided. |
| D-109 | Rules that compare with an earlier reading keep it in their memo: R_NEW_CRITICAL_FLAG (critical flags seen), R_AUTHORITY_CHANGE (authorities and Token-2022 controls), R_LARGE_HOLDER_EXIT (previous top holders), R_SAFETY_DROP (Safety values of the last hour, only at confidence medium or higher). The first evaluation of a token only learns; a flag or authority already present when monitoring began is not "new". |
| D-110 | R_LARGE_HOLDER_EXIT ignores holders with a label (pools, exchanges) and the primary pool address. R_PRICE_CRASH takes "volume in the last 15 minutes" from the 5-minute candles. R_LIQ_DROP_FAST compares with the newest reading at least 15 minutes old and no more than 30 minutes old, otherwise it cannot decide and keeps its state. |
| D-111 | Recipients of a risk event: users with an active `SAFETY_RISK` alert on the token (its `minSeverity`, default `high`) and every user who watches the token without one (default `high`). Positions join in Task 4.4. A higher severity supersedes the user's earlier open event for the same risk event; a resolved risk event sets its open events to `RESOLVED`. Cooldown and the 24 h expiry belong to Task 3.8. |
| D-112 | One drop can open events from more than one rule (for example R_LIQ_DROP_FAST and R_LIQ_DROP_SLOW), each with its own risk event and alert event. Merging them for the user is left to Task 3.8 and the alert feed. |
| D-113 | `score-token` keeps the exit quote it takes in the cached sources, and then asks `evaluate-risk` to run (priority 1). `evaluate-risk` reads liquidity history from the database, because the cached copy is old. |

### 5.27 Decided during Task 3.8 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-114 | Creating an alert for a token DegenGuard has never analyzed answers 404 `ERR_NOT_FOUND` ("open its page first"); it does not start an analysis. Watching a token still does (D-93). |
| D-115 | `TARGET_HIT` and `STOP_HIT` accept `priceUsd` or `pnlPct`. A `pnlPct` alert reads as unknown (never fires) until positions exist in Task 4.4. |
| D-116 | Re-arm margins are those of MONITORING §8.1 (1 % price, 5 % liquidity and volume, 3 score points). `PRICE_CHANGE`, `LIQUIDITY_CHANGE`, `ENTRY_ZONE` and `THESIS_STATE` have no value to move back from, so they re-arm as soon as the condition is false. |
| D-117 | A fire inside the cooldown is held back and the alert stays armed, so it fires once the cooldown has passed if the condition still holds. The dedup key is `sha256(user_alert, alertId, tokenId, epoch, severity)`, so a repeated job cannot add a second event. |
| D-118 | A user alert's open events become `RESOLVED` after two evaluations in a row where the condition is false (`alerts.clear_streak`). An unreadable evaluation changes neither the streak nor the armed state. |
| D-119 | An optional `severity: "high"` in the params raises a warning-level alert. `LIQUIDITY_*` and `STOP_HIT` are always `high`. |
| D-120 | `SCORE_THRESHOLD.positionSizeUsd` is accepted but the Exitability value used is the one for the token's analysis size, until scores for several sizes are kept. |
| D-121 | `ENTRY_ZONE` confirmations: volume acceleration = volume h1 divided by (volume h24 / 24); buy share = buy volume over total volume in the last hour; liquidity and Safety as stored. A confirmation that cannot be read makes the alert unknown, not false. |
| D-122 | Every alert event (user alert or risk event) gets one `notifications` row, unique per event. `GET /notifications` returns the newest 50 (optionally after `since`) with the unread count and server time. `GET /alerts/events` pages by event id (`nextCursor`). Acknowledging an event that is not `OPEN` returns it unchanged. |
| D-123 | The 24 h expiry runs every 10 minutes in the maintenance queue (`expire-alert-events`): an `OPEN` event not updated for 24 h, whose risk event (if any) has not updated for 24 h either, becomes `EXPIRED`. |
| D-124 | Event detail returns the evidence only. Delivery log and AI explanation join it in Tasks 4.x and 5.x. A Telegram resolution message is part of the Telegram task. |

### 5.28 Decided during Task 4.1 **[PROVISIONAL]**

| ID | Decision |
|---|---|
| D-125 | In webhook mode the API queues each update on `notifications` as job `telegram-update` and returns 200. The job carries the update itself, since a Telegram update has no database id. The job id is the `update_id`, so Telegram's own retries do not repeat the work. Link tokens inside updates are never logged. |
| D-126 | A wrong path secret and a wrong header secret both answer 401. Both are compared in constant time on every call, so the answer does not show which one was wrong. A caller with both secrets and a body we do not use gets 200, so Telegram does not retry. |
| D-127 | The link token is stored as `degenguard:auth:tg-link:<sha256>` with the user id, for 600 s. The worker reads it with `GETDEL`, so it works once even if two updates race. The raw token only ever exists in the deep link. |
| D-128 | `/start` with no token links the chat for a user who signed in with Telegram (in a private chat the chat id is the Telegram user id). For a chat already linked it turns `PAUSED` or `BLOCKED` back to `ACTIVE`. Otherwise it points to Settings. |
| D-129 | `/stop` sets the connection to `PAUSED`. Web alerts are unaffected. Delivery to a paused connection is Task 4.2. |
| D-130 | `/watch` and `/analyze` for a token DegenGuard has never analyzed start the first analysis and ask the user to send the command again in about a minute. The bot does not wait, unlike the web API which waits up to 15 s (D-93). |
| D-131 | `/analyze` shows each score with its label, the stored confidence (0 to 1) as a percent, the data time and a link. It invents no confidence bands. Exitability is shown as "Exit". Simulated tokens start with `[SIMULATION]`. |
| D-132 | `/analyze` is limited to 5 a minute for each user, counted in Redis (`degenguard:telegram:analyze:<userId>`, 60 s window). |
| D-133 | Long polling keeps its next offset in Redis (`degenguard:telegram:offset`) so a restart does not replay messages. An update that fails is logged and skipped. A failed reply is logged by error class only and is not retried; retries, throttling and 403 handling for alert delivery are Task 4.2 (MONITORING §11.2). |
| D-134 | Group chats, channels and bots are ignored. Only text messages in a private chat are handled. |
| D-135 | `TELEGRAM_API_BASE_URL` is an optional variable for running the bot against a stand-in server in tests. Unset means api.telegram.org. |
| D-136 | `packages/database/src/bot.ts` repeats the watch rules of the web route (default list, 50 tokens a list, one default risk alert, 100 alerts). Merge the two the next time watchlist logic changes. |
| D-137 | The link step of `/onboarding` waits for the onboarding page itself (Task 5.x). Settings has the Telegram panel now. |

### 5.29 Decided during Task 4.2 **[PROVISIONAL]**

| ID | Decision |
| --- | --- |
| D-138 | The minimum severity for Telegram is the alert's own `minSeverityForTelegram`, else the user's `telegramMinSeverity` setting, else high. |
| D-139 | Only events still OPEN are sent. An event acknowledged, superseded or resolved before its job runs is logged SKIPPED with the reason. |
| D-140 | The throttle is a fixed window in Redis: 10 messages per user per 600 s, counted once per alert (retries are not counted again). Held-back non-critical alerts add to a digest counter; the first one queues a single `send-telegram-digest` job that runs just after the window ends. Critical alerts bypass the throttle and are not counted in the digest. |
| D-141 | Resolution messages are not throttled. They go out only for events that were SENT at high or critical severity. |
| D-142 | Retry waits follow 5 s, 30 s, 2 min, 10 min (5 attempts). A 429 waits for Telegram's `retry_after` instead. 403 marks the connection BLOCKED and stops. 400 stops without retry. The wait is passed to BullMQ through a custom backoff strategy. |
| D-143 | `notification_logs` gains `kind` (ALERT, RESOLVED, DIGEST) and `user_id`, beyond the PRD table, so digests and skipped sends can be logged. Every attempt writes a row. |
| D-144 | Messages have no "why it matters" or source line yet; they carry the title, plain summary, suggested action, observed and detected times, and an analysis link. |
| D-145 | Known gap: if queueing a delivery fails after the event is committed, that message is lost; there is no reconciliation sweep. Delivery is only queued when a bot token is configured. |

### 5.30 Decided during Task 4.3 **[PROVISIONAL]**

| ID | Decision |
| --- | --- |
| D-146 | Scenario steps (`multiply`, `set`) may use only these keys: `liquidityUsd` (pool `reserve_in_usd`), `priceUsd`, `priceChangeH1`, `priceChangeH24`, `volumeH1`, `sellShareH1` (h1 buys/sells, buyers/sellers and buy/sell volume moved to that sell share), `sellerSurge` (multiplies h1 sellers). Any other key is an error. MONITORING §14 names `sellShareH1`, `sellerSurge`, `priceChangeH1` and `liquidityUsd` but not where they live in the data; these are the fields they map to. Steps change pool data only: candles, trades, holders and quotes stay as recorded. |
| D-147 | A step is cumulative: multiplies stack, and a `set` starts that key over. `at` is time from the start of the run (`HH:MM:SS`), steps must be in time order, and `speed` is 1 to 100. |
| D-148 | Every replayed token gets the `SIM-` prefix (`SIM-<recorded mint>`), and so do its pools. That includes a recording played with no steps, so a replay can never clash with a real token or pool row. A token is simulated exactly when its mint starts with `SIM-` (`isSimulatedMint`); every row made for it has `is_simulated = true` and source `replay`. Whether the UI says "Simulation" or "Recorded data" depends only on whether the run has steps (`ReplayRun.simulated`). |
| D-149 | A replay moves the whole recording in time so its opening lands on the moment the run starts (ISO times in the data, and candle times, are shifted). Each request gets the latest response recorded by the replay clock; before that, the first. After the recording ends the last data is held. The replay clock starts at real time and runs `speed` times faster. |
| D-150 | In `DATA_MODE=replay` the worker's refresh, scoring, risk and alert code uses the replay clock of the newest run as "now". Usage budget, tier assignment, Telegram and bot code keep real time. |
| D-151 | The CoinGecko and Solana clients accept a `SIM-` address only when built with `simulated: true`, which only replay does. Live clients still refuse it. |
| D-152 | A pools/multi request is answered by any recorded batch that covered at least those pools, in any order, cut down to the pools asked for. |
| D-153 | A run is started by a `start-replay` job on the `maintenance` queue (`{ scenario }` or `{ mint }`, optional `speed`) and stopped by `stop-replay`. It analyzes the token and puts it in tier 1 with reason `replay`. `assign-tiers` leaves tokens that are simulated alone. |
| D-154 | Known gaps for Task 4.4: a run lives in worker memory, so a worker restart ends it (the token stays in its tier until stopped); there is no `replay_runs` table, admin endpoint or console yet; no scenario files exist yet; the fixtures folder is found relative to the worker source, so a deployed worker needs it beside the code. |

### 5.31 Decided during Task 4.4 **[PROVISIONAL]**

| ID | Decision |
| --- | --- |
| D-155 | Replay runs are rows in `replay_runs` (STARTING, RUNNING, STOPPED, FAILED). The API creates the row and queues `start-replay` or `stop-replay` with `{ runId }` on the `maintenance` queue; the worker plays the run and updates the row. This replaces the `{ scenario }` / `{ mint }` job data of D-153. |
| D-156 | Only one run is active at a time. Starting a second answers 409 `ERR_CONFLICT` (new code, added to TDD §6.3). Purging a run that is still playing answers 409 too. |
| D-157 | Starting a run first removes any leftover simulated token with the same `SIM-` address, so a rerun starts from clean data. Only rows flagged `is_simulated` are ever removed. |
| D-158 | Alerts go to `targetUserId`, or to the admin who started the run. The worker adds the simulated token to that user's first watchlist and creates the default SAFETY_RISK alert (high and above, web and Telegram) with `watchTokenForUser`. |
| D-159 | Scenario steps gain `fail` and `recover` (lists of `coingecko`, `jupiter`, `solana`, `telegram`) for outages, and `set` accepts `mintAuthorityActive` and `freezeAuthorityActive` (0 or 1). A failing provider answers 503; a failing `telegram` makes the worker's sends fail like a 500 so retries run. |
| D-160 | MONITORING §14 puts the liquidity drop at 00:06:00. R_LIQ_DROP_FAST compares with liquidity from at least 15 replay minutes earlier, so the drop cannot be seen that early. The scenario files put it at 00:16:00. The doc example is not changed. |
| D-161 | Authority changes are seen by the security refresh (T1: every 1800 s), so `authority-anomaly` is slow to alert in real time even at high speed. |
| D-162 | Admin endpoints: `GET /admin/replay/scenarios`, `GET /admin/replay/runs`, `POST /admin/replay/{scenario}/start`, `POST /admin/replay/{runId}/stop`, `DELETE /admin/replay/{runId}/data`. Start, stop and purge write an `audit_events` row. Scenario files are read from `fixtures/scenarios`; a file whose name disagrees with its `name` is not offered. |
| D-163 | The simulation banner already shows on token, watchlist and alert views from `isSimulated`. Exclusion of simulated data from feed, screener and ledger is **not tested yet**, because those queries do not exist; Tasks 4.6 and later must filter `is_simulated = false` and add the test. |

### 5.32 Decided during Task 4.5 **[PROVISIONAL]**

| ID | Decision |
| --- | --- |
| D-164 | Discovery thresholds, all provisional: eligibility screen as TDD FR-DISC-02 (liquidity ≥ $20,000, 24 h volume ≥ $25,000, pool age ≥ 1 h); the Megafilter sweep asks for the same liquidity and volume minimums, pools no older than 72 h (`pool_created_hour_max`) and `sort=h24_volume_usd_desc`; trending sweeps every 15 min; Megafilter and new pools every `discovery.megafilter_interval_min`. Constants live in `packages/shared/src/discovery.ts`. |
| D-165 | One `discovery_candidates` row per token (unique `token_id`), so a repeated sweep never makes duplicates. It keeps the last sweep's liquidity, volume and pool age as nullable columns: a figure the provider left out stays null and is rejected as `*_UNKNOWN`, never treated as zero or as a pass. The row carries `is_simulated` (always false for discovery) and `failing_since` for expiry. |
| D-166 | Reason codes stored in `reasons_json`: `LIQUIDITY_BELOW_MIN`, `LIQUIDITY_UNKNOWN`, `VOLUME_BELOW_MIN`, `VOLUME_UNKNOWN`, `POOL_TOO_NEW`, `POOL_AGE_UNKNOWN`, `HONEYPOT`, `NOT_SUPPORTED`. |
| D-167 | CoinGecko's honeypot check is not available for Solana in Megafilter (§3.1), so the screen cannot reject a honeypot up front. A candidate is rejected with `HONEYPOT` when its analysis raises the HONEYPOT flag, after a slot was used. |
| D-168 | A sweep records the token and pool and the candidate, then queues one `screen-candidate` job per candidate that is DISCOVERED, REJECTED, QUALIFIED or EXPIRED (one job per candidate per 10-minute window). `screen-candidate` screens, and when the candidate qualifies and the governor and the daily cap allow, analyzes it. Analyzed and published candidates are left to monitoring. The sweep never calls the analysis itself. |
| D-169 | The daily cap `discovery.max_candidates_per_day` (default 200) counts analyses started per UTC day. It is claimed under a Postgres advisory lock so parallel jobs cannot pass it, and given back when the analysis did not run (provider down or budget out). A `not_supported` answer keeps the slot, since the provider was asked. The setting's label says "screened"; it is applied to analyses, the costly step. |
| D-170 | Publish rule (FR-DISC-03): Entry and Safety both have a value and both are at least `medium` confidence. Otherwise the candidate stays ANALYZED. The feed's critical-flag filter is applied on read (Task 4.6), not here. |
| D-171 | Expiry (FR-DISC-04), `expire-candidates` every 10 min: a candidate whose figures fail the screen for 6 h is EXPIRED; a REJECTED one expires 6 h after its rejection. Figures come from the latest pool snapshot for ANALYZED and PUBLISHED tokens (monitoring keeps it current) and from the last sweep otherwise. Figures older than 6 h count as failing, so a published token that falls out of tier 3 expires after 6 h unless a sweep sees it again. An expired token can qualify again when a sweep returns it. |
| D-172 | PUBLISHED candidates get tier 3 with reason `discovery_published`, capped by `tiers.t3_cap`. A published token that is also watched keeps its higher tier and gains the reason. Tokens beyond the cap are not monitored. |
| D-173 | The credit governor applies to discovery as MONITORING §3.2 says: from 70 % of the budget sweeps run every second interval, from 85 % new candidates are not analyzed, from 95 % sweeps stop. |
| D-174 | Live check (9 Dec, hackathon key): after the three sweeps ran twice, 81 candidates for 81 distinct tokens, 37 analyzed and published, 44 rejected (all for pool age or low figures), 37 of 200 daily slots used, and tier 3 full at 30. The second round of sweeps added 21 new tokens and no duplicates. The worker was returned to replay mode afterwards so tier 3 stops spending credits. |
| D-175 | Not done in this task: the feed, screener and ledger queries do not exist yet, so the test that they exclude simulated rows (D-163) still waits for Task 4.6. Discovery candidates are never simulated, and replayed tokens never get a candidate. |

### 5.33 Decided during Task 4.6 **[PROVISIONAL]**

| ID | Decision |
| --- | --- |
| D-176 | Feed constants, provisional, in `packages/shared/src/discovery.ts` (`FEED`): Momentum tab = Entry ≥ 65; Emerging = pool < 72 h; Liquidity growth = liquidity up ≥ 20 % over the last 6 h; Established = pool > 30 days and liquidity > $1M. |
| D-177 | Trade-off label (PRD §7.2): with Entry ≥ 65, Safety < 45 shows "Strong momentum · High risk" and Safety 45 to 64 shows "Strong momentum · Caution" (the TDD example). Either score missing gives no label. Such a row has `topPick: false`. |
| D-178 | "Never ranked as a top pick": when sorting by Entry (the default, and the only sort of the Momentum tab), every token with a trade-off label ranks after every token without one, and keeps Entry order among themselves. When the reader picks another sort, that sort is respected and `topPick` still says false. This is stricter than the plan's Safety < 45 (it also covers 45 to 64), so a Caution token is not a top pick either. |
| D-179 | `hideCritical=true` is the default. A token is critical when any flag on its latest scores has severity `critical` (severity from the flag catalogue, now exported from risk-engine). The row carries the most severe flag with its plain-language message; with `hideCritical=false` the web page shows a red "Critical risk found" box on the row. |
| D-180 | Liquidity change and 6 h drawdown come from the token's snapshots of the last 6 h (sum of its top pools) and are reported only when the history spans at least 1 hour; a single snapshot gives null. Volume growth = last 6 h volume per hour ÷ last 24 h volume per hour − 1, from the latest primary-pool snapshot; null when either is missing or the day had none. |
| D-181 | A filter on a figure that is missing never passes: missing is not zero. This holds for every minimum, the pool age range, drawdown and `volumeTrend=positive`. Missing values sort last. |
| D-182 | Pagination: sorted in memory over the published set (a few hundred at most). The cursor is opaque (`{ mint, index }`): the next page starts after the row it names, wherever that row has moved; a cursor that is not ours is ignored and the list starts at the top. The read is reused for 30 s. Feed and screener answer guests and signed-in users alike; `limit` is 1 to 50 (default 20). |
| D-183 | Exclusion of simulated data (D-163): the feed reader filters the token, the candidate and every score and snapshot with `is_simulated = false`, and a real-database test proves a simulated token, candidate or score never appears. Discovery candidates are never simulated. A ledger query still does not exist; it must apply the same rule when added. |
| D-184 | Not done in this task: saved presets (FR-DISC-07, P1), preset notifications (FR-DISC-08, P2), `GET /discovery/insights` and the landing-page `FeedPreview`. |
| D-185 | Live check (9 Dec): of 37 published tokens, the feed hid 10 critical ones by default and showed all 37 with `hideCritical=false`. None of the live tokens carried a trade-off label: a critical flag already caps Entry at 44 (OV-1), and no non-critical token had Entry ≥ 65 with Safety < 65. That label is covered by tests, not by live data. |

### 5.34 Task 4.7: manual positions

| ID | Decision |
| --- | --- |
| D-186 | [PROVISIONAL] `positions` table per PRD §9 data model: id, user, token, source (manual/wallet), wallet_pubkey, quantity, entry_price_usd (nullable), opened_at (nullable), note, status (OPEN/CLOSED). Added `exit_size_usd` (quantity × deepest-pool price when last set) so exit quotes and the size-specific exitability score have a size to use. DELETE closes (status CLOSED, keeps the row) and removes the position's linked alerts. |
| D-187 | [PROVISIONAL] Entry price and quantity must be above zero; "unknown" is null, never 0. PnL is null without an entry price or a current price. Money travels as decimal strings; Decimal arithmetic only. |
| D-188 | [PROVISIONAL] Limit of 50 open positions per user (`USER_LIMITS.positions`); the docs set none. |
| D-189 | [PROVISIONAL] `readTokenWatchers` adds reason `position` (tier 1, MONITORING §4) with the summed `exit_size_usd` as `positionValueUsd`, which already decides who stays in a full tier 1. Replayed tokens are excluded. Live check: a tier-3 token became tier 1 about 8 s after a position was added (limit 60 s). |
| D-190 | [PROVISIONAL] Risk events also fan out to users holding an open position (FR-ALERT-05), at the default minimum severity. |
| D-191 | [PROVISIONAL] Adding or resizing a position asks for an analysis at that USD size (best effort, queue failure does not undo the save), so the exitability score and exit quote exist for exactly the position size. The page shows them only when made for that size. Background monitoring still quotes at its own size; refreshing the position-size quote on every tier-1 pass is not done. |
| D-192 | [PROVISIONAL] `POST /alerts` takes an optional `positionId` (TARGET_HIT or STOP_HIT only, own open position in the same token, else 404/422); alerts expose `positionId`. Shortcuts on the position page use a USD price (`priceUsd`); the `pnlPct` form of these alerts has no UI yet. |
| D-193 | [PROVISIONAL] Wallet import (FR-WATCH-06/07, `source=wallet`) is not part of this task; the column exists for it. Position value uses the last stored pool price, not a live one, and the page shows its age. |

### 5.35 Task 5.1: explanation layer

| ID | Decision |
| --- | --- |
| D-194 | [PROVISIONAL] `packages/ai` takes structured inputs, never database rows. Evidence is a flat map of dotted keys (`evidence.liquidity.before`, `score.safety`); unknown values are left out and listed in `missing`. Event evidence gets a computed `changePct` for every before/after pair so the answer can quote it instead of calculating. |
| D-195 | [PROVISIONAL] Post-check: every number in an answer must equal an evidence number, rounded the way the answer rounded it (or within 0.5 % for K/M/B figures); numbers inside evidence text such as timestamps count. It also rejects the words buy, sell now, you should, guarantee, safe, 100 %, rug pull, real-time and "will pump/fall…", and any cited key that does not exist. One retry names the problems; a second failure uses the deterministic template (origin `fallback`, model `template`). |
| D-196 | [PROVISIONAL] A provider failure or timeout is not a model fault: it throws `ERR_AI_UNAVAILABLE` and the caller shows "Explanation unavailable" (FR-AI-05); it does not fall back. Only a failed check falls back. |
| D-197 | [PROVISIONAL] Limits: kill switch, then the global daily token budget (input plus output, counted per UTC day), then the hourly count per user (10) or per guest IP (3). The retry does not count as a second request. Counters sit behind a `BudgetStore` (Redis in the API, in memory in tests). Defaults live in `AI` in `packages/shared`; making them admin-editable is Task 5.7. |
| D-198 | [PROVISIONAL] `market_insights` also stores `origin` (model or fallback), token counts and `is_simulated`. The evidence hash ignores `time.*` keys, so a refresh with unchanged scores reuses the stored answer (FR-AI-02). |
| D-199 | [PROVISIONAL] "Should I …?" questions are answered by a fixed refusal that states the current scores and what is missing, with no model call (`adviceRefusal`). The ask endpoint that uses it is Task 5.3. |
| D-200 | [PROVISIONAL] The Anthropic call is plain `fetch` to the Messages API with the key in a header; no SDK dependency. Not verified against the live API in this task (no live call made; tests use a fake). |

### 5.36 Task 5.2: explanations in the product

| ID | Decision |
| --- | --- |
| D-201 | [PROVISIONAL] `ai.enabled`, `ai.user_requests_per_hour` and `ai.daily_token_budget` are read from the `system_settings` table on every request (so the admin switch applies at once). Guest limit stays a constant (3 per IP per hour). With no `ANTHROPIC_API_KEY` AI counts as off: the API answers `ERR_AI_UNAVAILABLE` and the worker skips the job. |
| D-202 | [PROVISIONAL] `explain-alert` (queue `ai-insights`, priority 6, 2 attempts, 2 at a time) is queued after the delivery job for `ALERT` events, from both risk fan-out and user alerts, inside a try/catch: a queue failure only logs. It runs as actor `system` (daily budget, no hourly cap). Off, over budget or provider down means "skipped", not a failure; only unexpected errors retry. The 20 s limit is the client's per-request timeout. |
| D-203 | [PROVISIONAL] `POST /ai/explain` runs in the API request (no polling). Guests may ask for `token` only; `alert_event` and `score_change` need a session, and an event that is not the caller's is 404. A stored answer for the same subject, evidence hash and prompt version is returned with `cached: true` before any budget is spent. A template (fallback) answer is reused for 15 minutes and then asked again. |
| D-204 | [PROVISIONAL] A score change is stored as a `token` insight with subject id `<mint>#<scoreKind>`; it needs two stored readings of that score, else 404. Flags in evidence carry the value `active`, because scores do not store a flag's severity. |
| D-205 | [PROVISIONAL] Web: the token page has an "Explain this" button (no automatic call, to spare the budget); the alert event page loads its explanation on its own. Both show "Explanation unavailable" when AI is off or down, "No explanations left for now" over quota, and say when the answer is a template. |
| D-206 | Verified here: with no key, a live `POST /ai/explain` returned 503 `ERR_AI_UNAVAILABLE` and the worker started the `ai-insights` worker. Not verified: any real Claude call, and an alert firing live with AI off (the dev database had no alert events; covered by tests only). |

### 5.37 Task 5.3: ask about this token

| ID | Decision |
| --- | --- |
| D-207 | [PROVISIONAL] `POST /ai/ask` needs a session and uses `claude-sonnet-5-5` (D-4) with prompt `ask-v1`. It reads the same token evidence as the explanation. The answer is checked like an explanation (numbers, banned words, cited keys), retried once, then replaced by the plain picture. A number the user typed in the question (such as $2,000) may be repeated; no other number may be new. |
| D-208 | [PROVISIONAL] Two questions are answered by a fixed reply with no model call and no budget spent: a request for advice (should I, worth it, buy now, moon, recommend…) and an off-topic question (none of a list of data words such as liquidity, price, score, sell, pool, risk). Both are keyword rules, so an unusual wording can be misjudged either way. "Can I sell $500 without much loss?" is treated as a data question. |
| D-209 | [PROVISIONAL] Evidence holds the sell estimate only for the size it was made for (`exit.sizeUsd`). A question about another size is answered with that and a statement that the other size has not been checked. Making a quote at the asked size is not done. |
| D-210 | [PROVISIONAL] Each ask is stored in `market_insights` for audit (subject `<mint>#ask`, model, prompt version, evidence hash; refusals and fallbacks as origin `fallback`). Answers are not reused between asks. |
| D-211 | [PROVISIONAL] `/t/[mint]/ask` redirects guests to sign in, limits the box to 300 characters with a counter, and lists the cited keys as plain names; unknown keys appear as written. |

### 5.38 Task 5.4: wallet holdings import

| ID | Decision |
| --- | --- |
| D-212 | [PROVISIONAL] **Deviation from FR-WATCH-06 ("priced via CoinGecko where available").** Holdings are priced only from prices DegenGuard already stores (deepest-pool snapshot of tokens it has analyzed); any other token is shown "Not priced" with a null value. Reason: a wallet can hold thousands of tokens (two live test wallets held 3,150 and 4,244), and a CoinGecko call per page view would spend Analyst credits outside the credit governor. A batched, governed price call can be added later; the owner may want to decide. |
| D-213 | [PROVISIONAL] A wallet counts as verified only when the user has an auth identity of provider `wallet` for it (made by a signature at sign-in or when linking). `GET /wallet/holdings` reads all of the user's verified wallets, or one with `?publicKey=`; a key that is not theirs is 403 `ERR_WALLET_NOT_VERIFIED`. A wallet whose chain read fails is returned as `unavailable: true` with no holdings: unknown is not empty. With no `SOLANA_RPC_URL` the route answers 503 `ERR_PROVIDER_UNAVAILABLE`. At most the 100 most valuable tokens are listed (`total` says how many there are). |
| D-214 | [PROVISIONAL] `POST /wallet/holdings/import` takes up to 10 mints, re-reads the amounts from the chain (the request never supplies a quantity), analyzes tokens DegenGuard has not seen (side by side, up to 15 s each), and creates `source=wallet` positions with `entry_price=null`. Importing again updates the quantity of the open position for that wallet and token. New positions count toward the 50-position limit. The response is 201 `{ positions, skipped: [{ mint, reason }] }` with reasons `not_held`, `not_supported`, `unavailable`, `limit`: an extension of the TDD's "positions created". |
| D-215 | **Verified 9 Dec 2026 against a live RPC:** `getTokenAccountsByOwner` with `programId` and jsonParsed encoding returns `result.value[].account.data.parsed.info.{mint, tokenAmount.{amount, decimals}}`. The client calls it once for the original token program and once for Token-2022 and answers null if either fails, so a partial list never passes for the whole wallet. Amounts of one mint are added up as integers and written as exact decimal text. Timeout 12 s (the same read took 0.8 to 1.6 s for wallets with thousands of accounts). The result is not cached: each page view reads the chain. |
| D-216 | Not verified: the full flow with a real wallet signature in a browser, and the live `/wallet/holdings` route (both need a signed-in wallet). Frozen accounts are not marked, and spam tokens are only sorted last. |

### 5.39 Task 5.6: methodology, how it works, legal pages

| ID | Decision |
| --- | --- |
| D-217 | [PROVISIONAL] The terms, privacy and disclaimer pages are plain-language drafts written by the developer, not reviewed by a lawyer. The owner must review them before launch. They live in `apps/web/lib/legal.ts` and are served at `/legal/{terms,privacy,disclaimer}`. |
| D-218 | [PROVISIONAL] `/methodology` is built at build time from `v1` in `packages/scoring` (factor weights, input weights, caps, flag thresholds, labels), so it cannot drift. The web app now depends on the pure scoring package. Input names are the config keys made readable; breakpoint tables are not shown. A new methodology version means pointing the page at the new config. |

### 5.40 Task 5.7: admin status and operational settings

| ID | Decision |
| --- | --- |
| D-219 | [PROVISIONAL] **Deviation from FR-CFG-02 ("reads cached in Redis 60 s, invalidated on write").** There is no Redis cache. The worker and API read the small `system_settings` table from Postgres each time, so a change is visible at once and nothing can be stale. The cache would only save a cheap query. Adding it later is a change in one reader. |
| D-220 | [PROVISIONAL] Refresh schedules are registered once at worker start, so changing an interval needed more than a read. The worker now checks the pool-refresh and sweep intervals every 30 s and registers the schedules again (in place, no duplicates) when one changed. **Verified live 9 Dec 2026:** changing `tiers.t2_pool_refresh_s` from 120 to 90 updated the running worker's schedule in 14 s with no restart, and wrote one `audit_events` row (`setting.update` with old, new and reason). Worst case is about 30 s. |
| D-221 | [PROVISIONAL] Value limits for each setting live in `SETTING_RANGES` in `packages/database/src/admin.ts` (the TDD gives types but no ranges). Only keys in `DEFAULT_SETTINGS` can be changed, and none is a scoring parameter (FR-CFG-04). A bad value is 422 `ERR_VALIDATION` with `fields: [{ field: "value", message }]`; an unknown key is 404; the reason must be at least 5 characters. |
| D-222 | [PROVISIONAL] Status page sources: credits today from the live Redis counters, provider calls and errors from `api_usage_daily` (copied from Redis hourly, so those can be up to an hour behind), queue depths and failed jobs from BullMQ, last refresh per tier as the newest stored non-simulated pool reading, latency from `alert_events` and `notification_logs` for non-simulated events (source = detected − source observed, processing = created − detected, delivery = first SENT − created). A stage with no samples shows "No data". The page asks again every 15 s. Provider "health" is call, error and rate-limit counts, not a separate probe. |
| D-223 | [PROVISIONAL] Dead letters are failed BullMQ jobs kept after their last attempt (the newest 100 per queue). Retry puts the job back; discard removes it. Both write an `audit_events` row (`dead_letter.retry`, `dead_letter.discard`). Not verified live: no failed job existed to retry. |

### 5.41 UI redesign: terminal theme and app shell

| ID | Decision |
| --- | --- |
| D-224 | [PROVISIONAL] Supersedes the "light theme only" part of D-73. The web app is dark only: layered surfaces, one violet accent for interaction, green / amber / red only for conditions and always with a word or shape. Risk text uses `*-fg` tokens tuned for AA contrast on dark; fills use the base tokens with white text. Tokens live in `apps/web/app/globals.css`. Fonts are unchanged (no new dependency). |
| D-225 | [PROVISIONAL] The root layout renders one of two shells in the same tree: guests get a public header (Discover, Screener, How it works, Glossary, Sign in, Get started); signed-in people get a sidebar, a utility bar with address search, alerts and account menu, and on phones a four-item bottom bar plus a drawer. The shell chooses by `GET /auth/me`; while that loads, the public header is shown without its sign-in buttons. |
| D-226 | [PROVISIONAL] The home page `/` has two faces from one route: the landing page for guests (and while the session loads, so search engines see it) and an overview for signed-in people. The overview shows only what the API returns: watchlist, positions, alerts, the discovery feed and tokens checked on this device. No portfolio total is computed. |
| D-227 | [PROVISIONAL] Icons are an inline SVG set (`components/ui/icon.tsx`), not a package. "Recently checked" is kept in this browser's localStorage only and never sent anywhere. |
| D-229 | [PROVISIONAL] Updates D-224: the web app has a light variation. Light values override the same `--color-*` tokens under `:root[data-theme='light']`; dark is the default. The choice is saved in localStorage (`dg_theme`) and applied by an inline script before first paint. A test checks that light overrides every dark colour token. |
| D-232 | [PROVISIONAL] Found by the Task 6.2 worker-kill drill: a replay run lives in the worker's memory, so after a restart its row stayed `RUNNING` and blocked new runs. On boot the worker now marks any `STARTING` or `RUNNING` run `FAILED` with "The worker restarted, so this replay stopped. Start it again." Runs are not resumed (simplest; replay is a demo tool). |
| D-233 | [PROVISIONAL] Task 6.3 production layout, built for a VPS shared with LeadScout, JobScout and TIPs. (1) Compose project `degenguard-prod`; Postgres and Redis publish no ports; the API publishes `127.0.0.1:4010` only; every container has a memory cap. (2) Caddy moved behind the `standalone` profile, because the host may already own ports 80 and 443; the default path is one new Nginx site file. (3) Telegram runs in `polling` mode in production, so no public webhook, secret path or `setWebhook` call exists; this replaces the dev plan's `pnpm telegram:set-webhook` step, which was never written. The webhook code stays for later. (4) Images are built in GitHub Actions, pushed to GHCR tagged with the commit SHA, and deployed by a forced-command SSH key; the VPS directory is a read-only clone so the compose file matches the images. (5) A `migrate` image runs `prisma migrate deploy` and the idempotent settings seed before the API starts. (6) Both runtime images now carry `/fixtures/scenarios` and `/fixtures/recordings`; without them production replay found no scenarios. (7) The deploy workflow is manual (`workflow_dispatch`) until the owner has set the secrets. |
| D-234 | [PROVISIONAL] Found by the Task 6.3 production check: the worker builds its replay machinery only when the whole process runs `DATA_MODE=replay`, so a live production worker rejects `start-replay` jobs (the API had accepted the run and the page showed it running). The TDD deployment table said replay was available on a live server; that was not true. Decision (owner, 2026-12-10): production stays `live`; to show a labelled simulation alert there, switch the stack to `DATA_MODE=replay`, recreate api and worker, run the scenario, then switch back (see DEPLOYMENT.md §9). While in replay mode live tokens are not refreshed. The API now answers 409 `ERR_CONFLICT` when asked to start a replay in live mode, so the console no longer shows a run that cannot start. Routing `SIM-` tokens to replay providers inside a live worker was considered and left out for time (about 4 to 6 hours in the core worker, 5 days before the deadline). |
| D-235 | [PROVISIONAL] Token pictures (closes the logo part of D-228). CoinGecko token info (`/onchain/networks/{network}/tokens/{address}/info`, already fetched) returns `image_url`; it is stored as `tokens.image_url` and carried as `imageUrl` on the observation set, the analysis token, watchlist tokens, discovery rows and positions. Only a plain https address is kept (`safeImageUrl`: no other scheme, no embedded login, at most 500 characters); anything else is null and the page draws the initials mark. The web loads the picture directly from the provider address (no proxy), with no referrer, and keeps the initials underneath so a slow or broken picture never leaves a gap. Alerts, the browser-only recently-checked list and Telegram show initials or no picture. The column needs the migration `20261210173000_token_image_url`; tokens analyzed before it get a picture the next time they are refreshed. |
| D-236 | [PROVISIONAL] Replayed tokens can be opened. The token page and the token routes (`/tokens/analyze`, `/tokens/:mint` and its exitability and sibling routes) accept a Solana address or `SIM-` followed by one (`isTokenId`), so the watchlist link of a simulation opens its page. A `SIM-` token only has data while its replay is running; the worker answers `not_supported` otherwise. Watchlist, alert, position and AI routes still require a real address. Found by a fresh-clone run of the README. |
| D-231 | [PROVISIONAL] Found by the Task 6.1 scenario tests, offline. (1) `sell-pressure-spike` never raised `R_SELL_PRESSURE`: `sellerSurge` multiplies the hour's own sellers (about 29 on the demo recording) but the rule compares with the 24-hour hourly average (about 66), so 3.4 gave 1.5 times. The scenario now uses 8 (about 3.5 times); the transform is unchanged. (2) MONITORING §17 test 1 said "Safety capped", but the drain scenario cuts liquidity to 55 % and only a critical *flag* caps Safety; `LIQUIDITY_COLLAPSE` needs a fall of 50 % or more on two readings. The test text is corrected, the thresholds are not changed. To show a capped Safety in the demo, the drain step would have to be 0.5 or lower. |
| D-230 | [PROVISIONAL] The sign-in page follows the owner-supplied reference (`docs/screencapture-dashboard-walletconnect-sign-in-2026-12-10-00_26_45.png`): split screen, art panel and form column. Only the layout is adopted; branding and copy are DegenGuard's. There is no password, so the password field, forgot-password link and sign-up link are not used, and the third-party button slot holds Connect wallet. The page replaces the header pill and shell on `/login`. Telegram's own login button sits under Connect wallet when `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` is set; its look is controlled by Telegram, and the site domain must be registered with the bot. |
| D-228 | [PROVISIONAL] Data gaps found, not invented: the analysis response has no token logo URL (a generated initials mark is used and is not data), no per-flag evidence or observed time (findings show the message and severity only), no price series (no chart is drawn), and no overall provider status endpoint for non-admins (no live status indicator in the utility bar). |

---

## 6. Technical assumptions to verify on Day 1 (Claude Code checklist)

Run a `scripts/verify-providers.ts` that prints PASS/FAIL per line and saves sample responses as fixtures (keys stripped):

1. `GET /key` → record plan, rate limit, monthly credits, remaining.
2. Token info for 3 sample Solana tokens (one blue-chip, one mid-cap, one pump.fun token) → confirm fields `mint_authority`, `freeze_authority`, `is_honeypot`, `holders`, `gt_score_details`, `launchpad_details`.
3. Pool by address → confirm `reserve_in_usd`, `volume_usd`, `buy_volume_usd`/`sell_volume_usd` (exact names), `transactions.{window}.{buys,sells,buyers,sellers}`, `locked_liquidity_percentage`, `include_composition`. Send `include_volume_breakdown=true`.
4. `pools/multi` with 50 addresses → max accepted.
5. OHLCV `minute?aggregate=5&limit=36&include_empty_intervals=true` → shape and lag of last candle.
6. Trades → count, fields (`kind`, `volume_in_usd`, `block_timestamp`); compare with and without `include_anomalous=true`.
7. `top_holders?holders=40` and `holders_chart?days=7` for Solana.
8. Megafilter with Solana filters (liquidity, volume, age, sort) → param names and page size.
9. `new_pools` and `trending_pools` for Solana.
10. WebSocket connect + subscribe one token on `OnchainSimpleTokenPrice` for 2 minutes → message rate (to estimate credit cost).
11. Jupiter `GET /swap/v1/quote` with API key for $100 and $2,000 sells → `priceImpactPct`, `outAmount`, latency, rate-limit headers.
12. Solana RPC `getAccountInfo` jsonParsed on one SPL and one Token-2022 mint → authorities and extensions.
13. Telegram `setWebhook` with `secret_token` against the VPS URL.
14. Measure freshness: pool responses carry no data timestamp, so over 10 polls compare `last_trade_timestamp` (token endpoint with `include=top_pools`) and the latest trade `block_timestamp` with wall clock → documented source latency.

Any FAIL updates this file and the affected spec before dependent code is written.

**Run on 8 Dec (`pnpm verify:providers`):** items 1–9 and 14 pass; results are in §3.1 and sample responses in `fixtures/coingecko/verify/`. Item 14: on the busiest pool the newest trade was 2–10 s old (median 3–5 s); responses are cacheable for 10 s at the edge (`s-maxage=10`) and 30 s in clients. Still open: `is_honeypot` values other than `"unknown"`, and items 10–13.

**Run on 8 Dec (Task 1.7):** items 11 and 12 pass; results are in §3.2 and §3.3, samples in `fixtures/jupiter/verify/` and `fixtures/solana/verify/`. Still open: items 10 and 13.

---

## 7. Re-dated execution plan (7 days)

| Date (2026) | Focus | Exit criteria |
|---|---|---|
| **Tue 8 Dec** | Specs (this set) | Docs committed to `docs/`. |
| **Wed 9 Dec** | Foundation: monorepo, Docker Compose, Prisma, Redis/BullMQ, provider clients + rate limiter + credit governor, provider verification script, normalization, snapshot persistence, `POST /tokens/analyze` (raw data). Fixture recorder. | A Solana address is analyzed; normalized snapshots with source timestamps persist; verification checklist complete. |
| **Thu 10 Dec** | Scoring engine v1 (all three scores, overrides, confidence), RPC mint verification, Jupiter quotes, thesis generator, token analysis UI. | User inspects a token, sees scores, factors, risks, freshness, and can change position size. |
| **Fri 11 Dec** | Auth (email, wallet, Telegram login), watchlists, monitoring tiers + scheduler, risk rules, user alerts, dedup/cooldown, alert events + history UI. Megafilter-backed feed/screener. | A watched token triggers a deterministic alert from changing data. |
| **Sat 12 Dec** | Telegram linking + delivery + retries + logs; replay provider + scenario runner + simulation labelling; manual positions if stable. | A replayed deterioration reaches Telegram within the measured latency. |
| **Sun 13 Dec** | Claude explanations (alert + token), "Ask about this token"; beginner UX pass (labels, tooltips, onboarding); wallet holdings (read-only). | Risk event explained in plain language; flows usable by a newcomer. |
| **Mon 14 Dec** | Hardening: tests, stale/missing data states, failure drills, deploy to Vercel + VPS, README (live + replay + docker), demo recording. **Feature freeze 20:00 UTC.** | Judge can run from README; backup demo video recorded. |
| **Tue 15 Dec** | Buffer, fixes only, submit by 18:00 UTC. | Submitted. |

---

## 8. Documentation sequence and status

| Order | File | Status |
|---|---|---|
| 0 | `DECISIONS_AND_AUDIT.md` | **This file** |
| 1 | `SCORING_METHODOLOGY.md` | Draft v1 delivered |
| 2 | `MONITORING_ENGINE.md` | Draft v1 delivered |
| 3 | `DegenGuard_PRD_v1_0.md` (product, personas, journeys, data model, NFRs, release plan) | Draft v1 delivered |
| 4 | `DegenGuard_TDD_v1_0.md` (architecture, FRS, API contracts, routes, DFDs, traceability — replaces separate ARCHITECTURE.md and API_SPEC.md) | Draft v1 delivered |
| 5 | `DATABASE_SCHEMA.md` (full Prisma schema from PRD §14 + TDD §8) | Market data and system tables documented; grows with later tasks |
| 6 | `IMPLEMENTATION_PLAN.md` (task breakdown of TDD Appendix C) | Next |
| 7 | `CLAUDE.md` (coding rules for Claude Code) | Last |

Consistency rule: names of scores, factors, risk flags, alert types, queues, severities and lifecycle states are defined **once** — scoring terms in `SCORING_METHODOLOGY.md`, monitoring/alert terms in `MONITORING_ENGINE.md` — and referenced verbatim elsewhere.

---

## 9. Change log

| Date | Change |
|---|---|
| 2026-12-08 | Initial audit. Added C-1…C-5, verified provider facts, A-1…A-16, D-1…D-15, O-1…O-3, re-dated plan. |
| 2026-12-08 | Corrected §3.1, A-10 and §6 from the CoinGecko docs (pools/multi max 50, volume breakdown param, `label` field, candle and trade params, megafilter params). Not yet confirmed with a live key. |
| 2026-12-09 | Task 3.5: added D-91 to D-96. |
| 2026-12-09 | Task 3.6: added D-97 to D-104 and the budget question. |
| 2026-12-09 | Task 3.7: added D-105 to D-113. |
| 2026-12-09 | Task 3.8: added D-114 to D-124. |
| 2026-12-09 | Task 4.1: added D-125 to D-137. |
| 2026-12-09 | Task 4.2: added D-138 to D-145. |
| 2026-12-09 | Task 4.6: added D-176 to D-185. |
| 2026-12-09 | Task 4.7: added D-186 to D-193. |
| 2026-12-09 | Task 5.1: added D-194 to D-200. |
| 2026-12-09 | Task 5.2: added D-201 to D-206. |
| 2026-12-09 | Task 5.3: added D-207 to D-211. |
| 2026-12-09 | Task 5.4: added D-212 to D-216. |
| 2026-12-09 | Task 5.6: added D-217 and D-218. |
| 2026-12-09 | Task 5.7: added D-219 to D-223. |
| 2026-12-09 | UI redesign: added D-224 to D-228; D-73 light-theme clause superseded. |
| 2026-12-10 | Light mode: added D-229. |
| 2026-12-10 | Sign-in page redesign: added D-230. |
| 2026-12-10 | Task 6.3: added D-234 (replay needs DATA_MODE=replay; API refuses it in live mode). |
| 2026-12-10 | Token pictures: added D-235 (stored from CoinGecko token info, https only, initials as fallback). |
| 2026-12-11 | Fresh-clone README run: added D-236 (replayed tokens can be opened by their `SIM-` id). |
| 2026-12-10 | Task 6.3 (draft): added D-233 (production layout on the shared VPS). |
| 2026-12-10 | Task 6.2: added D-232 (interrupted replay runs). |
| 2026-12-10 | Task 6.1: added D-231; MONITORING §14 example and §17 test 1 corrected. |
| 2026-12-09 | Task 4.5: added D-164 to D-175. |
| 2026-12-09 | Task 4.4: added D-155 to D-163. |
| 2026-12-09 | Task 4.3: added D-146 to D-154. |
| 2026-12-09 | Task 3.4: added D-87 to D-90. |
| 2026-12-09 | Task 3.3: added D-84 to D-86. |
| 2026-12-09 | Task 3.2: added D-81 to D-83. |
| 2026-12-09 | Task 3.1: added D-77 to D-80. |
| 2026-12-09 | Task 2.9: added D-74 to D-76. |
| 2026-12-09 | Task 2.8: added D-72 and D-73. |
| 2026-12-09 | Task 2.7: added D-69 to D-71. |
| 2026-12-09 | Task 2.6: added D-67 and D-68. |
| 2026-12-09 | Task 2.5: added D-65 and D-66. |
| 2026-12-09 | Task 2.4: added D-60 to D-64; O-6 answered. |
| 2026-12-09 | Task 2.3: O-5 answered; added D-55 to D-59 and O-6. |
| 2026-12-09 | Task 2.2: added D-53, D-54 and O-5. |
| 2026-12-09 | Task 2.1: added D-49 to D-52. |
| 2026-12-09 | Task 1.9: added D-47 and D-48. |
| 2026-12-09 | Task 1.8: added D-41 to D-46. |
| 2026-12-09 | Owner answered O-4: the allowlist covers permanent delegate. |
| 2026-12-08 | Task 1.7: verified Jupiter and Solana RPC; updated §3.2, §3.3 and §6; added D-38 to D-40 and O-4. |
| 2026-12-08 | Task 1.6: verified CoinGecko with the hackathon key; updated §3.1 and §6; added D-37. |
| 2026-12-08 | Task 1.5: added D-33 to D-36. |
| 2026-12-08 | Task 1.4: added D-29 to D-32. |
| 2026-12-08 | Task 1.3: added D-26 to D-28 and DATABASE_SCHEMA.md. |
| 2026-12-08 | Task 1.2: added D-23 to D-25. |
| 2026-12-08 | Task 1.1: added D-16 to D-18 and D-20 to D-22; O-1 assumption updated to the actual first-commit date. |
| 2026-12-08 | PRD v1.0 and TDD v1.0 added. New provisional decisions recorded there: guest analysis allowed (TDD C10), Fastify API framework, opaque session cookies, scoring parameters not runtime-editable (TDD C12). |
