# F.E.L.I.X. dashboard — Franchesca's build brief (verbatim, received 2026-11-26)

Mockups: `design/felix_home.png`, `design/felix_usage.png`, `design/felix_agentwork_queue.png`, `design/felix_knowledge.png`, `design/felix_mobile.png`.

---

Build "F.E.L.I.X." (Franchesca's Executive Logistics & Intelligence eXpert): a personal dashboard and Mac app that fronts my Claude Code agent, Felix. Match the mockup screenshots in `design/` (and HTML, if provided) exactly in look and layout. I'm not technical: explain anything you need from me in plain language, one step at a time, and make every decision you reasonably can on your own.

## Where it lives
- Build it in its own folder, `felix-dashboard/`, next to my `felix/` folder (not inside it), so it doesn't clutter Felix's workspace.
- It reads from Felix's folder through one setting, `FELIX_DIR` (default `~/felix`), and never stores its own copy of Felix's data.
- Use git, and back it up to its own private GitHub repo the same way Felix is backed up.

## Stack
- Next.js (App Router) + TypeScript + Tailwind, with three.js (react-three-fiber) for the orb.
- **Mac app:** wrap it with Electron as a real `.app` in my Applications folder: dock icon, menu-bar icon (a small orb) with a quick-ask box, global hotkey ⌥Space to bring it forward, launch at login (toggle in Settings), native macOS notifications. Electron's main process runs the local Felix server (below).
- **Phone:** the same UI as an installable PWA, reached privately from my phone over Tailscale (walk me through installing it on both devices). Never expose it to the public internet.
- **Big always-on screen:** a full-screen "ambient" mode (⌘⇧F): orb, title, Up next and Needs approval only.
- **Data layer:** one typed module per panel (`calendar`, `approvals`, `subagents`, `tasks`, `activity`, `schedules`, `knowledge`, `usage`, `stats`), each with a `mock` and a `real` source behind the same interface. Switch with a setting. Build everything against mock data first, then wire up the real sources.

## Design (minimal, luxury, no clutter)
- Near-black background (#0a0a0b), generous whitespace, 12px-rounded cards with 1px subtle borders.
- Typography: Inter, plus a small monospace for agent names, timestamps and logs.
- Palette: deep plum/amethyst. Accent #6B3FA0, lines/highlights #7D52B8, readable accent text #A68BCF. Champagne gold only sparingly (thin hairline under the title, ring around the logo dot). Status dots: plum = running, muted lavender = waiting, grey = done, soft red = failed.
- No grids, scanlines, neon, HUD brackets or fake status chips. Calm hierarchy, few words.
- Motion: subtle fades and slides only. Respect "reduce motion".
- Remove the "Mockup · example data" footer. When mock data is on, show a tiny "Demo data" label in Settings only.

## Nav
- Desktop: slim left sidebar with Home, Agent (badge = pending approvals), Knowledge, Businesses, Settings; avatar and name at the bottom.
- Phone: bottom tab bar with the same items.
- Top-right: notifications bell (unread dot) and a small usage ring icon that fills with the higher of the two usage limits.
- Businesses: leave it in the nav but show a calm "Coming soon" empty state for now. Don't build the page yet.

## Home
- Title "F.E.L.I.X." (wide letter-spacing, ivory to dusky-lavender gradient, champagne hairline below), with the tagline "Franchesca's Executive Logistics & Intelligence eXpert".
- **Centerpiece: interactive 3D particle orb** (~60k particles on desktop, ~20k on phone, additive blending): outer fragmented shell, inner shell, tilted rings, a softly glowing lavender swirling core, embers and a dim purple glow. It auto-rotates, tilts toward the mouse (or the phone's tilt) and pulses gently.
  - States: idle (slow), listening (rings brighten and ripple), thinking (faster swirl, brighter core), speaking (pulses with the voice volume).
  - Performance: pause rendering when the window is hidden or minimized, cap at 60fps, and drop the particle count automatically on battery or slow devices.
- **Single input bar** "Ask anything…" with mic and send buttons. ⌘K focuses it. Below it: "Say "Hey Felix" or press ⌘K".
- **Conversation:** after I send a message, a compact conversation panel slides up between the orb and the input, streaming Felix's reply (Felix is concise, so keep it small). Esc or a click outside collapses it back to the orb. Past conversations go in a History view inside the panel.
- **Row of 3 quiet cards:**
  - Up next: my next 3 calendar items, with the time in plum for the next one.
  - Needs approval: the top pending item with title, amount/summary and who drafted it, plus Approve / Review buttons. Count in the corner.
  - Subagents: active subagents with name (monospace), one-line task, status dot and elapsed time. Count of active ones in the corner.

## Usage limits popover (from the ring icon), styled like Claude Code
- "Plan usage limits · {plan}" and "See all →" (opens Settings → Usage).
- 5-hour limit: reset time, % used, blue bar.
- Weekly · all models: reset time, % used, plum bar.
- Data: read it from the most reliable local source that doesn't spend tokens (e.g. Claude Code's own usage/rate-limit info, status-line data, or local session logs in `~/.claude`). Check what this version of Claude Code exposes. If exact numbers aren't available, show the best estimate labeled "est." Never call the model to get usage.

## Agent page
- Header: "Agent", with "{n} running · {n} waiting on you".
- **Approval banner** for each pending approval: title, details (e.g. "12 emails · $3,480 total · PDFs attached"), age, and Reject / Approve buttons. Review opens the full details: drafts, attachments, Felix's recommendation.
- **Tasks** with Running / Queued {n} / History tabs. Each row has a status dot, task name, subagent tag, and either a progress bar with "step x of y" (running), "waiting", "done · time", or "failed · Retry".
- **Activity log** for the selected task: timestamped steps in monospace, newest highlighted.
- **Scheduled:** recurring jobs (name and schedule), with a "New" button that opens a simple form (what, when).
- **Today:** tasks done, approvals, and estimated time saved.

## Knowledge page
- Header "Knowledge", with "{n} notes · {n} connections", plus search ("Search memory…") and filter chips: All, People, Projects & businesses, Memory, Files & sources, Ideas & research.
- **Force-directed graph:** muted grey nodes and labels. Me as a larger white node, projects/businesses as plum nodes. Clicking a node highlights it and its links in plum and dims the rest. Drag, zoom and pan. Search jumps to and selects a node.
- **Detail side panel:** name, type, summary, connections count, files, people, last updated, plus "Open note" (opens it in Obsidian if installed, otherwise in a clean read view).

## Settings
- Voice: on/off, wake word on/off (wake word shown as "Hey Felix"), push-to-talk key, voice choice for spoken replies.
- Model: which model Felix runs on.
- Connected sources: Felix folder path, calendar link, Tailscale status, and each source's health (green / needs attention).
- Usage: the full usage breakdown.
- App: launch at login, menu-bar icon, ambient mode, theme (dark only for now), demo data on/off.

## Connecting to Felix (real data)
Felix is the Claude Code agent in `~/felix`. Its knowledge graph is markdown in `memory/` (YAML frontmatter + `[[wikilinks]]`), blockers live in `memory/blockers.md`, tasks in `memory/tasks.md`, and daily logs in `memory/log/`. Swify has its own workspace in `~/felix/swify/` with the same structure. Read Felix's `CLAUDE.md` first to understand the setup.

Build a small **local Felix server** (inside the Electron app, localhost only) that is the only thing touching files or the agent. The UI only talks to this server.

| Panel | Real source |
|---|---|
| Knowledge | Parse `memory/**/*.md` and `swify/memory/**/*.md`: frontmatter `type` → category, `[[wikilinks]]` → connections. Re-index when files change (file watcher, no polling). |
| Needs approval | `memory/blockers.md` (and Swify's), in a structured format (below) |
| Tasks, activity, subagents | An event log written by Claude Code hooks (below) |
| Scheduled | A `schedules.json` in the Felix folder, run by macOS launchd (below) |
| Stats | Computed from the event log and daily logs |
| Up next | My calendar's private read-only iCal link (ask which calendar I use and walk me through finding the link). No sign-in or tokens needed. |
| Usage | See the usage popover above |

**Small changes to Felix's setup (make them, then tell me what changed):**
1. **Event log:** add Claude Code hooks in `~/felix/.claude/settings.json` (and Swify's) that append one JSON line per event to `~/felix/.dashboard/events.jsonl`: request received, subagent started (name, task), step done, subagent finished (status, duration), approval requested, session ended. Check the Claude Code docs for the exact hook events available. Hooks are plain scripts, so they cost no tokens. Add `.dashboard/` to `.gitignore`.
2. **Structured approvals:** update Felix's instructions so each blocker in `blockers.md` has a small YAML block: `id`, `title`, `project`, `summary`, `amount` (if money), `drafted_by`, `created`, `status` (pending/approved/rejected), `details_path`. Felix must only carry out an approval-gated action when its matching `id` has been approved.
3. **Schedules:** recurring jobs in `schedules.json` run through macOS launchd as `claude -p "<task>"` in the Felix folder. The dashboard's Scheduled panel and "New" form edit this file and reload launchd.

**Talking to Felix:** when I send a message, the server runs Claude Code headless in `~/felix` (`claude -p` with streaming JSON output, continuing the current conversation; check `claude --help` for exact flags) and streams the reply to the conversation panel. Approve/Reject updates the blocker's status in `blockers.md`, then sends Felix one short message ("Approved {id}" / "Rejected {id}") so it resumes the work. Retry on a failed task does the same.

## Voice (local, no tokens)
- **Wake word "Hey Felix":** runs locally (e.g. openWakeWord), only while the app is open and the wake word is switched on, with a small listening indicator. Mic permission is requested properly in the Mac app.
- **Speech-to-text:** local Whisper (whisper.cpp) for wake-word and push-to-talk input. Push-to-talk = hold the mic button or a key.
- **Text-to-speech:** a local voice (macOS system voices, or Piper if it sounds better). Speak only when I used voice; typed messages get text replies.
- On the phone, use the mic button only (no always-on wake word).

## Cost rules (important)
- The UI itself never calls the model. Panels read plain data from files and the local server.
- The agent is only called when I send a message, press Approve/Reject/Retry, or a schedule I created runs. No background AI polling, no AI summaries in panels.
- Voice is fully local.
- File watching, not polling, wherever possible.

## Security
- The server listens on localhost only. Phone access goes only through Tailscale and requires a passcode, which I set on first run and which is stored in the macOS Keychain.
- No secrets in the frontend, in git, or in logs.
- Approve buttons show exactly what will happen (recipients, amount) before they act, and money approvals need a second tap to confirm.

## Delivery (build in phases, check in with me between them)
1. **Phase 1:** project setup, design system, sidebar/tab bar, Home with the orb and usage popover, all on mock data.
2. **Phase 2:** the Agent, Knowledge and Settings pages on mock data, plus the Businesses "Coming soon" page.
3. **Phase 3:** the local Felix server and the real data sources (including the small Felix changes above), conversation, and approvals.
4. **Phase 4:** voice, then the Electron Mac app (.app in Applications, menu bar, hotkey, launch at login, notifications), then the phone PWA over Tailscale.

After each phase: run it locally, screenshot every page at 1440×900 and 390×844 (use Playwright), compare against the mockups in `design/`, and fix differences until it matches. Then show me the screenshots and a 3-line summary before starting the next phase.

At the end, give me a plain-English `README.md` covering how to open the app, use it from my phone, add a scheduled job, switch demo data off, and what to do if something shows "needs attention".
