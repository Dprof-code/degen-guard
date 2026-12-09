# DegenGuard — Scoring Methodology

**Methodology version:** `2026.12-v1`
**Status:** Implementation-ready draft. All thresholds and weights are **[PROVISIONAL]** and must be validated against recorded data (§10). Structure, rules and invariants are binding.
**Depends on:** `DECISIONS_AND_AUDIT.md` (tags, verified provider facts).
**Consumed by:** `packages/indicators`, `packages/scoring`, `packages/risk-engine`, `packages/signals`, `MONITORING_ENGINE.md`, `API_SPEC.md`, `DATABASE_SCHEMA.md`, `PRD.md`.

---

## 1. Invariants (binding, not provisional)

1. Three independent scores — **Entry**, **Safety**, **Exitability** — each 0–100 or `null`. They are never combined into one number.
2. A score is an indicator of currently observable conditions. It is **not** a probability, prediction or guarantee, and the UI must never present it as one.
3. **Missing data is never zero.** A missing input is excluded and reduces coverage and confidence (§6).
4. **Critical risk flags override positive signals** (§5). Momentum can never raise Entry or Safety above an override cap.
5. Every score result carries: factor breakdown, contribution per factor, input values with source + `observed_at`, confidence, coverage, flags, overrides applied, methodology version.
6. Scoring is **deterministic and pure**: same normalized inputs + same version → same output. No I/O, no clock reads (time is passed in as `asOf`), no LLM.
7. All monetary inputs are decimals (`decimal.js`/Prisma `Decimal`) until converted to plain numbers inside the pure normalization functions, which only produce 0–100 scores.

---

## 2. Inputs

### 2.1 Normalized input model

Scoring consumes a `TokenObservationSet` built by `packages/market-data` (never raw provider JSON). Every value is an `Observed<T>`:

```ts
type Observed<T> = {
  value: T | null;            // null = missing
  status: 'observed' | 'estimated' | 'missing' | 'stale' | 'expired';
  source: 'coingecko' | 'solana_rpc' | 'jupiter' | 'derived' | 'replay';
  observedAt: string | null;  // provider timestamp if given, else fetch time
  ingestedAt: string;
  note?: string;              // e.g. "holders data is Beta"
};
```

`stale` inputs are used but penalize confidence; `expired` inputs are treated as missing (§6.3).

### 2.2 Field catalogue

