# DegenGuard --- Project Handoff & Product/Technical Plan

**Document purpose:** Canonical handoff for continuing DegenGuard
development in Claude.\
**Status:** Product direction and high-level architecture agreed;
implementation specifications still need to be formalized and
validated.\
**Product:** Solana Trading Intelligence Platform\
**Tagline:** Know when to enter. Know when to exit. Know when to stay
away.

------------------------------------------------------------------------

## 1. Product overview

DegenGuard helps Solana traders make better entry and exit decisions and
identify deteriorating token conditions, especially risks that may
precede rug pulls, liquidity collapses, or other adverse market events.

It is an intelligence and monitoring product, not an automated trading
terminal. It should explain opportunities, quantify risks, identify what
invalidates a trading thesis, and continuously monitor those conditions.

### Product positioning

**DegenGuard --- Solana Trading Intelligence Platform**

Core promise: - Understand whether a token's current setup is worth
investigating. - Understand the risks before entering. - Monitor
conditions after entry. - Receive actionable warnings when the original
thesis weakens or market conditions deteriorate.

DegenGuard must not simply recommend buying because price is rising.
Momentum must be evaluated alongside liquidity, security, market
structure, and exitability.

### Product principles

1.  **Evidence before claims:** Every score, signal, and alert must be
    backed by observable data.
2.  **Explainability:** Users should be able to see why a score or
    recommendation exists.
3.  **Risk-aware intelligence:** A strong momentum score must never
    conceal critical security or liquidity risks.
4.  **Freshness transparency:** Show data timestamps and stale/missing
    indicators.
5.  **No false certainty:** Scores are indicators, not probabilities or
    guarantees.
6.  **User-controlled execution:** DegenGuard does not execute trades or
    custody assets.
7.  **Wallet is optional:** Core monitoring must work without connecting
    a wallet.
8.  **Resilient monitoring:** Critical deterministic alerts must work
    even if the AI service is unavailable.

------------------------------------------------------------------------

## 2. Confirmed product decisions

These decisions have been explicitly agreed and should be treated as the
current product direction unless the product owner changes them.

  -----------------------------------------------------------------------
  Area                                Decision
  ----------------------------------- -----------------------------------
  Chain                               Solana first

  Monitoring                          Automatically discovered
                                      opportunities and manually added
                                      tokens

  Wallet                              Optional connection; token
                                      monitoring works without a wallet

  Discovery                           Curated opportunity feed,
                                      AI-generated insights, and advanced
                                      market screener

  Trading autonomy                    Alerts and recommendations only;
                                      users execute trades

  Platforms                           Web application and Telegram alerts

  Audience                            Broad Solana trader audience:
                                      memecoin, DeFi, emerging-token, and
                                      other traders

  Architecture direction              Modular monolith with event-driven
                                      background workers

  Primary market data                 CoinGecko / GeckoTerminal data,
                                      supplemented by Solana and DEX
                                      sources where needed

  AI role                             Explain grounded metrics and
                                      events; do not invent market facts

  Trading/custody                     No automated trading, private-key
                                      collection, or custody
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 3. Core product pillars

### 3.1 Entry Intelligence

Help users evaluate whether a token's current market setup is favorable
enough to investigate.

Capabilities: - Entry Score. - Momentum and volume confirmation. -
Liquidity health. - Market structure indicators. - Configurable entry
zones. - Confirmation conditions. - Clear invalidation conditions.

### 3.2 Exit Intelligence

Help users understand whether their position remains reasonably
exit-able and whether conditions suggest reducing exposure or taking
profit.

Capabilities: - Position-size-aware exitability estimates. - Expected
price impact and slippage where reliable quotes are available. -
Liquidity deterioration monitoring. - Unusual selling and volume
behavior. - User-defined profit targets and risk limits. - Thesis
invalidation alerts.

### 3.3 Risk Intelligence

Identify observable token, pool, and market risks.

Potential indicators: - Mint/freeze authority status, where available. -
Holder concentration and distribution. - Liquidity depth and changes. -
Pool age and characteristics. - Unusual selling. - Abnormal price/volume
behavior. - Liquidity withdrawals. - Data anomalies or missing critical
information.

### 3.4 Position Monitoring

Allow users to monitor positions whether or not they connect a wallet.

Capabilities: - Manual positions with entry price and quantity. -
Optional read-only wallet connection. - Position-specific exitability. -
Profit target and risk thresholds. - Watchlists and alert
configuration. - Telegram notifications.

