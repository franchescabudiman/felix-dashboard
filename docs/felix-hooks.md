# Felix changes for the dashboard (for Felix to apply)

The dashboard never edits Felix's settings itself. Felix applies the snippets below. All hooks run one small script,
`scripts/dashboard-event.js` in the Felix folder (Node, no dependencies, no tokens). It appends one line per event to
`<felix>/.dashboard/events.jsonl` (already in Felix's `.gitignore`), prints nothing and always exits 0, so it can never
block or slow Felix. It never logs prompt text, briefs, commands or file contents: only agent names, the short task
description Felix gives each subagent, tool names, file names and approval ids.

Hook names and payloads were checked against the Claude Code hooks reference (code.claude.com/docs/en/hooks) for
Claude Code 2.1.x. The tool that starts subagents is called `Agent`.

| Dashboard event | Claude Code hook |
|---|---|
| request received | `UserPromptSubmit` |
| subagent started (name, task) | `PreToolUse` on `Agent` (`subagent_type`, `description`) plus `SubagentStart` (links the run to its `agent_id`) |
| step done | `PostToolUse` inside a subagent (has `agent_id`) |
| subagent finished (status, duration) | `PostToolUse` on `Agent` (`totalDurationMs`), `PostToolUseFailure` on `Agent` (failed), `SubagentStop` (background agents) |
| approval requested | `PostToolUse` on `Edit`/`Write`/`MultiEdit` of a `blockers.md` that adds an ```approval block |
| session ended | `SessionEnd` |

## 1. Felix: `~/felix/.claude/settings.json`

This is the whole `"hooks"` object Felix should end up with. Replace the current `"hooks"` object with it and leave
`"permissions"` as it is. The pull hook and the two backup hooks are copied exactly from Felix's settings.json as of
2026-11-30; the `dashboard-event.js` entries are the new ones.

- `UserPromptSubmit` gets a second entry; keep the pull hook (it pulls `origin main` at the start of each turn).
- `SessionEnd` gets a second entry; keep the backup hook.
- `Stop` (backup) stays exactly as it is.

If any of those three existing hooks has changed since then, keep the current version and add only the
`dashboard-event.js` entries.

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "D=\"$CLAUDE_PROJECT_DIR\"; export GIT_TERMINAL_PROMPT=0; git -C \"$D\" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1 || { git -C \"$D\" pull -q --no-rebase origin main >/dev/null 2>&1 || git -C \"$D\" merge --abort >/dev/null 2>&1; }; true",
            "timeout": 20
          }
        ]
      },
      { "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ],
    "PreToolUse": [
      { "matcher": "Agent", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ],
    "PostToolUse": [
      { "matcher": "*", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ],
    "PostToolUseFailure": [
      { "matcher": "Agent", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ],
    "SubagentStart": [
      { "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ],
    "SubagentStop": [
      { "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "bash \"$CLAUDE_PROJECT_DIR/scripts/backup.sh\"",
            "timeout": 90
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "bash \"$CLAUDE_PROJECT_DIR/scripts/backup.sh\"",
            "timeout": 90
          }
        ]
      },
      { "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ]
  }
}
```

Why `PostToolUse` matches `*`: the "step done" lines in the Activity panel come from every tool a subagent uses
(including MCP tools such as Gmail), and Claude Code's matcher filters by tool name, not by "inside a subagent". The
script returns at once for main-agent tools other than `Agent`, `Edit`, `Write` and `MultiEdit`. If those step lines
are not wanted, use `"matcher": "Agent|Edit|Write|MultiEdit"` instead; tasks, subagents and approvals still work and
the Activity panel then shows only start and finish.

## 2. Swify: `~/felix/swify/.claude/settings.json` (Swify Manager applies it)

Only the `dashboard-event.js` entries from section 1, pointing one folder up (not Felix's pull and backup hooks).
Events land in the same `~/felix/.dashboard/events.jsonl`, tagged `"project":"swify"`. In each of those commands,
replace `$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js` with `$CLAUDE_PROJECT_DIR/../scripts/dashboard-event.js`, and
keep Swify's own existing hooks.

## 3. Usage numbers (optional, recommended): status line, on the Mac only

Claude Code gives its exact plan limits (5-hour and weekly percentages and reset times, Pro and Max plans only) to the
status line, and nowhere else on disk. With this setting, the same script saves them to `.dashboard/usage.json` each
time the status line refreshes and prints a short line such as `Opus · 5h 23% · 7d 41%`. It replaces any status line
Felix already has in this project. Without it, the dashboard says there are no exact numbers yet instead of guessing.

Put it in `~/felix/.claude/settings.local.json` on the Mac (create the file if it is missing; Felix's `.gitignore`
already keeps it out of git), or in `~/.claude/settings.json` to apply it in every folder. Do not put it in the
committed `~/felix/.claude/settings.json`: the cloud lane loads that file too, and its status line would write usage
numbers into the cloud copy, where the dashboard never sees them.

```json
{
  "statusLine": { "type": "command", "command": "node ~/felix/scripts/dashboard-event.js statusline" }
}
```

It uses the full `~/felix` path because the docs only promise `$CLAUDE_PROJECT_DIR` for hooks. If Felix lives elsewhere,
change that path.

The numbers refresh whenever an interactive Claude Code session in `~/felix` is open. Headless runs (`claude -p`, the
dashboard's own messages) do not run the status line, so after 15 minutes without an open session the dashboard marks
the numbers "est.".

## 4. Live work in the cloud dashboard (cloud lane and Mac)

The cloud dashboard's Tasks, Subagents, Activity and Today panels read copies of the event log that Felix's backup
pushes to `outputs/dashboard/`. Two changes make that work for the cloud main lane too.

**4a. The hooks.** Section 1 above is all it takes: the cloud lane loads the same committed
`~/felix/.claude/settings.json`, so once its `"hooks"` object matches section 1, the cloud main lane writes
`.dashboard/events.jsonl` in its own container exactly like the Mac does (`.dashboard/` stays gitignored). The script
logs agent names, the short task title Felix gives each subagent, tool names, file names and approval ids. It never
logs prompt text, command text or file contents.

**4b. One file per machine in the backup.** Each machine (and each cloud session) shares its own copy, so the cloud
lane and the Mac never edit the same file and never conflict in git. The dashboard merges every
`outputs/dashboard/events*.jsonl` and uses the newest `outputs/dashboard/usage*.json`. In `~/felix/scripts/backup.sh`,
replace the current block

```bash
# F.E.L.I.X. dashboard (cloud mode) reads these copies: event log tail and usage snapshot. Never prompt text.
if [ -f .dashboard/events.jsonl ] || [ -f .dashboard/usage.json ]; then
  mkdir -p outputs/dashboard
  [ -f .dashboard/events.jsonl ] && tail -n 2000 .dashboard/events.jsonl > outputs/dashboard/events.jsonl
  [ -f .dashboard/usage.json ] && cp .dashboard/usage.json outputs/dashboard/usage.json
fi
```

with

```bash
# F.E.L.I.X. dashboard (cloud mode) reads these copies: event log tail and usage snapshot. Never prompt text.
# One file per machine or cloud session, so the cloud lane and the Mac never write the same file.
if [ -f .dashboard/events.jsonl ] || [ -f .dashboard/usage.json ]; then
  if [ "$(uname)" = Darwin ]; then LANE=mac
  else LANE="cloud-$(date -u +%Y%m%d)-$(printf %s "${CLAUDE_CODE_SESSION_ID:-$(hostname -s)}" | tr -cd 'A-Za-z0-9' | cut -c1-12)"; fi
  mkdir -p outputs/dashboard
  [ -f .dashboard/events.jsonl ] && tail -n 2000 .dashboard/events.jsonl > "outputs/dashboard/events-$LANE.jsonl"
  [ -f .dashboard/usage.json ] && cp .dashboard/usage.json "outputs/dashboard/usage-$LANE.json"
fi
```

Why the date and the session id in the cloud: the date (UTC) comes first so that the dashboard can tell the newest
day's files from older ones, and every cloud container is called `vm`, so the host name alone would put parallel cloud sessions in one
file. A session that runs over several days writes a new dated file each day with the same tail; the dashboard counts
identical lines once. `CLAUDE_CODE_SESSION_ID` is set in Claude Code's cloud sessions; if a hook ever runs
without it, the host name is used instead. The old `outputs/dashboard/events.jsonl` and `usage.json`, if present,
are still read; they can be removed later (that is a deletion, so ask Franchesca first).

The dashboard always reads the Mac's file and the older single files. Of the cloud files of each kind, it reads every
file with the newest date in its name (each dashboard wake-up can start a new cloud session with its own file, and
within one day nothing in the name says which is the main lane), then fills up to 12 files with older days, newest
first. It never reads more than 30 cloud files of a kind, to stay within GitHub's read limits; if more than 30 share
the newest date, it picks 30 by session id and the main lane's file can be missed. Files pile up in
`outputs/dashboard/`, one per cloud session per day. Older ones simply stop counting; clearing them out is a deletion,
so it needs Franchesca's OK first.

## 5. Check it worked

1. Open Claude Code in `~/felix`, send any message that uses a subagent.
2. `tail -3 ~/felix/.dashboard/events.jsonl` shows new lines.
3. Dashboard -> Settings -> Connected sources: Tasks, Subagents, Activity and Stats show "Healthy".

## 6. Models

Messages, approvals, retries and scheduled jobs run the orchestrator with `--model sonnet` unless Settings picks
another model. Subagents keep the models Felix's Triage loop chooses: the dashboard never sets a subagent model and
removes `CLAUDE_CODE_SUBAGENT_MODEL` from the environment it starts Claude Code with.
