# F.E.L.I.X. dashboard (Phase 3b: cloud and Mac)

Personal dashboard that fronts Felix, Franchesca's Claude Code agent. It runs in two places: **Cloud** (default, a
private website and phone app that works with the Mac off) and **This Mac** (the Phase 3 local server). Every panel
reads the same kind of data either way. See `BRIEF.md` for the full plan and `docs/cloud-deploy.md` for the cloud setup.

## How to use (plain English)
- **On your phone:** open the cloud address, sign in with the emailed code, then Share → Add to Home Screen. It opens
  like an app.
- **Approve or reject:** Home's Action needed card (‹ › moves between items), or the Workflow page. Approve asks for a second tap that shows exactly
  what happens. In the cloud, the item then says "Approved and saved. Felix sees it at its next turn.", and later "Felix picked it up."
  On the Mac, Felix is told right away. When Felix offers choices (A, B, C), there is one button per choice, the
  recommended one marked; picking one asks for the same second tap, and Felix gets "Approved <id> (choice A)".
- **Ask Felix:** type on Home (or New thread on the Threads page). Each message starts a thread and opens it on the
  Threads page, so the orb is never covered. In the cloud your message goes to Felix's inbox and the answer appears in
  that thread. If the wake-up is set up, it says "Sent · Felix is on it"; otherwise "Felix answers at its next
  turn", meaning the next time Felix runs. "Open in Claude" opens Felix's main session in the Claude app: the instant
  path. You can keep typing; each message waits for its own answer.
