# Demo video script (target 2:40, hard limit 3:00)

Record the live site, https://degenguard.prodevxsolutions.com, at 1440×900 in dark theme. Upload to
YouTube (unlisted is fine, "anyone with the link") or Loom, and paste the link into the submission.
Say "simulation" out loud whenever the replay segment is on screen.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:15 | Landing page, headline and the labelled example card | "DegenGuard tells you whether a Solana token looks safe to get into, and whether you could get out. It never trades, never holds funds, never asks for a key." |
| 0:15–0:50 | Paste a real token address, wait for the analysis. Scroll slowly past the three scores, then the risk flags | "Three separate scores, never merged: Entry, Safety and Exitability. Each shows confidence and when the data was read. A critical risk caps the score, so momentum can't hide it." |
| 0:50–1:15 | Token page data details, then the footer credit | "Market data comes from the CoinGecko API: pools, OHLCV candles, trades, holders and token info. On-chain data comes from GeckoTerminal. Solana RPC reads the mint authorities, and Jupiter quotes show what selling your size would cost." |
| 1:15–1:35 | Exit size picker: change the amount | "Exitability is checked at your position size, using read-only Jupiter quotes." |
| 1:35–1:55 | Watch the token, create an alert | "Watch a token and pick the alerts you want. Everything that decides an alert is plain rules. No AI is involved." |
| 1:55–2:30 | Simulation: run the replay scenario (DEPLOYMENT.md §9), show the yellow SIMULATION banner, then the Telegram message with the `[SIMULATION]` prefix | "This part is a simulation: recorded provider data with a scripted liquidity drain. It is labelled everywhere and never mixes with live data. Here is the Telegram alert, with the evidence and a suggested action." |
| 2:30–2:50 | Alert detail page with the plain-language explanation | "AI only explains the evidence afterwards, and every number it quotes is checked against the data." |
| 2:50–3:00 | Landing page again | "DegenGuard: know when to enter, when to exit, and when to stay away." |

## Before recording

- The live site shows the new design and the CoinGecko credit in the footer (Vercel has redeployed).
- The API and worker deploy has run, so token pictures and the new alert text are live.
- Switch to simulation mode only for the 1:55 segment, then switch back (DEPLOYMENT.md §9).
- Use a throwaway account. Hide the browser bookmarks bar, and don't show the `.env` file or any key.
- Don't say "real-time", "safe", "buy" or "guaranteed", and don't call CoinGecko a partner.