### 3.5 Market Intelligence

Help users discover tokens and understand broader market changes.

Capabilities: - Curated opportunity feed. - Advanced screener. -
Token-specific AI insights. - Market-wide insight summaries. - Saved
filter presets.

------------------------------------------------------------------------

## 4. Discovery experiences

All three discovery experiences are required in the product direction.
They must use one shared discovery and intelligence pipeline rather than
three separate scoring systems.

### 4.1 Curated opportunity feed

Automatically surface candidate tokens that meet configurable criteria.

Suggested feed categories: - All - Emerging - Momentum - Liquidity
growth - Established

Suggested sort options: - Entry Score - Safety Score - Liquidity -
Volume growth - Recently discovered

Suggested filters: - Minimum liquidity - Minimum volume - Pool age -
Market cap, when reliable data exists - Minimum Entry Score - Minimum
Safety Score - Exclude critical security warnings - Token category or
market segment

Important: A token with high momentum but low Safety Score must not be
promoted as a safe opportunity. The feed should communicate the
trade-off clearly.

### 4.2 AI-generated market insights

Generate evidence-based observations about: - A token's unusual volume
change. - Liquidity growth or withdrawal. - Unusual buying or selling
activity. - Changes in holder distribution. - Market or sector
rotation. - A material change in Entry, Safety, or Exitability Score.

Hackathon/MVP scope: - Token-specific insights. - One market-wide
summary/report. - Explain why an event matters and what evidence
supports it.

Later: - Personalized insights based on watchlists, positions, and saved
preferences.

AI must only use structured, timestamped metrics supplied by the
intelligence layer. It must not invent prices, percentages, holder
counts, or causal explanations.

### 4.3 Advanced market screener

Allow users to combine filters such as: - Minimum liquidity. - Minimum
volume. - Minimum Entry Score. - Minimum Safety Score. - Minimum pool
age. - Liquidity stability. - Positive volume trend. - No critical
security flags.

Users should be able to save presets and optionally receive
notifications when new tokens match.

Do not attempt to fully analyze every token on Solana at high frequency.
Use staged candidate discovery, filtering, prioritization, caching, and
rate limits.

### 4.4 Shared discovery pipeline

``` text
CoinGecko / GeckoTerminal / Solana data
                 |
          Candidate discovery
                 |
        Initial eligibility filter
                 |
       Market data normalization
                 |
       Indicators and intelligence
                 |
      Entry / Safety / Exitability
                 |
       Candidate qualification
                 |
     +-----------+-----------+
     |           |           |
 Curated feed  AI insights  Screener
     |           |           |
     +-----------+-----------+
                 |
          Watchlists / alerts
                 |
          Continuous monitoring
```

------------------------------------------------------------------------

## 5. Scores and intelligence methodology

DegenGuard should maintain separate, explainable scores. They must not
be collapsed into one opaque score.

### 5.1 Entry Score (0--100)

Measures the quality of the observable market setup, not the probability
that price will rise.

Initial proposed factor weights (to be validated): - Price momentum:
25% - Volume confirmation: 20% - Liquidity health: 20% - Market
structure: 15% - Holder behavior: 10% - Volatility suitability: 10%

Each factor needs: - Definition. - Input fields and source. -
Normalization method. - Weight. - Missing-data behavior. - Freshness
requirement. - Tests against known and replayed datasets.

### 5.2 Safety Score (0--100)

Higher means safer according to the available evidence. It is not a
guarantee that a token is safe.

Initial proposed factor weights (to be validated): - Token
authority/security indicators: 25% - Holder concentration: 20% -
Liquidity integrity: 25% - Trading behavior: 15% - Pool characteristics:
15%

The system must distinguish: - Confirmed risk. - Warning. - Unknown /
unavailable. - Stale data.

Missing information must not silently be treated as either safe or
unsafe. Confidence should fall when important data is unavailable.

### 5.3 Exitability Score (0--100)

Measures how easily a specified position size could be exited under
current conditions.

Inputs may include: - Position size. - Pool liquidity and depth. -
Expected price impact. - Slippage from a real DEX quote, when
available. - Recent trading volume. - Liquidity changes. - Alternate
pools and routes, where available.

This score must be **position-size-aware**. A token may be exit-able for
a small position but not for a large one.

