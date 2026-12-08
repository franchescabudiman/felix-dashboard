# Lanes (threads) and the Workflow page

## Lanes
Home is where Franchesca talks to Felix. Every conversation is a thread, and every thread belongs to one lane (a Claude session working one area):

| `lane` value | Shown as | Meaning |
|---|---|---|
| `felix` (default) | Felix | The main cloud lane. |
| `swify` | Swify | Felix passes it to Swify Manager. |
| `local` | FELIX local | Work for Felix on the Mac. |
| `routine` | Routines | Loop and routine reports (not offered for new messages). |

A new message picks a lane (default Felix). A reply in an open thread stays in that thread's lane: the picker locks and reads "Replying in <lane>".

### Inbox turn format (`memory/inbox/chat.md`)
Each ```turn block may have one extra line, `lane: swify`. A missing line means `felix`, so older turns are unchanged, and the dashboard never writes `lane: felix`. Every turn of a conversation has the lane of its first turn (the worker copies it). Felix reads the lane of each "noted" turn to decide where it goes. The wake-up call still names only the turn id.

On the Mac the lane is stored on the conversation in `.dashboard/conversations.json`, and a non-Felix lane puts `[Dashboard lane: <name>]` before the message sent to Felix.

`GET /api/cloud/chat/history` and `/api/agent/history` return `lane` and `status` (`waiting` = last turn has no reply yet, `answered`) for each conversation.

## Workflow page (`/workflow`; `/agent` redirects)
One table of every script, routine and scheduled job. Columns: name, kind (script / agent / script → model), trigger (hook, cron, loop, manual, library), what it does, last and next run, on/off.

- Scripts and routines come from `outputs/dashboard/workflows.json`, written by `python3 scripts/build-workflows.py` in the Felix repo (Mac: read from the folder; cloud: from GitHub). Re-run it when scripts change.
- Scheduled jobs come live from `schedules.json` (the same source as before, so "New scheduled job" still works). Next run is worked out here from the schedule.
- Last run is shown only when a file shows it (a loop's newest dated note, an output's last commit). Run counts and failures are not tracked yet.
- If one source cannot be read, the page names it and still shows the rest.
- Approval and manual-work banners, Tasks, Activity and Today stay on this page below the table.
