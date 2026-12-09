# Usability notes

## Status

The newcomer test required by Task 5.5 has **not been run**. It needs a person who is new to
crypto to do Journeys B (analyze, watch, link Telegram) and E (first sign-in) unaided while someone
writes down where they hesitate. Until that happens, the table below is a desk review by the
developer, not evidence that a newcomer succeeds.

## Desk review, 9 Dec 2026

| # | Friction found | Fix | State |
| --- | --- | --- | --- |
| 1 | After first sign-in nothing said what to do next; the home page was the only guide. | `/onboarding`: link Telegram, pick a default sell amount, paste a first token. First-time sign-ins go there unless they came for a specific page. | Fixed |
| 2 | Score names (Entry, Safety, Exitability) were shown without a definition beside the title. | Each title is now a glossary tooltip. The plain question under it stays. | Fixed |
| 3 | The sell amount was only in settings, with no common choices. | Onboarding offers $100, $500, $1,000, $5,000 or a typed amount. | Fixed |
| 4 | Telegram linking works only when the bot is configured; otherwise the step shows the "not set up" message. | None needed for the demo if the bot is configured; check before the test. | Open, check |
| 5 | Mobile layout of home, token and alerts has not been looked at on a phone-sized screen. | Check at 375 px width before the test. | Open |

## To run the test

1. Use a browser profile with no session. Give the tester only the site address and this task:
   "Find out whether a token is risky, get told if that changes, and set up alerts on your phone."
2. Note each hesitation, wrong click and question asked. Do not help.
3. Log findings in the table above, fix the three worst, and record who tested and when.
