# DegenGuard — Monitoring & Alert Engine

**Status:** Implementation-ready draft. Intervals, caps and thresholds are **[PROVISIONAL]**; structure, semantics and invariants are binding.
**Depends on:** `DECISIONS_AND_AUDIT.md`, `SCORING_METHODOLOGY.md` (score kinds, flag codes, severities, thesis states).
**Consumed by:** `apps/worker`, `apps/api` (Telegram webhook, alert CRUD), `packages/market-data`, `packages/alerts`, `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPEC.md`.

---

## 1. Invariants

1. **Deterministic core.** Data collection, scoring, risk rules, alert evaluation and Telegram delivery never call the LLM. If Anthropic is down, every alert still fires and is delivered.
2. **Honest freshness.** We claim "updated every N seconds from CoinGecko" for the tier, never "real-time" or "tick-level". Every alert carries the source observation time and our detection time.
3. **No spam.** Every alert event has a unique dedup key; repeats are suppressed by edge-triggering, cooldowns and re-arm hysteresis.
4. **Evidence first.** Every alert event stores the observed values, thresholds, timestamps and snapshot IDs that caused it.
5. **Simulation is always labelled.** Replay/simulated data flows through the same pipeline but every derived row carries `is_simulated = true`, and every user-facing surface shows it.
6. **Budgeted.** All provider calls go through one rate limiter and one credit governor.

---

## 2. Provider abstraction

`packages/market-data` exposes interfaces; scoring and monitoring depend only on these.

```ts
interface MarketDataProvider {
  getTokenInfo(mint): Promise<NormalizedTokenInfo>;          // CG token info (+security, holders)
  getTokenPools(mint): Promise<NormalizedPool[]>;            // top pools
  getPools(poolAddresses: string[]): Promise<NormalizedPool[]>; // batched (pools/multi)
  getCandles5m(pool, limit): Promise<Candle[]>;
  getTrades(pool): Promise<Trade[]>;
  getTopHolders(mint, n): Promise<Holder[]>;
  getHolderCountSeries(mint, days): Promise<SeriesPoint[]>;
  discover(query: DiscoveryQuery): Promise<NormalizedPool[]>; // megafilter / new / trending
}
interface ChainProvider  { getMintSecurity(mint): Promise<MintSecurity>; getWalletHoldings(owner): Promise<Holding[]>; }
interface QuoteProvider  { getSellQuote(mint, amountBaseUnits, outputMint): Promise<Quote | null>; }
interface Clock          { now(): Date; }
```

Implementations:
- `Live*` — CoinGecko Pro REST (+ optional WebSocket), Solana RPC (Helius), Jupiter.
- `Replay*` — reads recorded fixtures and scenario scripts (§14); uses `ReplayClock`.
- `DATA_MODE=live|replay` selects implementations at process start. Replay never calls external APIs.

Every normalized object carries `Observed<T>` metadata (SCORING_METHODOLOGY §2.1). Validation with Zod happens **at the provider boundary**; a response failing validation is recorded as a provider error and yields `missing` values, never a crash.

---

## 3. Rate limiting and credit governor

### 3.1 Rate limiting
- One Redis token bucket per provider. CoinGecko: capacity = 80 % of the plan's per-minute limit read from `GET /key` at boot (default 400/min if the call fails). Jupiter and RPC: configured from Day-1 measurements.
- Every request, including failures, consumes a token (CoinGecko counts 4xx/5xx against the limit).
- On HTTP 429: honour `Retry-After` if present, otherwise pause that provider bucket for 30 s; jobs are re-queued with delay, not retried in a loop.

### 3.2 Credit governor
CoinGecko monthly credits are finite and shared by dev and prod (audit A-16). The governor keeps a Redis counter per UTC day.

- `cg.daily_credit_budget` setting (default **15,000**). Remaining Analyst credits through 31 Dec (~500k list) ≈ 21k/day; 15k leaves headroom for development and the demo.
- WebSocket messages count 0.1 credit each.
- Degradation ladder when daily usage crosses thresholds:

| Usage of daily budget | Action |
|---|---|
| < 70 % | Normal schedules |
| 70–85 % | Tier 3 refresh ×2 slower; discovery every 20 min |
| 85–95 % | Tier 3 paused; Tier 2 ×2 slower; no new discovery analysis |
| > 95 % | Only Tier 1 and user-initiated analysis; UI banner "Monitoring is running in reduced mode" |