| Key | Meaning | Source | Freshness threshold (stale after) |
|---|---|---|---|
| `priceUsd` | Token price (primary pool) | CG pool / token | 2 min |
| `priceChange.{m15,h1,h6,h24}` | % change, primary pool | CG pool `price_change_percentage` | 2 min |
| `volumeUsd.{h1,h6,h24}` | Volume, summed over top ≤5 pools | CG pool `volume_usd` | 2 min |
| `buyVolumeUsd.{h1,h24}`, `sellVolumeUsd.{h1,h24}` | Directional volume, primary pool | CG pool `buy_volume_usd`, `sell_volume_usd`; request `include_volume_breakdown=true` | 2 min |
| `txns.{h1,h6,h24}.{buys,sells,buyers,sellers}` | Counts, primary pool | CG pool `transactions` | 2 min |
| `liquidityUsd` | Sum of `reserve_in_usd` over top ≤5 pools | CG pools | 2 min |
| `primaryPoolQuoteLiquidityUsd` | Quote-side liquidity of primary pool | CG pool `include_composition`; fallback `reserve/2` (estimated) | 2 min |
| `liquiditySeries` | Our liquidity snapshots, trailing 6 h | DegenGuard snapshots | — (derived) |
| `lockedLiquidityPct` | Locked liquidity % | CG pool (updated daily) | 36 h |
| `fdvUsd` | Fully diluted valuation | CG token | 10 min |
| `poolCreatedAt` (primary), `poolCount` | Pool age, number of pools | CG | 24 h |
| `candles5m[36]` | Last 3 h of 5-minute OHLCV, primary pool | CG OHLCV, `include_empty_intervals=true` | 10 min |
| `trades[≤300]` | Recent trades, primary pool | CG trades | 10 min |
| `mintAuthority`, `freezeAuthority` | `active` / `revoked` / `unknown` | Solana RPC (authoritative) → CG token info (fallback; `"yes"` = active, `"no"` = revoked, else unknown) | 6 h |
| `isHoneypot` | `true` / `false` / `unknown` | CG token info | 6 h |
| `token2022Extensions` | e.g. `permanentDelegate`, `transferFeeBps`, `transferHook` | Solana RPC | 6 h |
| `holderCount` | Number of holders | CG token info (Beta) | 6 h |
| `holderDistribution` | Buckets, e.g. `top_10` | CG token info (Beta) | 6 h |
| `topHolders[≤40]` | Address, %, `label` | CG top_holders | 6 h |
| `holderCountSeries` | Holder counts, 7 days | CG holders_chart | 24 h |
| `launchpad` | `{ isLaunchpad, completed, graduationPct }` | CG token info `launchpad_details` | 1 h |
| `gtScore`, `gtScoreDetails` | GeckoTerminal Score | CG token info | 6 h |
| `exitQuote(size)` | Sell quote for a USD size | Jupiter `/swap/v1/quote` | 60 s |
| `primaryPoolDexType` | `cpmm` / `clmm` / `dlmm` / `bonding_curve` / `unknown` | derived from CG `dex_id` | 24 h |
| `primaryPoolFeePct` | Primary pool trading fee % (often not reported) | CG pool `pool_fee_percentage` | 24 h |

**Primary pool** = the token's pool with the highest `reserve_in_usd` among pools whose quote token is SOL, USDC or USDT. Ties → oldest pool.

**GeckoTerminal Score** is shown beside our scores as an independent CoinGecko reference ("GeckoTerminal Score: 71/100"). It is **not** an input to our formulas, to avoid double counting and keep our scores explainable.

---

## 3. Normalization helpers

All factor sub-indicators map a raw value to 0–100 with one of these pure functions (`packages/indicators/normalize.ts`):

```ts
// Piecewise-linear through sorted breakpoints [x, y]; clamps outside range.
pw(x: number, points: [number, number][]): number

// Log-scale ramp: 0 at x<=a, 100 at x>=b.
logRamp(x: number, a: number, b: number): number  // = pw(log10(x), [[log10 a,0],[log10 b,100]]); x<=0 → 0
```

Breakpoint tables below are written as `pw: (x₁,y₁) (x₂,y₂) …`. Every table is unit-tested at each breakpoint and midpoint.

Role separation (resolves audit A-8):

| Concept | Entry uses it as… | Safety uses it as… |
|---|---|---|
| Price action | Momentum quality (with anti-chase taper) | — |
| Volume | Confirmation of a move | Abnormal **selling** only |
| Holders | **Growth** and buyer/seller balance | **Concentration** and large-holder structure |
| Liquidity | Enough depth for a setup; short-term trend | Integrity: floor, stability, lock, ratio to FDV |

---

## 4. Score definitions

General composition for every score:

```
subScore_i ∈ [0,100] or null
factor_f   = Σ(w_i · subScore_i) / Σ(w_i)            over non-null sub-indicators
coverage_f = Σ(w_i over non-null) / Σ(w_i over all)
score      = Σ(W_f · factor_f) / Σ(W_f)               over factors with coverage_f > 0
coverage   = Σ(W_f · coverage_f) / Σ(W_f over all)
if coverage < 0.50 → score = null, status = INSUFFICIENT_DATA
then apply overrides (§5), then round to integer.
```

Factor contribution reported to the UI = `W_f · factor_f / Σ(W_f available)`.

### 4.1 Entry Score — quality of the observable setup

