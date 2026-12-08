# Lanes (threads) and the Workflow page

## Lanes
Home is where Franchesca talks to Felix. Every conversation is a thread, and every thread belongs to one lane (a Claude session working one area):

| `lane` value | Shown as | Meaning |
|---|---|---|
| `felix` (default) | Felix | The main cloud lane. |
| `swify` | Swify | Felix passes it to Swify Manager. |
| `local` | FELIX local | Work for Felix on the Mac. |
| `routine` | Routines | Loop and routine reports (not offered for new messages). A turn with `via: routine` and no `lane:` line is in this lane. |

A new message picks a lane (default Felix). A reply in an open thread stays in that thread's lane: the picker locks and reads "Replying in <lane>". The open thread's header names its lane (for example "Swify"). In History, threads are grouped by lane, and a lane gets a filter tab only when it has threads.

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