Do not estimate exitability by simply dividing position size by total
liquidity. Use pool depth and executable quote data where possible. If a
reliable quote cannot be obtained, label the estimate and lower
confidence.

### 5.4 Initial score interpretation

      Score Interpretation
  --------- ---------------------------------------------
    80--100 Favorable according to available indicators
     65--79 Relatively favorable
     45--64 Caution
     25--44 High risk / weak setup
      0--24 Very high risk / very weak setup

These bands are provisional. Scores are not probabilities, guarantees,
or validated predictions.

### 5.5 Score requirements

-   Expose factor-level breakdowns and contributions.
-   Include confidence and data quality.
-   Include source timestamps and freshness.
-   Version the scoring methodology.
-   Store historical score snapshots.
-   Make hard security/liquidity overrides explicit.
-   Do not let positive momentum cancel a critical risk.
-   Handle missing data explicitly.
-   Test formulas with fixtures and historical/replayed market data.
-   Track later outcomes to evaluate signal usefulness and false
    positives.

### 5.6 Dynamic trading thesis

Every generated setup should record: - Why the setup was generated. -
Supporting evidence. - Entry zone or conditions. - Confirmation
conditions. - Potential targets, where supported. - Invalidation
conditions. - Data used and timestamps. - Scoring methodology version.

The monitoring engine should watch the thesis conditions and alert when
the setup materially strengthens or weakens.

### 5.7 Adaptive entry zones

Users can define a preferred price range and confirmation conditions,
such as: - Price enters the configured zone. - Volume exceeds a
configured threshold. - Liquidity remains above a threshold. - Buy
pressure or market structure confirms. - Safety Score remains above a
minimum.

This is not a promise to predict the exact low. It is a configurable
condition-based alert system.

------------------------------------------------------------------------

## 6. User journeys

### Journey A: Discover and evaluate

1.  User opens the opportunity feed.
2.  User filters or sorts candidates.
3.  User opens a token analysis page.
4.  User reviews Entry, Safety, and Exitability Scores.
5.  User inspects factor breakdowns, risks, and data freshness.
6.  User reviews the proposed setup and invalidation conditions.
7.  User adds the token to a watchlist.
8.  User configures alerts and optionally links Telegram.

### Journey B: Analyze a token the user already knows

1.  User pastes a Solana token address.
2.  Backend validates the address and retrieves supported token/pool
    data.
3.  Intelligence engine calculates scores and risks.
4.  UI presents available data, missing indicators, confidence, and
    timestamps.
5.  User adds the token to a watchlist and configures alerts.

### Journey C: Monitor a manually entered position

1.  User adds token, entry price, quantity, and optional purchase date.
2.  User configures targets and risk thresholds.
3.  DegenGuard monitors market conditions.
4.  Exitability is calculated relative to the position size.
5.  Relevant alerts are delivered through the web app and Telegram.

### Journey D: Monitor a wallet

1.  User optionally connects a Solana wallet.
2.  Connection is read-only.
3.  User selects holdings to monitor.
4.  Position data is derived only where reliable transaction/history
    data is available.
5.  Incomplete cost basis or history must be labelled as incomplete.

Never request or store seed phrases or private keys. Wallet connection
is not a prerequisite for the product.

------------------------------------------------------------------------

## 7. Technical architecture

### 7.1 Architecture direction

Use a **modular monolith with event-driven background workers** for the
MVP. Do not start with microservices.

Why: - Faster implementation and debugging. - Shared types and
validation. - Clear module boundaries without distributed-system
overhead. - Background workers can scale independently later.

### 7.2 Proposed stack

  Layer             Technology
  ----------------- ------------------------------------------------------------
  Web frontend      Next.js + TypeScript
  Backend API       Node.js + TypeScript
  Database          PostgreSQL
  ORM               Prisma
  Queue and cache   Redis + BullMQ
  Market data       CoinGecko / GeckoTerminal APIs
  Chain data        Solana RPC and relevant DEX data/quote sources
  Notifications     Telegram Bot API + in-app notifications
  AI                LLM with structured inputs/tool calling
  Validation        Zod
  Monorepo          pnpm workspaces + Turborepo
  Wallet            Solana wallet adapter / wallet-standard-compatible tooling

Use REST endpoints for the initial API. GraphQL is not required for the
MVP.

### 7.3 High-level architecture

