# F.E.L.I.X. dashboard (Phase 2)

Personal dashboard that fronts Felix, Franchesca's Claude Code agent. Phase 2 = Agent, Knowledge, Settings and Businesses pages on top of the Phase 1 shell and orb. Knowledge reads Felix's real graph; everything else is demo data until Phase 3. See `BRIEF.md` for the full plan.

## How to run
1. `npm install`
2. `FELIX_DIR=~/felix npm run dev` (or `npm run build` then `npm run start`), then open http://localhost:3000
3. `npm run shots` (with the app running) saves Home screenshots to `review/phase1/`.

## Using it
- Press Cmd+K (Ctrl+K on Windows/Linux) to jump to the input. Enter sends. Felix's reply streams into a small panel above the input.
- Esc, or a click outside the panel, collapses it. "Show conversation" in the hint line brings it back. Press the Up arrow in an empty input, or "History" in the panel, to see past conversations.
- The mic button runs a demo of listening, thinking and speaking. Real voice comes in a later phase.
- Bell and ring (top right): notifications and the usage popover. "See all" opens Settings.
- Settings has the Demo data switch. Off = every panel tries its real source, which is not wired yet, so panels say "not connected yet".

## Orb tuning (URL options, for testing)
`?orb=listening|thinking|speaking` pins a state. `?particles=N` forces a count. `?adaptive=0` turns off the automatic slow-down. `?bench=1` also measures GPU time per frame. `window.__orbStats()` in the console prints live numbers.

## Knowledge (real data)
The page reads `${FELIX_DIR}/outputs/knowledge-graph/graph.json`, written by `python3 scripts/build-graph.py` in the Felix folder (it also runs with every Felix backup). The Next server routes `/api/knowledge/graph` and `/api/knowledge/note` read it (read-only, localhost only). The note route only serves `.md` files inside `memory/` and `swify/memory/`; `scripts/check-api.sh` tests that. If the graph is missing the page says so; Settings -> Demo data switches it to the demo graph.

## Where things are
- `src/data/` one module per panel (`calendar`, `approvals`, `subagents`, `tasks`, `activity`, `schedules`, `knowledge`, `usage`, `stats`, plus `conversations` for History). Each has a `mock` and a `real` source behind one interface; `real` throws "not wired yet" until Phase 3.
- `src/components/orb/` the particle orb. `src/components/shell/` sidebar, tab bar, top bar.
- Tokens live in `src/app/globals.css`. `FELIX_DIR` (default `~/felix`) is a setting in `src/lib/settings.ts`; nothing from Felix is copied.