Governor state is exposed at `GET /api/v1/system/status` and shown on an admin page.

### 3.3 Budget plan (default caps)

| Workload | Calls/day (approx.) |
|---|---|
| Discovery: megafilter every 10 min, new_pools every 10 min, trending every 15 min | ~390 |
| Candidate screening: ≤ 200 candidates/day × 2 calls | ~400 |
| Qualified full analysis: ≤ 60/day × 4 extra calls | ~240 |
| **Tier 1** (≤ 10 tokens): pools/multi every 30 s (1 call), candles every 5 min, trades every 5 min, token info every 30 min | ~9,100 |
| **Tier 2** (≤ 30 tokens): pools/multi every 2 min (2 calls), candles every 30 min, token info every 2 h | ~3,850 |
| **Tier 3** (≤ 30 tokens): pools/multi every 10 min, token info every 6 h | ~270 |
| **Total** | **~14,250** |

These numbers are recomputed by `scripts/budget.ts` from the live config so the doc and code cannot drift.

**Measured by `pnpm budget` (Task 3.6, 2026-12-09), caps 10 / 30 / 30, 2.5 pools per token:** tier 1 = 10,080 calls/day, tier 2 = 3,840, tier 3 = 528 (monitoring 14,448), discovery and screening = 1,030. **Total 15,478 calls/day, 103 % of the 15,000 budget at full caps** (it was 109 % with a tier 2 cap of 40). The table above undercounts because a token's liquidity and volume sum its deepest pools (SCORING §2.2), so every refresh must fetch each token's pools, and token info and holders cost two calls each. Below full caps the total fits (for example 5 / 20 / 15 tokens is well under budget; at 10 / 30 / 30 the plan is about 480 calls a day over, roughly six tier 2 tokens). At full caps the credit governor (§3.2) slows tiers 3 and 2 before the limit is reached. Tier 1 is never slowed.

---

## 4. Monitoring tiers

A token's tier is recomputed every minute by `tier-assigner` = the highest tier any reason gives it.

| Tier | Members | Pool refresh | Candles / trades | Token info + RPC security | Holders (top + chart) |
|---|---|---|---|---|---|
| **T1** | Tokens in an open manual/wallet position; tokens with an active `critical`/`high` risk event in the last 2 h; tokens in a running demo scenario | 30 s | 5 min / 5 min | 30 min | 1 h |
| **T2** | Tokens on any user's watchlist or with an active user alert | 2 min | 30 min / on risk trigger | 2 h | 6 h |
| **T3** | Published discovery tokens (`PUBLISHED` candidates) | 10 min | on demand | 6 h | on analysis only |
| **T4** | Other discovery candidates | Only via discovery sweeps | — | on screening | — |

Overflow: if T1 exceeds its cap, tokens with the most affected users and highest position value stay T1; the rest drop to T2 and the affected users see "Monitoring every 2 min (capacity limit)". Manually analyzed tokens with no watcher are not monitored after analysis.

**Risk-triggered refresh:** any rule in §7 that enters `candidate` state enqueues an immediate confirmation fetch (priority 1, 20 s delay) regardless of tier.

---

## 5. Pipeline and domain events

```
Scheduler (repeatable jobs per tier)
  └─ market-data: fetch → validate → normalize → persist snapshots
        emits SnapshotsPersisted{tokenId, poolIds, kinds, asOf}
  └─ token-analysis: build TokenObservationSet → compute scores, flags, thesis
        persists token_scores; emits ScoresUpdated{tokenId, prev, next}
        emits FlagsChanged{tokenId, added[], removed[]}
        emits ThesisStateChanged{thesisId, from, to}
  └─ risk-monitoring: evaluate system risk rules (§7) → RiskEventDetected
  └─ alert-processing: evaluate user alert definitions (§8) + fan out risk events
        dedup / cooldown / severity → AlertEventCreated
  └─ notifications: deliver web + Telegram → DeliveryRecorded
  └─ ai-insights (async, optional): explain AlertEvent / token → InsightCreated
```

