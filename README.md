# DegenGuard

Solana Trading Intelligence Platform. _Know when to enter. Know when to exit. Know when to stay
away._

Built for the CoinGecko API × Superteam Solana Hackathon (1–15 December 2026).

**Live demo:** <https://degenguard.prodevxsolutions.com> (no account or wallet needed to check a
token)

Not financial advice. DegenGuard does not trade for you, hold funds, or ask for keys.

![Landing page: paste a token address and get three scores](docs/images/landing.png)

## What it does

Paste a Solana token address. DegenGuard reads CoinGecko onchain market data, Solana RPC and
Jupiter price quotes, and gives you three **separate** scores, each with the evidence behind it, a
confidence level and the age of the data. The scores are never combined into one number.

| Score          | Question it answers                         | Built from                                                                                           |
| -------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Entry**      | Is there a setup right now?                 | Price momentum, volume confirmation, liquidity health, market structure, holder behaviour, volatility suitability |
| **Safety**     | How many warning signs are there?           | Authority and token security, holder concentration, liquidity integrity, trading behaviour, pool characteristics |
| **Exitability** | Could you get out again, at your size?     | Execution cost from Jupiter exit quotes for a position size you choose, volume support, liquidity trend (a clearly labelled estimate when no quote exists) |

The rest of the loop:

1. **Watch** a token (or add a position by hand). DegenGuard monitors it on a schedule that
   depends on how many tokens are watched.
2. **Warn on deterioration.** Deterministic risk rules (liquidity drain, sell pressure, authority
   changes, stale or missing data) open alerts. Alerts are deduplicated, escalate, and resolve.
3. **Deliver** in the app and in **Telegram**.
4. **Explain** in plain language. A critical risk always caps the scores, so momentum can never
   hide it.

Scoring, risk rules, alert evaluation and delivery are deterministic and never call an LLM. The
optional AI explanation runs off the critical path from structured evidence, and its numbers are
checked against that evidence before a user sees them.

![A token check: three scores, confidence, and when the data was read](docs/images/token-analysis.png)

![A simulated token (labelled): three scores, confidence and the CoinGecko and GeckoTerminal credit](docs/images/token-simulation.png)

![The watchlist, showing a labelled simulation: scores with band-coloured meters and the CoinGecko and GeckoTerminal credit](docs/images/watchlist-simulation.png)

_The token and watchlist screenshots above are labelled simulations (recorded data with scripted changes), not live results._

_The landing page and first token check are from the live site (10 December 2026); the two simulations were taken locally in replay mode. The "Partial data"
badge is part of the design: when something is missing it says so instead of showing zero._

## Try it without any keys (replay mode)

Replay mode plays back recorded CoinGecko, Jupiter and Solana data. It makes no outbound provider
calls and needs no API keys. You need Node 22.13 or newer, pnpm 11 (`corepack enable`) and Docker.

```bash
cp .env.example .env
# Make yourself an admin so you can open the replay console:
#   edit .env and set  ADMIN_EMAILS=you@example.com
docker compose -f infrastructure/docker/compose.local.yml up -d   # Postgres + Redis
pnpm i
pnpm db:migrate && pnpm db:seed
pnpm dev
```

Then open <http://localhost:3000>.

1. **Sign in.** Choose _Get started_ and enter the same email as `ADMIN_EMAILS`. Without a
   Resend key the sign-in code is written to `apps/api/.local-outbox/last-email.txt` instead of
   being emailed.
2. **Run a simulation.** Open _Admin → Replay_ (`/admin/replay`) and start `liquidity-drain-demo`
   (set the speed to 20). It replays a recorded token, adds you as its watcher, and scripts a
   liquidity drain.
3. **Open the token.** Go to _Watchlist_ and choose `DRAIN-SIM` to see its three scores, risk
   flags and the evidence, under a yellow "Simulation" banner. The token page only works while its
   replay is running.
4. **Watch the alerts.** About a minute later, _Alerts_ shows the `[SIMULATION]` liquidity
   alerts, a high-risk one first and then a critical one.

In replay mode a token address you paste into the landing page is not analysed, because replay
makes no outbound provider calls. To check any real Solana token, use live mode below.

Every simulated row carries a flag. The UI shows a "Simulation" banner, Telegram messages start
with `[SIMULATION]`, and simulated tokens use a `SIM-` identifier and never appear in Discover, the
screener or any live feed.

Other scenarios in `fixtures/scenarios/`: `sell-pressure-spike`, `authority-anomaly`,
`stale-provider` and `telegram-outage`.

## Live mode

Set `DATA_MODE=live` in `.env` and add `COINGECKO_API_KEY`. These are optional:

| Variable                                    | Adds                                                                |
| ------------------------------------------- | ------------------------------------------------------------------- |
| `SOLANA_RPC_URL`                            | Mint and freeze authority checks, wallet holdings                   |
| `JUPITER_API_KEY`                           | Exit quotes for the Exitability score                               |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | Telegram alerts and Telegram sign-in (long polling; no public webhook needed) |
| `RESEND_API_KEY`, `EMAIL_FROM`              | Real sign-in emails (**required** when `NODE_ENV=production`)        |
| `ANTHROPIC_API_KEY`                         | AI explanations                                                      |

`pnpm verify:providers` checks what your keys actually return. `pnpm budget` prints the
CoinGecko call budget implied by the current monitoring settings.