``` text
                  +----------------------+
                  |    Next.js Web App   |
                  +----------+-----------+
                             |
                             v
                  +----------------------+
                  |      Backend API     |
                  | Auth / Tokens /      |
                  | Discovery / Alerts / |
                  | Positions / AI       |
                  +----------+-----------+
                             |
             +---------------+----------------+
             |               |                |
             v               v                v
        PostgreSQL         Redis          External APIs
        + Prisma           + BullMQ       CoinGecko
             ^               |             Solana RPC
             |               |             DEX quotes
             |               v
             |        +---------------+
             +--------| Worker process|
                      | Discovery     |
                      | Market data   |
                      | Scoring       |
                      | Risk monitor  |
                      | Notifications |
                      +-------+-------+
                              |
                       +------+------+
                       | Telegram Bot|
                       +-------------+
```

### 7.4 Suggested monorepo

``` text
degenguard/
├── apps/
│   ├── web/
│   ├── api/
│   ├── worker/
│   └── telegram-bot/
├── packages/
│   ├── database/
│   ├── shared/
│   ├── validation/
│   ├── market-data/
│   ├── solana/
│   ├── indicators/
│   ├── scoring/
│   ├── risk-engine/
│   ├── signals/
│   ├── alerts/
│   └── ai/
├── infrastructure/
│   ├── docker/
│   └── scripts/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── SCORING_METHODOLOGY.md
│   ├── MONITORING_ENGINE.md
│   ├── API_SPEC.md
│   ├── IMPLEMENTATION_PLAN.md
│   └── ...
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

This is a proposed layout, not a mandate to create every package before
there is code. Keep modules cohesive and avoid empty abstractions.

------------------------------------------------------------------------

## 8. Market data strategy

### 8.1 CoinGecko / GeckoTerminal data

The intended data sources include relevant supported endpoints for: -
Token metadata and token information. - Top pools. - Pool OHLCV. - Token
OHLCV. - Recent trades. - Top holders. - Holder history. - New pools. -
Trending pools. - Broad pool/token filtering (for example, supported
Megafilter capabilities).

Exact endpoint availability, rate limits, freshness, and plan
entitlements must be verified against the current CoinGecko
documentation and the hackathon's actual API access before
implementation.

The hackathon information supplied by the user indicated Analyst-plan
access for registered builders through **31 December 2026**. Confirm
this entitlement and applicable limits rather than assuming every
endpoint is included.

### 8.2 Data normalization

Do not make scoring modules depend directly on raw CoinGecko response
shapes.

Create an internal normalized data model for: - Token metadata. - Pools
and trading pairs. - Price and OHLCV candles. - Volume and trade
activity. - Liquidity/depth. - Holder distribution. - Security/authority
information. - Source metadata and observed timestamps.

Each normalized observation should preserve: - Source/provider. - Source
observation time, if available. - Ingestion time. - Relevant token/pool
identifier. - Data quality or confidence. - Whether the value is
missing, stale, estimated, or directly observed.

### 8.3 Collection strategy

-   Token metadata/security: on initial analysis and periodic refresh.
-   Historical OHLCV: initial backfill where permitted, then incremental
    updates.
-   Price/trades/liquidity: use streaming where the subscribed endpoint
    supports it; otherwise use prioritized polling.
-   Holder distribution: periodic and risk-triggered refresh.
-   Wallet holdings/history: on demand or for selected connected
    wallets.
-   Discovery: use provider-supported candidate endpoints, then apply
    local eligibility filters.

Do not claim tick-level monitoring if the provider data is delayed or
polling-based. Show freshness and source latency honestly.

### 8.4 Rate limits and resilience

-   Keep API credentials server-side.
-   Cache responses based on endpoint-specific freshness.
-   Batch requests where supported.
-   Apply per-provider rate limiting.
-   Prioritize active positions and critical risk monitoring.
-   Retry transient failures with backoff.
-   Avoid retry storms.
-   Record provider errors and missing data.
-   Degrade gracefully when a source is unavailable.

------------------------------------------------------------------------

## 9. Database design --- logical entities

The following is an initial logical model. The exact Prisma schema,
constraints, indexes, enums, and relation cardinalities still need to be
designed.

### User and integrations

-   `users`
-   `user_settings`
-   `wallet_connections`
-   `telegram_connections`

### Token and market data

-   `tokens`
-   `pools`
-   `token_snapshots`
-   `pool_snapshots`
-   `ohlcv_candles` (recommended if historical candle storage is needed)
-   `holder_snapshots` (recommended if holder history is persisted)

### Intelligence

-   `token_scores`
-   `score_components`
-   `trading_signals`
-   `trading_theses`
-   `risk_events`
-   `market_insights`

### Discovery

-   `discovery_candidates`
-   `screening_presets`

### User tracking

-   `watchlists`
-   `watchlist_tokens`
-   `positions`

### Alerts and delivery

-   `alerts`
-   `alert_events`
-   `notification_logs`

Important schema requirements: - Store `scoring_version`. - Store source
and observation timestamps. - Keep alert definitions separate from alert
events. - Keep positions independent of wallet connection. - Manual
tokens must be analyzable without a discovery-candidate record. - Use
unique constraints to avoid duplicate token/pool records. - Index token
address, pool address, timestamps, user IDs, active alerts, and worker
lookup fields. - Use appropriate numeric/decimal types for prices,
quantities, and liquidity; avoid floating-point money calculations. -
Define retention/partitioning strategy for high-volume snapshots. -
Record audit history for important user configuration changes where
appropriate.

### Discovery candidate lifecycle

``` text
Discovered
    |
