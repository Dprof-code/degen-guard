# Demo video script (target 2:45, hard limit 3:00)

Record the live site, https://degenguard.prodevxsolutions.com, at 1440×900 in dark theme. Upload to
YouTube (unlisted is fine, "anyone with the link") or Loom, and paste the link into the submission.
Say "simulation" out loud whenever the replay segment is on screen.

## Record in two takes

Replay mode freezes live data, so shoot the real token first and the simulation second, then join
them in the edit.

- **Take A (live mode, about 1:50):** scenes 1 to 5. Nothing to switch.
- **Take B (replay mode, about 0:55):** scenes 6 to 8. Switch the stack to replay as in
  `DEPLOYMENT.md` §9, record, then switch back and check `DATA_MODE=live`.

## Take A: a real token (live mode)

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:15 | Landing page: headline and the labelled example card | "DegenGuard tells you how risky a Solana token looks, and whether you could get out. It never trades, never holds funds and never asks for a key." |
| 0:15–0:45 | Paste a real, liquid token address and press _Check token_. Scores appear. Scroll slowly past the three scores | "Three separate scores, never merged: Entry, Safety and Exitability. Each shows its confidence and when the data was read. A critical risk caps the score, so momentum can't hide it." |
| 0:45–1:05 | Risk flags, then the data details panel and the footer credit | "The data is from the CoinGecko API: pools, candles, trades and holders, with on-chain data from GeckoTerminal. Solana RPC reads the mint and freeze authorities." |
| 1:05–1:25 | Exit size picker: change the amount | "Exitability is checked at your size, using read-only Jupiter quotes. DegenGuard never builds a swap." |
| 1:25–1:50 | _Watch this token_, then _Create alert_ and pick a rule | "Watch a token and choose the alerts you want. Rules decide every alert. No AI is involved." |

## Take B: the simulation (replay mode)

Before recording: sign in as the admin, have Telegram linked, and open _Admin → Replay_.

| Time | On screen | Say |
| --- | --- | --- |
| 1:50–2:05 | _Admin → Replay_: set the speed to 20 and press _Start replay_ on `liquidity-drain-demo` | "Now a simulation. It replays recorded market data with a scripted liquidity drain, and it's labelled everywhere." |
| 2:05–2:20 | _Watchlist_, then open `DRAIN-SIM`: the yellow SIMULATION banner and the three scores | "The banner says simulation. The scores come from the same code as a live token." |
| 2:20–2:40 | Jump cut after the wait (add a caption: "about a minute later"). _Alerts_ shows the `[SIMULATION]` liquidity alert. Cut to Telegram with the `[SIMULATION]` message | "About a minute later the drain triggers alerts: first high risk, then critical. The Telegram message carries the evidence, the data age and a suggested action." |
| 2:40–2:55 | The alert detail page, with the plain-language explanation | "AI only explains the evidence afterwards, and every number it quotes is checked against the data." |
| 2:55–3:00 | Landing page | "DegenGuard: know when to enter, when to exit, and when to stay away." |

If it runs long, drop the exit size picker (1:05–1:25) first.

## Before recording

- The live site shows the new design and the CoinGecko and GeckoTerminal credit in the footer.
- The deploy workflow for the API and worker has run, so token pictures, the `SIM-` token page and
  the Telegram credit line are live. Without it, the `DRAIN-SIM` page shows an error.
- Do Take A first. In replay mode, live tokens stop refreshing.
- Open the `DRAIN-SIM` page while the replay is running. A simulated token only has data during its
  run.
- Pick a liquid token for Take A, and open it once beforehand so the analysis is quick on camera.
- Use a throwaway account. Hide the bookmarks bar. Don't show a terminal, the `.env` file or any key.
- After Take B, switch back to live mode, confirm `grep '^DATA_MODE=' .env` prints `DATA_MODE=live`,
  and delete `.env.live.bak`.
- Don't say "real-time", "safe", "buy" or "guaranteed", and don't call CoinGecko a partner.