| Factor | W | Sub-indicator | w | Mapping |
|---|---|---|---|---|
| **E1 Price momentum** | 25 | `priceChange.h1` (%) | 0.5 | pw: (-30,0) (-10,20) (0,45) (5,75) (15,100) (60,100) (150,50) (400,15) |
| | | `priceChange.h6` (%) | 0.3 | pw: (-50,0) (-15,25) (0,50) (10,80) (30,100) (150,100) (400,40) (1000,10) |
| | | `priceChange.m15` (%) | 0.2 | pw: (-15,0) (-3,35) (0,55) (2,80) (8,100) (30,70) (80,20) |
| **E2 Volume confirmation** | 20 | Volume acceleration = `volume.h1 / (volume.h24/24)` | 0.4 | pw: (0.25,0) (0.75,40) (1.5,80) (3,100) (10,100) (30,60) |
| | | Buy-volume share h1 = `buy/(buy+sell)` | 0.35 | pw: (0.30,0) (0.45,40) (0.55,80) (0.65,100) (0.85,100) (0.95,60) |
| | | `volume.h24` (USD) | 0.25 | logRamp(10,000 → 1,000,000) |
| **E3 Liquidity health** | 20 | `liquidityUsd` | 0.45 | logRamp(10,000 → 2,000,000) |
| | | Liquidity change 1 h (%) from `liquiditySeries` | 0.35 | pw: (-30,0) (-10,40) (-2,80) (0,90) (5,100) |
| | | Turnover = `volume.h24 / liquidityUsd` | 0.20 | pw: (0.05,30) (0.3,80) (1,100) (5,100) (20,40) (60,0) |
| **E4 Market structure** | 15 | Close vs 3 h VWAP, `(close/vwap − 1)·100` | 0.4 | pw: (-15,0) (-5,30) (0,60) (3,90) (10,100) (30,60) (60,20) |
| | | Higher lows: split 36 candles into three 1 h segments, lows L1,L2,L3 | 0.3 | L1<L2<L3 → 100; L2<L3 or L1<L3 → 60; else 20 |
| | | Drawdown from 3 h high `(high−close)/high·100` | 0.3 | pw: (0,100) (10,80) (25,40) (50,0) |
| **E5 Holder behavior** | 10 | Holder-count growth 24 h (%) | 0.5 | pw: (-5,0) (0,40) (2,70) (10,100) |
| | | Buyer balance h6 = `buyers/(buyers+sellers)` | 0.5 | pw: (0.35,0) (0.45,40) (0.55,80) (0.65,100) |
| **E6 Volatility suitability** | 10 | Realized vol = stdev of 5-min log returns over 36 candles × 100 | 1.0 | pw: (0,30) (0.5,70) (1.5,100) (4,100) (8,50) (15,10) (25,0) |

Design notes:
- **Anti-chase taper.** E1 and E2 deliberately *decrease* for extreme pumps (e.g. +150 % in an hour) and near-100 % buy share, which are as often manipulation or exhaustion as strength. This implements "do not recommend buying because price is rising".
- E3 liquidity-change and E5 holder growth are commonly missing on first analysis; coverage handles this.
- Division guards: if a denominator is 0 or null, the sub-indicator is `null` (missing), never 0.

### 4.2 Safety Score — higher = fewer observed risk signals