Screening
    |
    +------> Rejected
    |
 Qualified
    |
 Analyzed
    |
 Published
    |
 Expired / Rejected
```

A rejected or expired token may become eligible again if market
conditions materially change. Manual token analysis must remain
independent of this lifecycle.

------------------------------------------------------------------------

## 10. API design

Base path: `/api/v1`

Initial proposed endpoints:

### Tokens

-   `POST /tokens/analyze`
-   `GET /tokens/:address`
-   `GET /tokens/:address/scores`
-   `GET /tokens/:address/history`

### Discovery

-   `GET /discovery/feed`
-   `GET /discovery/insights`
-   `GET /discovery/screener`
-   `POST /discovery/presets`
-   `GET /discovery/presets`
-   `PATCH /discovery/presets/:id`
-   `DELETE /discovery/presets/:id`

### Watchlists

-   `GET /watchlists`
-   `POST /watchlists`
-   `POST /watchlists/:id/tokens`
-   `DELETE /watchlists/:id/tokens/:address`

### Positions

-   `GET /positions`
-   `POST /positions`
-   `GET /positions/:id`
-   `PATCH /positions/:id`
-   `DELETE /positions/:id`

### Alerts

-   `GET /alerts`
-   `POST /alerts`
-   `GET /alerts/:id`
-   `PATCH /alerts/:id`
-   `DELETE /alerts/:id`
-   `GET /alerts/events`

### Integrations

-   `POST /telegram/link`
-   Telegram webhook endpoint, secured independently.
-   `POST /wallet/connect`
-   `GET /wallet/holdings`

### AI

-   `POST /ai/analyze`

API requirements: - Validate inputs and outputs with shared Zod
schemas. - Use consistent error response structures. - Authenticate and
authorize all user-owned resources. - Apply rate limits to expensive
analysis and AI endpoints. - Validate Solana addresses. - Do not expose
provider API keys. - Keep Telegram webhook verification and bot secrets
secure. - Return source timestamps, freshness, confidence, and
missing-data information with analysis responses.

------------------------------------------------------------------------

## 11. Monitoring and alert engine

### 11.1 Event-driven flow

``` text
Market data received
        |
Normalize and validate
        |
Persist snapshots
        |
Calculate indicators
        |
Update scores and thesis state
        |
Evaluate alert conditions
        |
Assign severity
        |
Deduplicate / cooldown
        |
Create alert event
        |
Queue notification
        |
Web + Telegram delivery
        |