Production is deployed on a VPS (API, worker, Postgres, Redis) with the web app on Vercel. The
runbook is [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## How the CoinGecko API is used

All on the onchain (GeckoTerminal) API under `/onchain/networks/solana`, called through our own
typed client with a rate limiter and a daily **credit governor** (budget 15,000 calls a day).

| Endpoint                          | Used for                                                           |
| --------------------------------- | ------------------------------------------------------------------ |
| `tokens/{mint}/info`              | Token identity and metadata                                        |
| `pools/multi/{pools}`             | Price, liquidity and volume, refreshed on the monitoring tier      |
| `pools/{pool}/ohlcv/minute`       | Momentum and trend (5-minute candles)                              |
| `pools/{pool}/trades`             | Buy and sell pressure, seller surge detection                      |
| `tokens/{mint}/top_holders`       | Holder concentration                                               |
| `tokens/{mint}/holders_chart`     | Holder growth or decline                                           |
| `/onchain/pools/megafilter`       | Discovery screener: filtered candidate pools                       |
| `new_pools`, `trending_pools`     | Discovery feed                                                     |

Market data is powered by the CoinGecko API and on-chain data is provided by GeckoTerminal. Both are credited in the footer of every page and beside the figures on each token page, following the CoinGecko attribution guide.

Tests never hit live APIs. Provider clients are tested against recorded, sanitized fixtures.

## How Solana is used

- **Solana RPC:** `getAccountInfo` on the mint (mint authority, freeze authority, Token-2022
  extensions such as transfer fee and permanent delegate); `getTokenAccountsByOwner` for the
  holdings of a wallet you connect.
- **Jupiter quote API** (`/swap/v1/quote`): exit quotes at your position size. Quotes are read
  only. No swap is ever built or sent.
- **Sign-In With Solana:** optional wallet sign-in. The wallet is used only to `signMessage`. No
  transaction is ever requested, and no key or seed phrase is ever handled.

## Architecture

```mermaid
flowchart LR
  subgraph Providers
    CG[CoinGecko onchain API]
    RPC[Solana RPC]
    JUP[Jupiter quotes]
    REC[(Recorded fixtures)]
  end
  subgraph VPS
    W[Worker: BullMQ queues and schedulers]
    A[API: Fastify REST]
    DB[(Postgres)]
    R[(Redis)]
  end
  WEB[Web: Next.js on Vercel]
  TG[Telegram]
  CL[Claude, optional]

  CG --> W
  RPC --> W
  JUP --> W
  REC -.replay mode.-> W
  W <--> DB
  W <--> R
  A <--> DB
  A <--> R
  WEB -- "/api/* rewrite" --> A
  W --> TG
  W -.explanations.-> CL
```

It is a modular monolith written in TypeScript. `apps/web` talks only to `/api/v1/*` and holds no
provider keys. `packages/scoring`, `packages/indicators` and `packages/signals` are pure
functions with no database, network or clock access, so the same inputs always give the same
scores. Queue jobs carry IDs, and handlers reload from Postgres and are idempotent. See
[docs/DegenGuard_TDD_v1_0.md](docs/DegenGuard_TDD_v1_0.md) for the full design.

## Honest limits

- **Not real time.** Every score shows its data age. Watched tokens refresh on tiers (for
  example every 30 seconds for pool data on the most closely watched tokens, every few minutes for
  the rest), and the interval in force is shown in the app. A tier can slow down when the daily
  credit budget is nearly used.
- **Missing is not zero.** When a provider has nothing, the field is empty, coverage and
  confidence drop, and the card says "Partial data". Stale data and missing data are shown
  differently.
- **Scores are indicators, not predictions.** A high Safety score means fewer observed warning
  signs, not that a token is without risk.
- **Estimates are labelled.** When no Jupiter quote exists, the Exitability figure is marked
  "Estimated — no live quote".
- **Simulation on the hosted site.** The hosted demo runs on live data. A simulation can only be
  shown there by switching the whole stack to replay mode for a while (decision D-234), so the
  easiest way to try one is the local replay run above.
- **Not yet checked against the real world:** an end-to-end run against real provider outages and
  rate limits, a worker crash in the middle of a live alert job, and the daily credit governor
  changing modes on a running stack. The failure drills and what they do and do not show are in
  [docs/FAILURE_DRILLS.md](docs/FAILURE_DRILLS.md).
- Telegram runs by long polling, so one worker per bot token. Two running workers with the same
  token will compete for messages.

## Hackathon build dates and eligibility

The repository was created during the hackathon. The first commit is dated 8 December 2026
(16:19 CET), and the full history is in this repository. No code, schema or UI from earlier
projects was reused.

## Simulation disclosure

Simulated data exists only to show how monitoring and alerts behave. It is produced by replaying
recorded provider responses through the same code as live data, with scripted steps (for example a
liquidity drain). It is flagged in the database, labelled in the UI and in Telegram, kept out of
every live feed, screener and outcome record, and no result from a simulation is presented as a
real outcome.

## Tests

```bash
pnpm typecheck && pnpm lint && pnpm test   # unit and component tests
pnpm test:golden                           # scoring golden fixtures
pnpm test:db                               # real Postgres tests (needs the local compose services)
pnpm test:redis                            # real Redis tests
pnpm test:e2e                              # browser smoke test against a local replay stack
```

[docs/ACCEPTANCE_MATRIX.md](docs/ACCEPTANCE_MATRIX.md) maps every test in the specification to a
named test in the code, and a test checks that the mapping stays true.

## Documentation

- [Decisions and audit](docs/DECISIONS_AND_AUDIT.md)
- [Scoring methodology](docs/SCORING_METHODOLOGY.md)
- [Monitoring and alert engine](docs/MONITORING_ENGINE.md)
- [Product requirements](docs/DegenGuard_PRD_v1_0.md)
- [Technical design](docs/DegenGuard_TDD_v1_0.md)
- [Development plan](docs/DegenGuard_dev_plan.md)
- [Failure drills](docs/FAILURE_DRILLS.md)
- [Deployment runbook](docs/DEPLOYMENT.md)