| Factor | W | Sub-indicator | w | Mapping |
|---|---|---|---|---|
| **S1 Authority & token security** | 25 | Mint authority | 0.35 | revoked → 100; active → 0; active + allowlisted issuer → 60; unknown → null |
| | | Freeze authority | 0.35 | revoked → 100; active → 0; active + allowlisted → 60; unknown → null |
| | | Honeypot | 0.10 | false → 100; true → 0; unknown → null |
| | | Token-2022 extensions | 0.20 | SPL Token (no extensions) → 100; Token-2022 with only benign extensions (metadata) → 100; `transferFeeBps` ≤ 100 → 70, > 100 → 30, > 500 → 0; `transferHook` → 40; `permanentDelegate` → 0, allowlisted issuer → 60 |
| **S2 Holder concentration** | 20 | Top-10 share (%), excluding pool/burn accounts when computed from `topHolders` | 0.5 | pw: (15,100) (30,85) (50,50) (70,20) (90,0) |
| | | Largest single non-pool holder (%) | 0.3 | pw: (3,100) (8,60) (15,30) (30,0) |
| | | `holderCount` | 0.2 | logRamp(50 → 10,000) |
| **S3 Liquidity integrity** | 25 | `liquidityUsd` | 0.30 | logRamp(5,000 → 1,000,000) |
| | | Liquidity stability: max drawdown of `liquiditySeries` over trailing 6 h (%) | 0.35 | pw: (0,100) (10,80) (25,40) (50,0) |
| | | Liquidity/FDV (%) | 0.20 | pw: (0.5,0) (2,40) (5,80) (10,100) |
| | | `lockedLiquidityPct` | 0.15 | pw: (0,30) (50,70) (90,100); null → null |
| **S4 Trading behavior** | 15 | Sell-share shift = sell share h1 − sell share h24 (percentage points) | 0.40 | pw: (-10,100) (0,90) (10,60) (20,30) (35,0) |
| | | Largest single sell in `trades` ÷ `liquidityUsd` (%) | 0.35 | pw: (0.5,100) (2,70) (5,30) (10,0) |
| | | Seller surge = `sellers.h1 / (sellers.h24/24)` | 0.25 | pw: (1,100) (2,70) (4,30) (8,0) |
| **S5 Pool characteristics** | 15 | Primary pool age (hours) | 0.5 | logRamp(1 → 720) |
| | | Launchpad status | 0.2 | not launchpad or graduated → 100; bonding curve incomplete → 30 |
| | | Pool count | 0.3 | 1 → 60; 2–3 → 85; ≥4 → 100 |

Authority resolution: RPC value wins. If RPC and CoinGecko disagree, use RPC, set flag `DATA_DISAGREEMENT` (info) and log it. If RPC is unavailable, use CoinGecko with status `observed`, note "not verified onchain".

**Issuer allowlist** (`packages/risk-engine/config/allowlist.ts`, PROVISIONAL): mints of USDC, USDT, PYUSD, and other regulated stablecoins/wrapped assets. It covers active mint authority, active freeze authority and a Token-2022 permanent delegate. Each entry has a reason string shown to users: "This issuer can mint, freeze or move tokens. That is normal for regulated stablecoins."

### 4.3 Exitability Score — how easily a given USD size could be sold now

