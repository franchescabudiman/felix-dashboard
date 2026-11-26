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

Merge this into the existing `"hooks"` object. Keep the two existing backup hooks: `SessionEnd` gets a second entry,
it does not replace the first.

```json
{
  "hooks": {
    "UserPromptSubmit": [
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
    "SessionEnd": [
      { "hooks": [ { "type": "command", "command": "bash \"$CLAUDE_PROJECT_DIR/scripts/backup.sh\"", "timeout": 90 } ] },
      { "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js\"", "timeout": 5 } ] }
    ]
  }
}
```

The existing `Stop` hook (backup) stays exactly as it is.

Why `PostToolUse` matches `*`: the "step done" lines in the Activity panel come from every tool a subagent uses
(including MCP tools such as Gmail), and Claude Code's matcher filters by tool name, not by "inside a subagent". The
script returns at once for main-agent tools other than `Agent`, `Edit`, `Write` and `MultiEdit`. If those step lines
are not wanted, use `"matcher": "Agent|Edit|Write|MultiEdit"` instead; tasks, subagents and approvals still work and
the Activity panel then shows only start and finish.

## 2. Swify: `~/felix/swify/.claude/settings.json` (Swify Manager applies it)

Same hooks, pointing one folder up. Events land in the same `~/felix/.dashboard/events.jsonl`, tagged `"project":"swify"`.
In every command above, replace `$CLAUDE_PROJECT_DIR/scripts/dashboard-event.js` with
`$CLAUDE_PROJECT_DIR/../scripts/dashboard-event.js`, and keep Swify's own existing hooks.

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

## 4. Check it worked

1. Open Claude Code in `~/felix`, send any message that uses a subagent.
2. `tail -3 ~/felix/.dashboard/events.jsonl` shows new lines.
3. Dashboard -> Settings -> Connected sources: Tasks, Subagents, Activity and Stats show "Healthy".

## 5. Models

Messages, approvals, retries and scheduled jobs run the orchestrator with `--model sonnet` unless Settings picks
another model. Subagents keep the models Felix's Triage loop chooses: the dashboard never sets a subagent model and
removes `CLAUDE_CODE_SUBAGENT_MODEL` from the environment it starts Claude Code with.
