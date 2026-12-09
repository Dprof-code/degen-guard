# Acceptance matrix (Task 6.1)

Every acceptance test of MONITORING §17 and SCORING §10, mapped to the automated test that
proves it. CI runs all of them offline (`pnpm test`, `pnpm test:golden`, `pnpm test:db`,
`pnpm test:redis`). `apps/worker/src/acceptance-matrix.test.ts` fails if a mapped test is renamed
or removed, so this table cannot drift from the code.

The table rows are read by that test: `| ref | file | exact test title |`.

| Ref | File | Test title |
| --- | --- | --- |
| §17.1 | apps/worker/src/scenarios.test.ts | is quiet before the drop and raises the critical rule after it, needing a confirmation fetch |
| §17.1 | apps/worker/src/scenarios.test.ts | lists the before and after values as evidence |
| §17.1 | apps/worker/src/scenarios.test.ts | lowers Exitability and never raises another score |
| §17.1 | apps/worker/src/risk/evaluate.test.ts | a sustained 46 % drop opens one critical event with evidence and snapshot IDs |
| §17.1 | apps/worker/src/risk/fanout.test.ts | queues a Telegram delivery for each event it made, at the risk event severity |
| §17.2 | apps/worker/src/alerts/evaluate-user-alerts.test.ts | a repeated job for the same moment makes a single event |
| §17.2 | packages/database/test/alerts.itest.ts | a duplicate job makes no second event or notification |
| §17.3 | apps/worker/src/alerts/evaluate-user-alerts.test.ts | an entry zone fires one warning, holds back inside the cooldown, and fires again after re-arming |
| §17.4 | apps/worker/src/alerts/evaluate-user-alerts.test.ts | missing pool data fires nothing and leaves the armed state alone |
| §17.5 | apps/worker/src/alerts/evaluate-user-alerts.test.ts | resolves the open event after two evaluations with the condition false |
| §17.5 | apps/worker/src/telegram/deliver.test.ts | is sent for a critical alert too, and only once |
| §17.6 | apps/worker/src/ai/explain-alert.test.ts | asks nobody when AI is off (test 6: the alert itself is untouched) |
| §17.7 | apps/worker/src/telegram/deliver.test.ts | delivers one message and writes two log rows |
| §17.7 | apps/worker/src/telegram/deliver.test.ts | marks the connection BLOCKED, stops retrying and skips later alerts |
| §17.8 | packages/market-data/src/governor.test.ts | pauses tier 3 at 90 % and everything but tier 1 above 95 % |
| §17.8 | apps/worker/src/monitoring/refresh.test.ts | pauses tier 3 from restricted and tier 2 when reduced |
| §17.9 | packages/database/test/feed.itest.ts | never returns simulated tokens, candidates or scores |
| §17.9 | apps/worker/src/risk/fanout.test.ts | labels simulated events |
| §17.10 | packages/database/test/admin.itest.ts | computes percentiles per stage, skipping simulated events and unsent deliveries |
| §17.10 | apps/api/src/routes/admin.test.ts | reports credits against the budget, the governor, queues, refresh times and latency |
| SCORING §10 overrides | packages/risk-engine/src/overrides.test.ts | caps an Entry of 95 at 44 when the mint authority is active |
| SCORING §10 overrides | packages/risk-engine/src/overrides.test.ts | cannot be lifted by momentum: both scores are capped |
| SCORING §10 golden | apps/worker/src/golden.test.ts | depends on every weight |
| SCORING §10 replay | apps/worker/src/scenarios.test.ts | raises R_SELL_PRESSURE (high) after its step and not before |
| SCORING §10 replay | apps/worker/src/scenarios.test.ts | shows the critical authority flag after its step and caps Entry at 44 and Safety at 24 |

## Not covered by a unit test

- **Browser smoke** (guest analyze, email sign-in, watch, replay alert, event page): see
  `e2e/` and the `e2e` CI job.
- **Failure drills** (provider outage, killed worker, Telegram outage against a running stack):
  Task 6.2, written up in `docs/FAILURE_DRILLS.md`.