Input: `positionSizeUsd` (from the request, the user's position, or default $500).

| Factor | W | Sub-indicator | Mapping |
|---|---|---|---|
| **X1 Execution cost** | 60 | `lossPct` = `(1 − outUsd / positionSizeUsd) · 100` from Jupiter quote (includes fees + price impact) | pw: (0.5,100) (1,92) (3,75) (5,60) (10,35) (20,12) (35,0) |
| **X2 Volume support** | 20 | `positionSizeUsd / (sellVolume.h24/24)` | pw: (0.02,100) (0.1,85) (0.5,50) (1,25) (3,0) |
| **X3 Liquidity trend** | 20 | Liquidity change 1 h (%) | same as E3 sub-indicator 2 |

**Quote method hierarchy** (method recorded on the result):

1. `jupiter_quote` — sell `positionSizeUsd / priceUsd` tokens (in base units) to USDC; `slippageBps=5000` (quote only, never executed). Confidence multiplier 1.0.
2. `jupiter_quote_via_sol` — no USDC route: quote to SOL, convert with SOL price. Multiplier 0.95.
3. `amm_estimate` — no route or Jupiter unavailable. Constant-product approximation on the primary pool:
   `lossPct ≈ 100 · S / (Rq + S) + feePct`, where `S = positionSizeUsd`, `Rq = primaryPoolQuoteLiquidityUsd`; `feePct` is the reported pool fee, or 1 % when it is not reported (D-60).
   Multiplier 0.6 for `cpmm`; 0.4 for `clmm`/`dlmm`/`unknown` (concentrated liquidity makes the approximation unreliable). Labelled **"Estimated — no live quote"**.
4. `bonding_curve` — pre-graduation launchpad token: no estimate; score `null`, message "Sold on a launchpad curve; exit estimate unavailable".

**Derived display values:**
- `estimatedLossPct` and `estimatedReceiveUsd` for the chosen size.
- `maxSizeForLossPct(3)`: binary search over ≤4 Jupiter quotes (cached), or closed form `Rq · p/(1−p)` for `amm_estimate` (labelled estimate). Shown as "You could likely sell about $X with under 3 % loss right now."

Quotes are cached 60 s per `(token, sizeBucket)`; size buckets are $100, $250, $500, $1k, $2k, $5k, $10k, $25k (the request size is rounded up to the next bucket for caching, but computed exactly for display when a fresh quote is available).

---

## 5. Risk flags and overrides

### 5.1 Flag catalogue

Flags are produced by `packages/risk-engine` from the same observation set. Severity vocabulary (shared with MONITORING_ENGINE): `info`, `warning`, `high`, `critical`.

| Code | Condition | Severity |
|---|---|---|
| `MINT_AUTHORITY_ACTIVE` | mint authority active, not allowlisted | critical |
| `FREEZE_AUTHORITY_ACTIVE` | freeze authority active, not allowlisted | critical |
| `HONEYPOT` | `isHoneypot = true` | critical |
| `PERMANENT_DELEGATE` | Token-2022 permanent delegate present, not allowlisted | critical |
| `LIQUIDITY_CRITICAL_LOW` | `liquidityUsd < 5,000` | critical |
| `LIQUIDITY_COLLAPSE` | liquidity −50 % or more within 1 h, confirmed by 2 snapshots | critical |
| `DOMINANT_HOLDER` | single non-pool holder ≥ 50 % | critical |
| `HIGH_TRANSFER_FEE` | transfer fee > 5 % | high |
| `PRICE_COLLAPSE` | price down 70 % or more over 24 h (primary pool) | high |
| `CONCENTRATED_HOLDERS` | top-10 (ex-pool) > 70 % | warning |
| `NEW_POOL` | primary pool < 24 h old | warning |
| `BONDING_CURVE` | launchpad curve not completed | warning |
| `LIQUIDITY_DROP` | liquidity −25 % or more within 15 min | warning (MONITORING_ENGINE escalates) |
| `ABNORMAL_SELLING` | S4 factor < 30 | warning |
| `AUTHORITY_UNVERIFIED` | mint or freeze authority unknown from both sources | warning |
| `ISSUER_CONTROLS` | authority active or permanent delegate present, but allowlisted | info |
| `DATA_STALE` | any factor ≥ 50 % stale inputs | info |
| `DATA_DISAGREEMENT` | RPC vs CoinGecko mismatch | info |

Flag thresholds live in versioned config next to the weights.

### 5.2 Overrides (applied after weighted scoring, in this order)

| Rule | Effect |
|---|---|
| **OV-1** Any `critical` flag | Safety = min(Safety, 24); Entry = min(Entry, 44); thesis state = `BLOCKED`; token excluded from default feed views. |
| **OV-2** `HONEYPOT`, `FREEZE_AUTHORITY_ACTIVE` or `PERMANENT_DELEGATE` | Exitability = 0 (the holder may be prevented from selling or have tokens moved). |
| **OV-3** `LIQUIDITY_CRITICAL_LOW` or `LIQUIDITY_COLLAPSE` | Exitability = min(Exitability, 24). |
| **OV-4** `AUTHORITY_UNVERIFIED` | Safety = min(Safety, 64); Safety confidence capped at `medium`. Rationale: we cannot call a token low-risk while its most important controls are unknown; this is a cap for uncertainty, not a penalty that assumes risk. **[OWNER may revisit]** |
| **OV-5** `high` flag | Safety = min(Safety, 54). |

Every applied override is returned as `{ code, from, to, reason }` and displayed ("Safety capped at 24 because the creator can still mint new tokens").

---

## 6. Confidence, coverage and freshness

### 6.1 Coverage
Defined in §4. `coverage < 0.50` → score `null` with reason `INSUFFICIENT_DATA` and the list of missing inputs.

### 6.2 Confidence
```
freshnessMultiplier = 1 − 0.5 · (weighted share of inputs with status 'stale')
methodMultiplier    = 1 (Entry, Safety) | per quote method (Exitability)
confidence          = coverage · freshnessMultiplier · methodMultiplier
label: high ≥ 0.80 · medium ≥ 0.55 · low < 0.55
```
Caps: OV-4 caps Safety confidence at `medium`. Entry confidence is also capped at `medium` (value at most 0.79) while the 1 h liquidity change is missing, as on a first analysis (O-5).

### 6.3 Freshness
- `stale` when `now − observedAt > threshold` (table §2.2).
- `expired` when `now − observedAt > 4 × threshold` → treated as missing.
- If CoinGecko gives no observation timestamp, `observedAt = fetch time` and the UI says "fetched at".

---

## 7. Trading thesis (setup) generation

Deterministic, in `packages/signals`. No LLM.

**Eligibility:** Entry ≥ 65 **and** Safety ≥ 45 **and** no `critical` flag **and** Entry confidence ≥ medium. Otherwise state `NO_SETUP` with the blocking reasons (e.g. "Safety below 45").

**Contents:**

| Field | Rule |
|---|---|
| `rationale[]` | Top 3 factor contributions (Entry) + any warning flags, as structured items |
| `entryZone` | `low = max(swingLow3h, vwap3h · 0.98)`, `high = vwap3h · 1.02`. If current price > high: "Above zone — wait for a pullback". |
| `confirmations[]` | `volumeAcceleration ≥ 1.5`; `buyShare.h1 ≥ 0.55`; liquidity change 1 h ≥ −5 %; Safety ≥ 45 |
| `invalidations[]` (any one) | 5-min close < `swingLow3h · 0.97`; liquidity −25 % vs value at thesis creation; Safety < 45; any `critical` flag; Entry < 45 on 2 consecutive evaluations |
| `referenceLevels[]` | 3 h high (labelled "recent high, not a target") |
| `expiresAt` | createdAt + 24 h |
| `inputsRef`, `scoringVersion`, `createdAt` | Required |

**States:** `ACTIVE → CONFIRMED` (all confirmations true while price in zone) · `ACTIVE|CONFIRMED → WEAKENING` (Entry fell ≥ 15 since creation, or any warning flag added) · `→ INVALIDATED` (any invalidation) · `→ EXPIRED` · `BLOCKED` (OV-1). State changes emit `ThesisStateChanged` (MONITORING_ENGINE).

User-configured **adaptive entry zones** (handoff §5.7) are alert definitions (`ENTRY_ZONE` in MONITORING_ENGINE §8), not theses; they reuse the same confirmation predicates.

---

## 8. Presentation rules (beginner-first)

| Score band | Entry label | Safety label | Exitability label |
|---|---|---|---|
| 80–100 | Strong setup | Few warning signs found | Easy to sell this amount |
| 65–79 | Decent setup | Some caution | Sellable with small loss |
| 45–64 | Mixed — be careful | Caution | Noticeable loss when selling |
| 25–44 | Weak setup | High risk | Hard to sell this amount |
| 0–24 | Very weak | Very high risk | May not be sellable |
| null | Not enough data | Not enough data | No estimate |

Each score card shows: number, label, confidence chip, one plain sentence ("Price is rising with real buying volume, but the pool is only 6 hours old."), the factor bars, and "Data as of 14:02 (2 min ago)". Copy never says "buy", "safe", "guaranteed" or "rug pull confirmed". A persistent footer: "Scores describe current data. They are not predictions or financial advice."

---

## 9. Versioning and storage

- Version string `2026.12-v1` covers weights, breakpoints, flag thresholds, overrides and thesis rules; all live in `packages/scoring/config/2026.12-v1.ts` as a typed constant.
- Any change to a number → new version (`2026.12-v2`); old versions stay in code so historical snapshots can be recomputed.
- Each score snapshot stores: version, `asOf`, score, confidence, coverage, factor breakdown JSON, flags, overrides, `inputsHash` (SHA-256 of canonical normalized inputs) and references to the snapshot rows used. Schema details in DATABASE_SCHEMA.md (`token_scores`, `score_components`).

Result type (shared Zod schema in `packages/validation`):

```ts
type ScoreResult = {
  kind: 'entry' | 'safety' | 'exitability';
  value: number | null;
  status: 'OK' | 'INSUFFICIENT_DATA';
  label: string;
  summary?: string;              // the plain sentence of §8
  confidence: { value: number; label: 'high' | 'medium' | 'low' };
  coverage: number;
  factors: Array<{
    code: string; name: string; weight: number;
    value: number | null; contribution: number | null; coverage: number;
    inputs: Array<{ key: string; raw: number | string | null; sub: number | null;
                    status: string; source: string; observedAt: string | null }>;
  }>;
  overrides: Array<{ code: string; from: number | null; to: number; reason: string }>;
  flags: string[];               // flag codes
  method?: 'jupiter_quote' | 'jupiter_quote_via_sol' | 'amm_estimate' | 'bonding_curve';
  positionSizeUsd?: number;
  scoringVersion: string;
  asOf: string;
};
```

---

## 10. Validation and testing

**Unit (required before UI work):**
- Every `pw` table at each breakpoint, midpoint and outside range.
- Monotonicity properties (property-based tests): more liquidity never lowers E3.1/S3.1; higher lossPct never raises X1; higher top-10 share never raises S2.1.
- Missing input → sub-score `null`, never 0; coverage drops accordingly; coverage < 0.5 → `INSUFFICIENT_DATA`.
- Each override OV-1…OV-5 in isolation and combined; Entry 95 + critical flag → Entry 44.
- Allowlisted issuer with active authorities or a permanent delegate → no critical flag, `ISSUER_CONTROLS` info.
- Exitability: larger position on the same pool → lower or equal score; method multipliers applied.

**Golden fixtures (recorded real data, `fixtures/coingecko/…`):** at least 6 tokens across profiles — blue-chip (e.g. JUP), established memecoin, mid-cap, fresh pump.fun pre-graduation, recently graduated, and one known-collapsed token if a recorded sample exists. Expected outputs committed; diffs reviewed on every methodology change.

**Replay scenarios:** liquidity drain, sell-pressure spike, authority anomaly (simulated) — assert flag timing and overrides (MONITORING_ENGINE §14).

**Signal outcome ledger (from Day 3, live data only, `is_simulated = false`):** at score time record price, liquidity, scores, flags; evaluate at +1 h, +6 h, +24 h: return, max drawdown, liquidity change, whether a `critical`/`high` flag preceded a ≥ 50 % liquidity drop. Used after the hackathon to calibrate breakpoints. Never shown as a "win rate" during the hackathon (too little data).

---

## 11. Open items

| Item | Tag |
|---|---|
| `top_holders` lists liquidity pools labelled `LP`; how burn accounts are labelled is not yet seen | VERIFY |
| OV-4 (cap Safety at 64 when authority unverified) | OWNER may revisit |
| Breakpoint calibration | After first 48 h of recorded data |
