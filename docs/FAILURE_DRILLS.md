# Failure drills (Task 6.2)

Every row of MONITORING §16, observed on 2026-12-10. **Live** means I broke the real local stack
(API, worker, Postgres, Redis, web) and watched it. **Offline** means the outage is a scenario
step played through the real replay providers, scoring and rules, in
`apps/worker/src/drills.test.ts`, or an existing named test. Nothing here used a live provider.

| §16 failure | How | What I observed | Result |
| --- | --- | --- | --- |
| CoinGecko 5xx / timeout | Offline `drills.test.ts`; live `stale-provider` replay | Scenario outage 04:00–10:00: the token cannot be read (`unavailable`), no rule runs, so nothing false fires; it reads normally before and after. Live, the stored scores carried `DATA_STALE` with lower confidence (Safety 0.89 to 0.83, Exitability 0.50 to 0.32), values were not zeroed, and no alert or risk event was created | Pass |
| CoinGecko 429 | Existing tests (`client.test`, token bucket) | The bucket pauses for `Retry-After`, or 30 s without it | Pass (not live) |
| Credits exhausted | Existing tests | `governor.test`: tier 3 pauses at 90 %, all but tier 1 above 95 %. `tokens.test`: analysis returns 503 `ERR_DATA_BUDGET_EXHAUSTED`, shown as "Today's data allowance is used up" | Pass (not live) |
| Jupiter unavailable | Offline `drills.test.ts` | Exitability falls back to `amm_estimate`, confidence `low`, value still present | Pass |
| RPC unavailable | Offline `drills.test.ts` | Authority comes from CoinGecko with the note "Not verified onchain"; no critical flag is invented | Pass |
| Anthropic unavailable | Live | No `ANTHROPIC_API_KEY` is set locally, and the whole smoke test (sign in, alert, event page) passed without it. `explain-alert.test` covers the unit | Pass |
| Telegram unavailable | Existing tests | `deliver.test`: 429 retries then delivers once with two log rows; 403 marks the connection `BLOCKED`; server errors retry at 5 s, 30 s, 2 min, 10 min. Events stay on the web. Local polling also logs "telegram polling failed" with no bot token and nothing else breaks | Pass (not live: the `telegram-outage` scenario needs a linked Telegram account) |
| Redis down | Live: stopped the Redis container | `/api/v1/health` returned 503 `{"redis":false}` at once; `/discovery/feed` and `/discovery/screener` still answered 200 from Postgres; the worker logged errors and stopped scheduling; web pages kept loading. After restart health returned 200 within 15 s | Pass |
| Postgres down | Live: stopped the Postgres container | Health 503 `{"db":false}`; reads returned 500 with the error logged and no partial write; recovery within 20 s with no restart | Pass |
| Worker crash mid-job | Live: killed the worker 44 s into a drain replay, restarted it | No duplicate alert events or notifications (none were made). **Gap found**: a replay run lives in the worker's memory, so the run was lost and its row stayed `RUNNING`, blocking new runs. Fixed (D-232): the worker now closes such runs as `FAILED` with a plain reason on boot. Duplicate protection for real jobs rests on the dedup-key tests (MONITORING §17.2) | Pass after fix |

## What these drills do not show

- No drill ran against real providers; rate limits, real 5xx timing and real Telegram are only
  covered by tests and the earlier manual Telegram link check.
- The live `stale-provider` run is coarse: scoring refreshes about every five minutes, so the
  6-minute outage window (36 s at speed 10) is only seen as stale scores. The offline drill is
  the precise check.
- A worker crash in live mode, mid-way through a real alert job, was not reproduced; that path
  relies on BullMQ stalled-job recovery and the dedup tests.
- The credit budget was not lowered on the running stack to watch the governor change modes.