Events are BullMQ jobs carrying IDs (not payloads); consumers reload rows from Postgres. All handlers are **idempotent** keyed on `(eventType, entityId, asOf)`.

Score recomputation runs on every T1/T2 pool refresh (cheap, pure), using the latest available inputs of each kind with their own freshness.

---

## 6. Queues and jobs

| Queue | Jobs | Priority (1 = highest) | Concurrency | Retry policy |
|---|---|---|---|---|
| `market-data` | `refresh-pools`, `refresh-candles`, `refresh-trades`, `refresh-token-info`, `refresh-holders`, `confirm-risk` | `confirm-risk` 1; T1 2; T2 3; T3 4 | 8 | 3 attempts, exponential 2 s → 8 s → 30 s, jitter; 429 handled by limiter (§3.1) |
| `token-analysis` | `score-token`, `analyze-token` (user-initiated, full fetch) | user-initiated 1; T1 2; others 3 | 4 | 2 attempts |
| `risk-monitoring` | `evaluate-risk` | 1 | 4 | 3 attempts |
| `alert-processing` | `evaluate-user-alerts`, `fanout-risk-event` | 1 | 4 | 3 attempts |
| `notifications` | `deliver-telegram`, `deliver-web` | critical 1; high 2; others 3 | 5 (Telegram limiter applies) | §11 |
| `discovery` | `sweep-megafilter`, `sweep-new-pools`, `sweep-trending`, `screen-candidate` | 5 | 2 | 2 attempts |
| `ai-insights` | `explain-alert`, `token-insight`, `market-summary` | 6 | 2 | 1 retry; 20 s timeout |
| `maintenance` | `assign-tiers`, `rollup-snapshots`, `prune-retention`, `outcome-ledger` | 7 | 1 | 2 attempts |

Failed jobs after final attempt go to a dead-letter list visible on the admin page. Repeatable-job keys include tier and token so re-scheduling never duplicates.

---

## 7. System risk rules

Evaluated per token after `ScoresUpdated`/`SnapshotsPersisted`. Rules use our snapshot history; thresholds are **[PROVISIONAL]** config, kept in `packages/risk-engine/src/config/rules.ts` so tuning them does not change the scoring version (DECISIONS D-107).

| Code | Detection | Corroboration | Severity |
|---|---|---|---|
| `R_LIQ_DROP_FAST` | Total liquidity ≤ 75 % of value 15 min earlier | Enter `candidate` → immediate `confirm-risk` fetch. Confirmed if still ≤ 75 %. | `high`; **`critical`** if ≤ 60 % or below $5,000 |
| `R_LIQ_DROP_SLOW` | Liquidity ≤ 60 % of 6 h max | Two consecutive refreshes | `high` |
| `R_LIQ_FLOOR` | Liquidity < $5,000 | Two consecutive refreshes | `critical` |
| `R_SELL_PRESSURE` | Sell share h1 ≥ 0.70 **and** seller surge ≥ 3 **and** price h1 ≤ −15 % | All three required | `high` |
| `R_PRICE_CRASH` | Price m15 ≤ −30 % | `volume.m15 > 0` and confirmation fetch | `high` |
| `R_LARGE_HOLDER_EXIT` | A holder with ≥ 5 % reduced balance ≥ 50 % between top-holder snapshots | Not a known pool/CEX address | `high` |
| `R_LARGE_SELL` | Single sell ≥ 5 % of liquidity in latest trades | — | `warning` |
| `R_AUTHORITY_CHANGE` | Mint/freeze authority changed revoked→active, or new Token-2022 critical extension | RPC re-check | `critical` |
| `R_NEW_CRITICAL_FLAG` | Any critical flag from SCORING_METHODOLOGY §5.1 newly present | — | `critical` |
| `R_SAFETY_DROP` | Safety fell ≥ 20 points within 1 h | Both scores confidence ≥ medium | `high` |
| `R_DATA_STALE` | T1 token has no fresh pool data for > 5 min | — | `info` (web only; Telegram only for position holders, once per hour) |

Rule states per `(tokenId, ruleCode)`: `clear → candidate → active → clear`. A risk event is created on transition to `active`, updated (not duplicated) on severity escalation, and resolved after the condition is clear for 2 consecutive evaluations.