- **Felix's progress:** under each unanswered message, a line says what Felix is doing: "Waiting for Felix to start · 42s",
  "Working: <step> · 2m 05s" (pulsing dot), then the reply; a failed run shows "Felix hit an error: <reason>" with Try again.
  A working line with no update for 5 minutes adds "no update for N min". A pill at the top of the thread list shows
  "No messages waiting" or the busiest waiting thread's line. Felix reports through `scripts/inbox_status.py` in the Felix repo,
  which pushes `memory/inbox/status/<turn id>.json`; the dashboard reads it through `GET /api/cloud/chat/status`. On the Mac
  the runner reports its own steps. Cost is per waiting message and per open page (each device counts): about 960 GitHub
  reads an hour for the first 15 minutes, then 300 (limit 5000 an hour). After Felix says done, the reply is read at the
  next 3 polls, then at that normal pace. A page follows at most 3 saved waiting threads
  (the newest, under 3 hours old) plus its own sends; the others show as waiting without polling until one ahead of them
  is answered. The thread list itself reloads once a minute (and when you come back to the page or a reply lands): 2 GitHub reads (the inbox and the reply folder listing,
  which carries each file's sha) plus one per new or changed reply, about 120 an hour per open page; an unchanged reply
  is never read again, and a changed one shows at the next reload. Nothing is read while the page is hidden.
- **Live data:** every panel shows Felix's real data. A panel with nothing yet says why in one line. Demo data only
  appears if you switch it on in Settings.
- **Manual work:** when cloud Felix needs your Mac (an app, a logged-in browser), it shows on the Workflow page as "Manual work ·
  needs your Mac". It waits until your Mac's Felix picks it up. On the Mac's dashboard, "Run on this Mac" starts it at
  once.
- **Switch:** Settings → Where Felix runs → Cloud or This Mac. This Mac can only be picked on the Mac's own dashboard
  while its server runs.

## How to run
1. `npm install`
2. `FELIX_DIR=~/felix npm run build && FELIX_DIR=~/felix npm run start`, then open http://localhost:3000 (or `npm run dev` while working on it).
3. Settings -> Where Felix runs -> This Mac, and Demo data off, switches every panel to Felix's real data on this Mac. Each panel can also be switched on its own under Connected sources.

The server listens on 127.0.0.1 only. It is the only part that reads Felix's files or runs Claude Code; the page itself only talks to it.

## Settings the server reads (environment, never the browser)
- `FELIX_DIR` Felix's folder (default `~/felix`).
- `FELIX_CLAUDE_BIN` full path to `claude` if it is not on the PATH (also used by tests to point at a fake).
- `FELIX_ICAL_URL` optional: the private calendar link. Normally you paste it in Settings instead; it is saved to `~/felix/.dashboard/calendar.json` (only you can read it) and never sent to the page.

## Using it on this Mac
- **Lanes:** pick Felix, Swify or FELIX local above the box for a new message; a reply in an open thread stays in its lane. History groups threads by lane (`docs/lanes-and-workflows.md`).
- **Ask:** type on Home and press Enter (Cmd+K jumps to the box). Felix's reply streams in. Each conversation keeps its own Claude Code session, so follow-ups continue it; "New" starts a fresh one; History lists past ones. Sending again or pressing "New" stops a reply that is still running. Only one reply runs at a time.
- **Approve or reject:** Home's Action needed card and the Workflow page read the approval blocks in `memory/blockers.md` and `swify/memory/blockers.md`. Approve always asks for a second tap that shows exactly what will happen and the amount. It then sets `status: approved` in Felix's file (only that one line changes) and sends Felix "Approved {id}". Swify's file is never edited: for a Swify item Felix gets "Approved {id} (Swify)" and passes it to Swify Manager. While Felix works on it, the item shows "Sending to Felix"; it leaves the list only when Felix's run ends with no error. If Felix could not be told, or stopped later (Claude Code missing, not logged in, usage limit), the item comes back with the reason and a "Tell Felix again" button, which resends the same decision without writing again (for Felix's own items the status is already saved). What was sent is kept in `.dashboard/sent-approvals.json` in Felix's folder; if Felix reopens an item (status back to pending, or a new created date), it shows again. Felix's replies, and any reason it did not answer, appear in Threads under "Approvals and retries".
- **Retry** on a failed task asks Felix to run it again (once per task every 10 minutes).
- **Scheduled / Workflow:** the Workflow page lists every script, routine and scheduled job (see `docs/lanes-and-workflows.md`). For scheduled jobs: "New" adds a job to `~/felix/schedules.json` (name, task, and when: daily, weekdays or one weekday at a time). On the Mac it also loads the job into launchd so it runs as `claude -p` in the Felix folder. Logs go to `~/felix/.dashboard/schedule-<id>.log`.
- **Up next:** paste your calendar's private iCal link in Settings -> Connected sources -> Calendar link. The next 3 events show on Home, refreshed every 10 minutes.
- **Usage:** read from Claude Code's own numbers (see `docs/felix-hooks.md`, step 3). Never by asking the model. Numbers older than 15 minutes are marked "est.".
- **Needs attention** in Settings: the line under the source says what is missing, for example "No event log yet. Add the hooks in docs/felix-hooks.md." or "Add your private calendar link below.".

Panels refresh by themselves when Felix's files change (file watching, no polling).

## Cost rules
The dashboard only runs Claude Code when you send a message, press Approve, Reject or Retry, or a schedule you made runs. Panels read plain files. Usage comes from a file Claude Code's status line writes.

## Tests
- `npm test` runs the unit tests (approval rewrite, agent stream with a fake `claude`, event log, schedules, iCal, usage, manual work, and the cloud API against a fake GitHub, routine and Access). They never call the real model, GitHub or Cloudflare.
- Both modes, with screenshots in `review/phase3b/`: see `docs/cloud-deploy.md`, "Testing".
- Screenshots against fixtures, with the fake `claude`:
  ```
  node scripts/phase3-fixture.mjs /tmp/fx
  (cd test/fixtures && python3 -m http.server 8765 --bind 127.0.0.1) &   # serves calendar.ics
  TZ=America/Los_Angeles FELIX_DIR=/tmp/fx FELIX_CLAUDE_BIN=$PWD/test/fixtures/fake-claude.mjs npx next start -H 127.0.0.1 -p 3100 &
  node scripts/phase3-shots.cjs /tmp/fx http://127.0.0.1:3100 http://127.0.0.1:8765/calendar.ics
  ```
  Saves to `review/phase3/`. Stop both servers afterwards.
- Slow-Felix approval flows (sending, then failed or sent; and an immediate failure): `node scripts/phase3-late-shots.cjs <fixture> <url> fail|ok|now`, each against its own fixture copy and server started with the `FAKE_CLAUDE_*` settings listed at the top of that script.
- `scripts/check-api.sh http://127.0.0.1:3100` checks the security rules (loopback only, same-origin POST for every write, no path escapes). Its first line expects Felix's real `memory/people/me.md`, so it fails against the fixture folder.

## Knowledge (real data)
The page reads `${FELIX_DIR}/outputs/knowledge-graph/graph.json`, written by `python3 scripts/build-graph.py` in the Felix folder (it also runs with every Felix backup). The note route only serves `.md` files inside `memory/` and `swify/memory/`.

## Orb tuning (URL options, for testing)
`?orb=listening|thinking|speaking` pins a state. `?particles=N` forces a count. `?adaptive=0` turns off the automatic slow-down. `?bench=1` also measures GPU time per frame. `window.__orbStats()` in the console prints live numbers.

## Where things are
- `src/cloud/` the cloud worker: `entry.ts` (Access check, static site, routes), `worker.ts` (the /api/cloud API), `github.ts`, `access.ts`. Built by `scripts/build-cloud.mjs`, deployed by `scripts/deploy-cloud.sh` (only after Franchesca approves).
- `src/server/parse.ts` the pure parsers both servers share (approval and manual blocks, iCal, graph, usage, event log).
- `src/server/manual.ts` manual work on the Mac ("Run on this Mac").
- `src/server/` the local Felix server: `approvals.ts` (blocker blocks, status rewrite), `runner.ts` (Claude Code runs and conversations), `events.ts` (event log), `schedules.ts` and `launchd.ts`, `ical.ts`, `usage.ts`, `watch.ts` (file watchers), `felix-dir.ts` (paths and request checks; `felixFile`/`readFelix` are the only way to open a path that came from data or a request), `sent-log.ts` (the one owner of the "sending / sent / unsent" records).
- `src/app/api/` the routes the page calls. Every route refuses anything that is not from this computer; every write also needs a same-origin JSON POST.
- `src/data/` one module per panel, each with a `mock`, a `real` (this Mac) and a `cloud` source behind one interface.
- `scripts/schedules-launchd.mjs` (`npm run schedules`) rebuilds the launchd jobs from `schedules.json`; on anything but macOS, or with `-- --dry-run`, it only prints them.
- `docs/felix-hooks.md` the hook and status-line settings Felix adds to its own settings.
- `src/components/orb/` the particle orb. `src/components/shell/` sidebar, tab bar, top bar. Tokens live in `src/app/globals.css`.
