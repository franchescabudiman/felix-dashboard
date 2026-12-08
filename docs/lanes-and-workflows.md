# Lanes (threads) and the Workflow page

## Lanes
Franchesca talks to Felix from Home (one input under the orb) and the Threads page (`/threads`). Every conversation is a thread, and every thread belongs to one lane (a Claude session working one area):

| `lane` value | Shown as | Meaning |
|---|---|---|
| `felix` (default) | Felix | The main cloud lane. |
| `swify` | Swify | Felix passes it to Swify Manager. |
| `local` | FELIX local | Work for Felix on the Mac. |
| `routine` | Routines | Loop and routine reports (not offered for new messages). A turn with `via: routine` and no `lane:` line is in this lane. |

A new message picks a lane (default Felix), on Home or under New thread. Sending from Home starts the thread and opens it on the Threads page (`/threads?t=<id>`); the orb is never covered by chat. A reply in an open thread stays in that thread's lane: the picker locks and reads "Replying in <lane>". The open thread's header names its lane (for example "Swify").

The Threads page: on the left, threads grouped by lane (the lane with the latest activity first), each row with title, last line, last activity, state (waiting, answered, failed) and an unread dot; a lane gets a filter tab only when there are two or more lanes. On the right, the open thread: her messages on the right, Felix's replies as rendered markdown (through `toHtml()`), "Felix is on it" or the waiting line while a reply is due (below), and the reply box. On a phone the list is the page and a thread opens full screen with a back button. Unread is per device (`felix.threads.seen.v1` in localStorage; on a first visit everything already there counts as read). The progress line under an unanswered message comes from `memory/inbox/status/<turn id>.json` (`{state: started|working|done|error, step, at}`, written by Felix with `scripts/inbox_status.py`, read through `GET /api/cloud/chat/status`): "Waiting for Felix to start" with the time waited, "Working: <step>" with time waited (plus "no update for N min" after 5 minutes of silence), "Done" until the reply is read, or "Felix hit an error: <step>" with Try again. The pill above the list shows "No messages waiting" or the busiest waiting thread's line, with a thread count above one; on a phone it shows on the list only. A reload resumes following waiting threads (`waitingTurn` in history): the newest 3 under 3 hours old (`toFollow`), to cap GitHub calls. On the Mac the runner emits tool steps itself. Logic: `progressLine`, `felixNow` and `readReplyNow` in `src/lib/threads.ts`; UI in `src/components/threads/Pending.tsx`. A message typed in "Approvals and retries" starts a new Felix thread. Sends live in `src/components/threads/store.ts`, one slot per thread, so a reply keeps arriving while she moves between pages; the list logic is in `src/lib/threads.ts` with tests in `test/threads.test.ts`.

### Inbox turn format (`memory/inbox/chat.md`)
Each ```turn block may have one extra line, `lane: swify`. A missing line means `felix` (or `routine` on a `via: routine` turn), so older turns are unchanged, and the dashboard never writes the default lane. Every turn of a conversation has the lane of its first turn (the worker copies it). The wake-up call still names only the turn id.

How Felix uses it (Felix repo): `python3 scripts/inbox_pending.py` lists each unanswered turn as `<id> [<lane>]: <text>`, and `docs/felix/dashboard.md` (Lanes) says how to route each lane: `felix` = Felix answers; `swify` = Felix runs `scripts/swify-run.sh` with the message verbatim and relays its report as the reply; `local` = Felix writes a Mac handoff (`/local-handoff`) and replies with the one-line prompt; `routine` = a loop or routine report. Reply files never carry a `lane:` line.

On the Mac the lane is stored on the conversation in `.dashboard/conversations.json`, and a non-Felix lane puts `[Dashboard lane: <label>]` (for example `[Dashboard lane: Swify]`) before the message sent to Felix.

`GET /api/cloud/chat/history` and `/api/agent/history` return `lane` and `status` for each conversation. In the cloud, `status` is `waiting` while the last turn has no reply yet, else `answered`; on the Mac it is always `answered`.

## Workflow page (`/workflow`; `/agent` redirects)
One table of every script, routine and scheduled job. Columns: name, kind (script / agent / script → model), trigger (hook, cron, loop, manual, library), what it does, last and next run, on/off.

- Scripts and routines come from `outputs/dashboard/workflows.json`, written by `python3 scripts/build-workflows.py` in the Felix repo (Mac: read from the folder; cloud: from GitHub). `scripts/backup.sh` rebuilds it on every backup (not in the Swify lane), and the file is only rewritten when the list changed.
- Scheduled jobs come live from `schedules.json` (the same source as before, so "New scheduled job" still works). Next run is worked out here from the schedule.
- Last run is shown only when a file shows it (a loop's newest dated note, an output's last commit). Run counts and failures are not tracked yet.
- If one source cannot be read, the page names it and still shows the rest.
- Below the table: "Approvals and manual work" (collapsed; its summary says how many wait on you; links to `/workflow#approvals`, such as Home's Review and the bell, open it), then Tasks, Activity and Today.