Risk events are **token-level** (`risk_events`). They fan out to users as alert events when the user watches the token, holds a position, or has a `SAFETY_RISK` subscription (default on for every watched token).

---

## 8. User alert definitions

Stored in `alerts`; each has `type`, `params` (Zod-validated per type), `tokenId`, optional `positionId`, `mode` (`once` | `repeat`), `cooldownMinutes` (default 30), `channels` (`web`, `telegram`), `minSeverityForTelegram`, `status` (`ACTIVE`, `PAUSED`, `FIRED` [once-mode done], `DELETED`).

| Type | Params | Condition |
|---|---|---|
| `PRICE_ABOVE` / `PRICE_BELOW` | `priceUsd` | price crosses threshold |
| `PRICE_CHANGE` | `pct` (±), `window` ∈ m15,h1,h6,h24 | change ≥/≤ pct |
| `LIQUIDITY_BELOW` | `liquidityUsd` | liquidity < value |
| `LIQUIDITY_CHANGE` | `pct` (negative), `windowMinutes` ∈ 15,60,360 | from our series |
| `VOLUME_ABOVE` | `volumeUsd`, `window` ∈ h1,h24 | volume > value |
| `ENTRY_ZONE` | `low`, `high`, optional confirmations: `minVolumeAccel`, `minLiquidityUsd`, `minBuyShare`, `minSafety` | price in [low, high] **and** all chosen confirmations true |
| `TARGET_HIT` / `STOP_HIT` | position-linked `priceUsd` or `pnlPct` | from position entry price |
| `SCORE_THRESHOLD` | `score` ∈ entry,safety,exitability, `direction`, `value`, optional `positionSizeUsd` | score crosses value |
| `SAFETY_RISK` | `minSeverity` (default `high`) | receives fanned-out risk events |
| `THESIS_STATE` | `states[]` (default `WEAKENING`, `INVALIDATED`) | thesis state change |

Severity of user alerts: `SAFETY_RISK` inherits the risk event's; `STOP_HIT`, `LIQUIDITY_*` → `high`; others → `warning` (user may raise to `high`).

### 8.1 Evaluation semantics
- **Edge-triggered.** Stored per alert: `armed` (bool), `lastConditionValue`, `lastEvaluatedAt`, `epoch` (int). An event fires only on `false → true` while `armed`.
- **Re-arm hysteresis.** After firing, `armed = false`. Re-arms when the condition has been false **and** the value moved back past the threshold by `rearmMarginPct` (default 1 % for price, 5 % for liquidity/volume, 3 points for scores), then `epoch++`.
- **Mode `once`** sets alert `status = FIRED` after the first event.
- **Missing/stale data never fires an alert.** If required inputs are `missing`/`expired`, the evaluation result is `unknown` and the armed state is unchanged.
- Alerts are evaluated on every refresh of their token's tier.

---

## 9. Dedup, cooldown and escalation

- `dedupKey = sha256(source | sourceId | tokenId | epochOrRiskEventId | severity)` where `source` ∈ `user_alert`, `risk_event`. Unique constraint on `alert_events.dedup_key` → a duplicated job cannot create two events.
- **Cooldown:** a user alert cannot create a new event within `cooldownMinutes` of its previous event, even after re-arm.
- **Escalation bypasses cooldown:** a higher severity for the same risk event or alert creates a new event and marks the previous one `SUPERSEDED`.
- **Per-user Telegram throttle:** max 10 messages per user per 10 min; excess non-critical events are batched into one digest message ("3 more alerts — open DegenGuard"). Critical events are never batched.

---

## 10. Alert event lifecycle

```
OPEN ──user──▶ ACKNOWLEDGED
  │                 │
  ├── condition clear ×2 ──▶ RESOLVED
  ├── escalated ───────────▶ SUPERSEDED
  └── 24 h without update ─▶ EXPIRED
```

Each transition is timestamped. Resolution sends a Telegram message only for events that were delivered to Telegram at `high`/`critical` ("Liquidity on $XYZ has recovered to $140k").

Stored on every event: `severity`, `title`, `plainSummary`, `evidence` (JSON: metric, before, after, window, threshold, snapshot IDs, observedAt values), `suggestedAction` (fixed templates, never trade instructions — e.g. "Review your position", "Check the token page before adding more"), `sourceObservedAt`, `detectedAt`, `createdAt`, `isSimulated`.