Record delivery result
```

### 11.2 Alert categories

-   Price alerts.
-   Entry-zone alerts.
-   Exit/target alerts.
-   Liquidity alerts.
-   Security alerts.
-   Trading-behavior alerts.
-   Score-change alerts.
-   Thesis invalidation alerts.

Illustrative condition (not a finalized threshold): liquidity falls by
25% within 15 minutes. Thresholds must be configurable and validated
against data behavior.

### 11.3 Alert quality

-   Require corroborating indicators for high-severity risk alerts where
    appropriate.
-   Avoid triggering on one isolated noisy metric.
-   Use deduplication and cooldowns.
-   Track alert lifecycle: active, acknowledged, resolved, expired, or
    superseded as appropriate.
-   Include evidence, timestamp, severity, affected token/pool, and
    suggested user action.
-   Do not state that a rug pull is certain. Describe observed
    conditions and risk.
-   Record false positives and missed events for later tuning.

### 11.4 Queue design

Suggested BullMQ queues: - `discovery` - `market-data` -
`token-analysis` - `risk-monitoring` - `position-monitoring` -
`alert-processing` - `notifications` - `ai-insights`

Prioritize critical risk events over routine discovery and AI report
generation.

### 11.5 Monitoring tiers

1.  Critical risk events and active positions --- highest available
    refresh frequency.
2.  User watchlists.
3.  Qualified opportunities.
4.  General discovery candidates.

Actual refresh intervals must be determined by provider limits, endpoint
freshness, and available infrastructure. Do not hardcode unrealistic
polling frequencies.

### 11.6 Telegram bot

Initial commands: - `/start` - `/watch` - `/analyze` - `/alerts` -
`/settings` - `/help`

The user must initiate a private bot conversation before the bot can
send private messages. Link Telegram accounts using a short-lived,
single-use verification token. Protect webhook endpoints and bot
credentials. Record notification delivery attempts and failures.

Critical risk detection must not rely on the LLM.

------------------------------------------------------------------------

## 12. AI analyst requirements

The AI analyst is an explanation layer over structured intelligence, not
the source of truth.

Example questions: - Why did this token's Entry Score change? - What are
the main risks right now? - What changed in the last 30 minutes? - Can
current liquidity support my position size? - Which conditions would
invalidate this setup? - Explain this alert in plain language.

Requirements: - Supply only structured, timestamped data and calculated
indicators. - Require the model to distinguish observed facts from
interpretation. - Require explicit uncertainty when data is missing or
stale. - Do not allow the model to fabricate figures or cite unsupported
causes. - Keep critical alerts and deterministic score calculations
outside the LLM. - Store prompts/model versions and relevant input
references for debugging where appropriate. - Apply token/user-level
rate limits and cost controls.

------------------------------------------------------------------------

## 13. MVP scope and prioritization

### Must ship

1.  Solana token search by contract address.
2.  Token and pool analysis using available data.
3.  Entry, Safety, and Exitability scores with factor breakdowns.
4.  Trading setup with entry conditions and invalidation.
5.  Watchlists.
6.  Custom price, liquidity, and volume alerts.
7.  Risk monitoring for liquidity deterioration and abnormal selling,
    subject to available data.
8.  Telegram linking and alert delivery.
9.  AI explanation of scores and events.
10. At least one working discovery experience, with the product
    direction supporting the feed, insights, and screener.

### Stage carefully if time is limited

-   Manual position tracking.
-   Advanced screener presets.
-   Market-wide AI reports.
-   Wallet integration.

Wallet support is part of the product direction but must not delay the
core working intelligence and alert loop during a short hackathon.

### Postpone

-   Automated trading.
-   Copy trading.
-   Custody.
-   Advanced portfolio PnL.
-   Multi-chain support.
-   Sophisticated wallet profiling.
-   Autonomous agents.
-   ML price-prediction models.
-   Elaborate personalized AI reports.

### Priority under severe time pressure

1.  Token analysis and three scores.
2.  Manual token monitoring.
3.  Risk detection and Telegram alerts.
4.  One functioning discovery experience.
5.  Advanced screener.
6.  Wallet connection.
7.  Elaborate AI reports.

A narrow end-to-end working product is better than many incomplete
screens.

------------------------------------------------------------------------

## 14. Five-day hackathon execution plan

### Day 1 --- Foundation and data

-   Create monorepo and app skeleton.
-   Set up PostgreSQL, Prisma, Redis, and BullMQ.
-   Configure environment variables and secrets.
-   Integrate CoinGecko endpoints actually available to the project.
-   Build token/pool normalization.
-   Persist snapshots and timestamps.
-   Add basic token address analysis endpoint.
-   Verify rate limits and data freshness.

**Day 1 exit criteria:** A valid Solana token address can be analyzed
and supported market data is persisted with source timestamps.

### Day 2 --- Intelligence and discovery

-   Implement indicator calculations.
-   Implement initial Entry, Safety, and Exitability score versions.
-   Add missing-data and confidence handling.
-   Implement hard risk overrides.
-   Build token analysis UI.
-   Build a basic curated opportunity feed or screener.
-   Generate explainable trading setup and invalidation conditions.

**Day 2 exit criteria:** A user can inspect a token, understand its
scores, see key risks, and save it.

### Day 3 --- Monitoring and alerts

-   Implement watchlists.
-   Implement market-data worker scheduling.
-   Implement price, liquidity, and volume conditions.
-   Implement risk-event evaluation.
-   Add deduplication and cooldown.
-   Persist alert events and status.
-   Add alert history UI.
-   Add basic manual position support if core work is stable.

**Day 3 exit criteria:** A watched token can trigger a deterministic
alert based on changing data.

### Day 4 --- Telegram and AI

-   Implement Telegram account linking.
-   Deliver alert messages to Telegram.
-   Add retries and delivery logs.
-   Implement AI explanation endpoint using structured evidence.
-   Add token-specific insights.
-   Add market-wide insight only if core flows are stable.
-   Add optional wallet integration only if it does not threaten the
    core demo.

**Day 4 exit criteria:** A risk event can reach the user through
Telegram and be explained by the AI layer.

### Day 5 --- Validation and demo

-   Test end-to-end flows.
-   Validate score calculations and edge cases.
-   Test stale and missing provider data.
-   Test Telegram failure/retry behavior.
-   Replay controlled market deterioration scenarios.
-   Improve loading, empty, error, and stale-data states.
-   Prepare a stable demo environment.
-   Record backup demo footage if needed.

**Day 5 exit criteria:** The complete core flow works reliably and can
be demonstrated without depending on a live market event.

------------------------------------------------------------------------

## 15. Three-minute demo narrative

### 0:00--0:40 --- Discover

-   Open the opportunity feed.
-   Select a candidate token.
-   Show Entry, Safety, and Exitability Scores.
-   Explain one positive indicator and one risk.

### 0:40--1:15 --- Evaluate and monitor

-   Open token analysis.
-   Show setup, entry conditions, and invalidation.
-   Add token to watchlist.
-   Link Telegram or show an already linked demo account.

### 1:15--2:00 --- Market deterioration

-   Replay a controlled scenario in which liquidity and market behavior
    deteriorate.
-   Show the intelligence engine detecting the change.
-   Show score/condition changes with timestamps and evidence.

### 2:00--2:35 --- Alert

-   Show critical alert in the web app and Telegram.
-   Explain what changed and why it matters.
-   Emphasize that DegenGuard informs the user; the user remains in
    control of execution.

### 2:35--3:00 --- Product vision

-   Summarize continuous monitoring, explainable intelligence, and
    risk-aware decisions.
-   Emphasize that DegenGuard is not another price chart or blind buy
    signal.

Use recorded or synthetic market replay. Do not depend on a real rug
pull or live market event occurring during the demo.

------------------------------------------------------------------------

## 16. Testing and acceptance criteria

### Token analysis

-   Valid Solana address is accepted.
-   Invalid address returns a clear validation error.
-   Unknown token or unavailable provider data is handled gracefully.
-   Missing indicators are explicitly identified.
-   Stale data is labelled.
-   Score response includes methodology version and timestamps.

### Scoring

-   Unit tests cover normalization boundaries and factor weights.
-   Missing values do not silently become zero.
-   Critical risk overrides behave as designed.
-   Position size changes Exitability Score when market depth makes that
    appropriate.
-   Historical/replayed fixtures produce deterministic expected results.

### Monitoring

-   Liquidity threshold can trigger a risk event.
-   Price entering a configured zone can trigger an entry alert.
-   Repeated identical events do not spam users.
-   Cooldown and deduplication work.
-   Resolved conditions update alert lifecycle correctly.
-   Critical monitoring works when AI is unavailable.

### Notifications

-   Telegram delivery succeeds for a linked user.
-   Telegram failures are logged and retried appropriately.
-   Duplicate notifications are prevented.
-   Notification logs show channel, status, and timestamps.

### Data and operations

-   Provider rate limits are respected.
-   Source latency and processing latency are measured separately.
-   Telegram delivery latency is measured separately.
-   Retries do not create retry storms.
-   Secrets are never exposed to the browser.
-   Logs contain enough context to debug failures without leaking
    secrets.

### Signal performance

Build toward a signal outcome ledger that records: - Signal generation
time and reference price. - Entry conditions and invalidation. -
Subsequent price/liquidity movement. - Target attainment. - Whether
warnings preceded deterioration. - False positives and missed events. -
Relevant market conditions.

This is essential for validating whether the scores and alerts are
useful rather than merely plausible.

------------------------------------------------------------------------

## 17. Long-term roadmap

### Phase 1 --- Core intelligence

Token analysis, scoring, discovery, watchlists, risk monitoring, alerts,
Telegram.

### Phase 2 --- Position and wallet analytics

Manual positions, optional wallet holdings, improved cost basis,
position-specific exitability.

### Phase 3 --- Signal performance

Historical outcome tracking, backtesting, false-positive analysis, score
calibration.

### Phase 4 --- Personalized AI analyst

Personalized insights based on user watchlists, positions, and risk
preferences.

### Phase 5 --- Advanced anomaly detection

More sophisticated detection of liquidity, trading, and holder-behavior
anomalies once sufficient historical data exists.

### Phase 6 --- Expansion

Additional chains and integrations only after the Solana product is
demonstrably useful.

------------------------------------------------------------------------

## 18. Important implementation constraints

1.  Do not build automated trading or custody.
2.  Never ask for private keys or seed phrases.
3.  Wallet connection must remain optional.
4.  Do not use AI to calculate authoritative scores or trigger critical
    risk alerts.
5.  Do not invent or hardcode live market data.
6.  Do not treat missing data as a zero value.
7.  Do not present scores as probabilities.
8.  Do not let high momentum hide critical security/liquidity risks.
9.  Do not promise real-time monitoring beyond the actual source
    freshness and infrastructure capability.
10. Keep CoinGecko and Telegram credentials server-side.
11. Validate all external provider data before it enters the
    intelligence engine.
12. Keep score formulas versioned and testable.
13. Make alerts evidence-based, deduplicated, and auditable.
14. Prefer a working end-to-end core over superficial feature breadth.
15. Verify current provider documentation, API entitlements, rate
    limits, and endpoint availability before implementation.

------------------------------------------------------------------------

## 19. Documentation set to produce next

The following should become separate Markdown files in the repository's
`docs/` directory:

1.  `PRD.md` --- product requirements, personas, features, user
    journeys, acceptance criteria.
2.  `ARCHITECTURE.md` --- component architecture, module boundaries,
    infrastructure, data flow.
3.  `DATABASE_SCHEMA.md` --- complete Prisma models, relations, indexes,
    constraints, enums, retention.
4.  `SCORING_METHODOLOGY.md` --- exact formulas, normalization, weights,
    confidence, missing data, overrides, versioning.
5.  `MONITORING_ENGINE.md` --- polling/streaming strategy, workers,
    event flow, alert lifecycle, deduplication, retries.
6.  `API_SPEC.md` --- endpoint contracts, request/response schemas,
    authentication, authorization, errors.
7.  `IMPLEMENTATION_PLAN.md` --- milestones, dependencies, task
    breakdown, testing, deployment.
8.  `CLAUDE.md` --- project context and coding rules for Claude Code.

**Recommended order:** scoring methodology and monitoring engine first,
then architecture/database/API, then implementation plan and Claude
instructions. The dashboard is the presentation layer; the intelligence
and monitoring behavior are the product's core differentiators.

------------------------------------------------------------------------

## 20. Instructions for continuing in Claude

Use this document as the source of truth for the current product
direction.

Before writing implementation code: 1. Read this handoff fully. 2.
Identify unresolved technical assumptions, especially provider endpoint
availability, freshness, rate limits, and exact score formulas. 3.
Separate confirmed product decisions from provisional design proposals.
4. Do not silently change confirmed product decisions. 5. Produce the
remaining documentation files as complete, internally consistent
Markdown documents. 6. Ensure API contracts, database schema, worker
design, scoring methodology, and UI requirements agree with one another.
7. Flag decisions that require product-owner approval instead of
inventing answers. 8. Keep all future DegenGuard plans, specifications,
implementation plans, and handoffs in `.md` format.

Suggested first Claude prompt:

> Read `DEGENGUARD_HANDOFF.md` completely and treat it as the current
> source of truth. I want to continue planning DegenGuard from this
> point. First, audit the handoff for contradictions, missing decisions,
> and technical assumptions that must be verified. Do not start coding
> yet. Then propose a documentation sequence and create the
> implementation-ready Markdown documents listed in Section 19,
> beginning with `SCORING_METHODOLOGY.md` and `MONITORING_ENGINE.md`.
> Preserve all confirmed product decisions, clearly label provisional
> assumptions, and make the documents consistent with each other. Ask me
> only when a decision genuinely requires my input.