---

## 11. Notification delivery

### 11.1 Web
In-app notification rows created with the event. The web app polls `GET /api/v1/notifications?since=` every 15 s (audit A-14). Unread badge + alert history page.

### 11.2 Telegram
- Sent by the worker via Bot API `sendMessage` (HTML parse mode, escaped).
- Retries: up to 4 attempts at 5 s, 30 s, 2 min, 10 min. HTTP 429 → wait `parameters.retry_after`. HTTP 403 (user blocked bot) → mark `telegram_connections.status = BLOCKED`, stop retrying, show a web banner. 400 → no retry, log.
- Global limiter ≤ 25 msg/s; per chat ≤ 1 msg/s.
- Every attempt is logged in `notification_logs` (channel, attempt, status, http code, error, latency).

### 11.3 Message format (beginner-readable)

```
🔴 CRITICAL · BONK-like token $XYZ
Liquidity fell 46% in 15 minutes ($182,400 → $98,500).

Why it matters: less liquidity means selling moves the price more.
For $500 the estimated loss when selling rose from 1.2% to 4.8%.

What you can do: review your position. DegenGuard never trades for you.
Data: CoinGecko onchain · observed 14:17 UTC · detected 14:17:41 UTC
Open analysis → https://…/t/{mint}
```

Severity markers: 🔴 critical, 🟠 high, 🟡 warning, ℹ️ info. Simulated events start with `[SIMULATION]`. No AI text in Telegram messages for the MVP (keeps delivery independent of the LLM); the web page shows the AI explanation when ready.

---

## 12. Telegram bot

- **Webhook** on the API: `POST /api/v1/telegram/webhook/{pathSecret}`; verify header `X-Telegram-Bot-Api-Secret-Token` equals `TELEGRAM_WEBHOOK_SECRET`; reject otherwise. Long-polling mode for local dev.
- **Linking:** web "Connect Telegram" → API creates 32-byte random token (store SHA-256 hash, 10 min TTL, single use) → deep link `https://t.me/{bot}?start={token}` → bot receives `/start {token}` → API links `chat_id` to the user and replies "Connected". Telegram Login Widget sign-in links automatically.
- **Commands:** `/start`, `/watch <mint>` (adds to default watchlist), `/analyze <mint>` (short score summary + link; rate-limited 5/min/user), `/alerts` (last 5 open events), `/settings` (link to web settings), `/stop` (pause Telegram delivery), `/help`.
- Unlinked users get only `/start`, `/help` and a prompt to link.

---

## 13. AI interplay

- `explain-alert` runs after `AlertEventCreated` with priority 6 and a 20 s timeout. Input: the event's evidence JSON, current score results, flags, timestamps. Output stored as `market_insights` linked to the event, with model ID and prompt version.
- If the job fails or times out, the event is unaffected; the web shows "Explanation unavailable".
- Per-user and global token budgets for Claude calls are enforced before enqueueing (details in API_SPEC / ARCHITECTURE).

---

## 14. Replay and demo scenarios

**Recorder:** `pnpm record --mint <addr> --minutes 60 --tier 1` polls the live providers on the T1 schedule and writes raw responses with fetch timestamps to `fixtures/recordings/<mint>/<startIso>/` (API keys never written). These are real CoinGecko/Jupiter/RPC responses.

**Scenario files** (`fixtures/scenarios/*.yaml`) layer transformations on a recording, e.g.:

```yaml
name: liquidity-drain-demo
base: fixtures/recordings/<mint>/<startIso>
token_label: "DEMO-SIM"           # replaces symbol in UI; mint prefixed "SIM-"
speed: 10                          # 10x clock
steps:
  - at: "00:06:00"  multiply: { liquidityUsd: 0.55 }      # triggers R_LIQ_DROP_FAST
  - at: "00:06:30"  set:      { sellShareH1: 0.78, sellerSurge: 8, priceChangeH1: -22 }
  - at: "00:08:00"  multiply: { liquidityUsd: 0.6 }
```

Rules:
- Replay runs the **same** normalize → score → risk → alert → notify pipeline; only providers and clock differ.
- Tokens, snapshots, scores, risk events, alert events and notifications created in replay have `is_simulated = true`; simulated tokens use a `SIM-` identifier and never appear in live feeds, screeners or the outcome ledger.
- UI shows a persistent "SIMULATION" banner on simulated tokens; Telegram messages are prefixed `[SIMULATION]`.
- An admin endpoint starts/stops scenarios (`POST /api/v1/admin/replay/{scenario}/start`), protected by an admin role.
- Pure-recording replay (no transformation steps) is labelled "Recorded data from {date}" rather than "Simulation".

Required scenarios for Day 5 tests and the demo: `liquidity-drain-demo`, `sell-pressure-spike`, `authority-anomaly` (simulated authority re-enable), `stale-provider` (provider returns errors for 6 min), `telegram-outage` (bot API 500s then recovers).

---

## 15. Observability and latency

Each alert event records:
- `sourceObservedAt` (provider timestamp or fetch time),
- `ingestedAt` (snapshot persisted),
- `evaluatedAt` (rule/alert evaluation),
- `createdAt` (event row),
- per-channel `deliveredAt` (from `notification_logs`).

Derived metrics (Prometheus-style counters/histograms exposed at `/metrics` on the worker, or logged as JSON if time is short): **source latency** (`ingestedAt − sourceObservedAt`), **processing latency** (`createdAt − ingestedAt`), **delivery latency** (`deliveredAt − createdAt`), provider error rate, 429 count, credits used today, queue depth per queue, dead-letter count.

Structured JSON logs (pino) with `jobId`, `tokenId`, `userId` (never secrets, never full API URLs containing keys).

---

## 16. Failure modes

| Failure | Behaviour |
|---|---|
| CoinGecko 5xx/timeouts | Retry per §6; inputs go stale → confidence falls → `DATA_STALE` after 5 min for T1; no false alerts (missing data never fires). |
| CoinGecko 429 | Pause bucket per §3.1; degrade per governor. |
| Credits exhausted | Governor > 95 % mode; banner; analysis of new tokens returns 503 with "Data budget reached for today". |
| Jupiter unavailable | Exitability falls back to `amm_estimate` with lower confidence. |
| RPC unavailable | Authority from CoinGecko, note "not verified onchain". |
| Anthropic unavailable | No explanations; everything else unaffected. |
| Telegram unavailable | Retries; events remain visible in web; delivery logs show failures. |
| Redis down | Worker stops scheduling; API still serves cached reads from Postgres; health check fails loudly. |
| Postgres down | API and worker unhealthy; no partial writes. |
| Worker crash mid-job | BullMQ retries; idempotent handlers + dedup keys prevent duplicates. |

---

## 17. Acceptance tests (map to handoff §16)

1. Replay `liquidity-drain-demo`: `R_LIQ_DROP_FAST` goes `candidate` → confirmed → `critical`; one Telegram message; Exitability drops (Safety is capped only when a critical flag applies, and the demo's 45 % drop is below the 50 % of `LIQUIDITY_COLLAPSE`, D-231); event evidence lists before/after values and snapshot IDs.
2. Same scenario run twice → still exactly one event per dedup key.
3. Price enters a configured `ENTRY_ZONE` with confirmations → one `warning` event; leaving and re-entering within cooldown → no new event; after re-arm and cooldown → new event.
4. Missing pool data during a threshold window → no alert, armed state unchanged.
5. Condition clears for 2 evaluations → event `RESOLVED`, resolution message sent for critical/high.
6. AI provider disabled → steps 1–5 pass unchanged.
7. Telegram returns 429 then 200 → one delivered message, two log rows; 403 → connection marked `BLOCKED`.
8. Credit governor at 90 % → T3 jobs paused, T1 continues.
9. All simulated rows have `is_simulated = true`; live feed query returns none of them.
10. Measured latencies are recorded and visible on the admin page.

---

## 18. Open items

| Item | Tag |
|---|---|
| WebSocket message rate per token (decides whether WS replaces 30 s polling for T1 price) | VERIFY-D1 |
| `pools/multi` takes at most 50 addresses | Verified 8 Dec |
| Newest trade 2–10 s old on a busy pool; responses cacheable for 10–30 s | Measured 8 Dec |
| Hackathon key: 500,000 credits/month, 500 calls/min; `cg.daily_credit_budget` stays 15,000 | Verified 8 Dec |
