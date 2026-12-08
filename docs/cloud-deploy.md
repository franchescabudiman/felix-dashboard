# F.E.L.I.X. in the cloud: setup and deploy

The dashboard now runs in two places:

- **Cloud** (the default). A private website at `https://felix-agent.pages.dev`, locked to your email with
  Cloudflare Access. It works with your Mac off, and you can install it on your phone as an app. It reads Felix's
  files from the private GitHub repo `franchescabudiman/felix`, which cloud Felix updates after every reply.
- **This Mac.** The local server from Phase 3 (`npm start`, then `http://localhost:3000`). It reads `~/felix` and can
  start Claude Code on the Mac.

Settings → **Where Felix runs** switches between them. "This Mac" can only be picked on the Mac's own dashboard,
while its local server is running.

Cloudflare's free plan and GitHub cost nothing here. Chat messages go to the same Felix you already talk to, so
answering them (and waking Felix for them) uses your Claude plan like any other message to Felix. If usage credits (paid extra usage) are turned
on at https://claude.ai/settings/usage, work that runs past your plan's limit can be billed as overage. Leave them off
to make sure nothing is ever charged.

## What you need to create (once)

Never paste any of these values into a chat with Felix or anyone else. Each one goes only into the secret form named
in its step.

| # | What | Where it is saved |
|---|---|---|
| 1 | Cloudflare Access app for the dashboard (email lock) | Cloudflare Zero Trust |
| 2 | The dashboard's plain settings (team address, AUD tag, your email) | Cloudflare Pages → felix-agent → Settings → Variables and Secrets, type **Text** |
| 3 | A GitHub token that can read and write **only** the felix repo's contents | same form, type **Secret**, name `GITHUB_TOKEN` |
| 4 | Your calendar's private iCal link (optional) | same form, type **Secret**, name `ICAL_URL` |
| 5 | Instant chat answers: the wake-up routine's id and API token, plus the link to Felix's main session for "Open in Claude" | same form: `ROUTINE_ID` and `MAIN_SESSION_URL` (Text), `ROUTINE_FIRE_TOKEN` (**Secret**) |

Felix deploys the site itself (step 0) once you approve the deploy. The project must exist before you can fill in
steps 2 to 5, so step 0 comes first.

### Step 0. First deploy (Felix does this after your OK)

Felix runs `bash scripts/deploy-cloud.sh --deploy` from the felix cloud environment. It builds the site and creates the free
Pages project `felix-agent`. Until step 1 is done, the site answers every visit with "Cloudflare Access is not set
up for this dashboard", so nothing is exposed in between.

### Step 1. Lock it to your email (Cloudflare Access)

The same kind of lock as the knowledge graph site (felix-kg.pages.dev).

1. Open https://one.dash.cloudflare.com and pick your account.
2. Go to **Access → Applications → Add an application → Self-hosted**.
3. Application name: `F.E.L.I.X.`. Session duration: **1 month** (so the phone app does not ask you to sign in
   every day).
4. Application domain: `felix-agent.pages.dev`. Add a second domain: `*.felix-agent.pages.dev` (preview links).
5. Policy: name `Only me`, action **Allow**, rule **Emails** = your email address.
6. Login method: **One-time PIN** (a code by email, like felix-kg).
7. Save. Open the app again and copy its **Application Audience (AUD) Tag**. You need it in step 2.
8. Your team address is shown in Zero Trust **Settings** as your team domain. It looks like
   `https://<your-team>.cloudflareaccess.com`.

### Step 2. The dashboard's plain settings

In the Cloudflare dashboard: **Workers & Pages → felix-agent → Settings → Variables and Secrets → Add**
(environment: Production). Add these three as type **Text**. All three are required:

| Name | Value |
|---|---|
| `ACCESS_TEAM_DOMAIN` | your team address from step 1.8, e.g. `https://yourteam.cloudflareaccess.com` |
| `ACCESS_AUD` | the AUD tag from step 1.7 |
| `ALLOWED_EMAIL` | your email address (the same one as in the Access policy) |

The site checks the Access sign-in on every request itself too (signature, team, AUD tag, expiry and email). If any
of these three is missing, it refuses everything. (`GITHUB_REPO` is optional; it defaults to `franchescabudiman/felix`.)

### Step 3. GitHub token (read and write the felix repo's files only)

1. Open https://github.com/settings/personal-access-tokens/new (Settings → Developer settings → Personal access
   tokens → **Fine-grained tokens** → Generate new token).
2. Token name: `felix-dashboard`. Expiration: 1 year (GitHub reminds you before it ends).
3. Resource owner: `franchescabudiman`.
4. Repository access: **Only select repositories** → `felix`.
5. Permissions → Repository permissions → **Contents: Read and write**. Leave everything else as it is
   ("Metadata: Read" is added automatically).
6. Generate, copy the token, and paste it straight into the form from step 2 as type **Secret**, name `GITHUB_TOKEN`.
   Then close the GitHub page. Do not save it anywhere else.

What the dashboard writes with it, and nothing else: the `status:` line of one of Felix's approvals when you press
Approve or Reject, your messages in `memory/inbox/chat.md`, new jobs in `schedules.json`, and the one
`- review:` line of a Swify loop note (`swify/memory/loops/{marketing,operations,legal,finance}/<note>.md`) when you press
**Mark reviewed** (or **Mark pending**) on the Businesses tab. Swify's other files are never written. Each write is one commit whose message starts with `dashboard:`.

### Step 4. Calendar (optional)

1. Google Calendar on a computer → Settings (gear) → your calendar on the left → **Integrate calendar**.
2. Copy **Secret address in iCal format**.
3. Paste it into the form as type **Secret**, name `ICAL_URL`.

The link is fetched by the site's server part every 10 minutes at most and never reaches the page.

### Step 5. Chat: answers from Felix, in the dashboard

A message you send in the cloud dashboard is saved to Felix's inbox in the repo (`memory/inbox/chat.md`). The one
main Felix you already talk to answers it and writes its answer to `memory/inbox/replies/<conversation>-<n>.md`; the
dashboard shows that answer in the same thread on the Threads page.

**Instant answers (recommended): wake Felix when you send.** Felix has a routine bound to its main session,
"Dashboard → Felix (wake on message)" (`trig_01RuX24NJgid4TgNCg5hvZQD`). When the dashboard has its API token, each
message is saved first and then the dashboard pokes that routine, so Felix starts on it right away. The poke only says
"dashboard note <turn id>"; your message itself stays in the repo. One-time setup:

1. Open https://claude.ai/code, go to your routines, and open "Dashboard → Felix (wake on message)".
2. Add an **API** trigger to it and generate its token. Copy the token.
3. In the form from step 2 (Cloudflare → felix-agent → Settings → Variables and Secrets), add:
   - `ROUTINE_ID`, type **Text**: `trig_01RuX24NJgid4TgNCg5hvZQD`
   - `ROUTINE_FIRE_TOKEN`, type **Secret**: the token you copied. Paste it only there; never in a chat.
4. Felix redeploys (step 6).

Each wake starts Felix's work like any message to Felix, so it uses your Claude plan's usage. Keep extra usage (usage
credits) turned off at https://claude.ai/settings/usage so nothing can be billed beyond your plan. Claude allows 30
wakes an hour; after that the dashboard saves messages as notes only and says so. Not yet verified: whether a poke
reaches the main lane. Per Claude's routines-fire reference, each fire may start a NEW session of the routine rather
than waking the main Felix session. Either way the answer comes the same way: the session that runs reads the inbox
and writes the reply file, and the dashboard shows it. If a poke fails, the message is still saved and the dashboard
says Felix answers at its next turn. If only one of `ROUTINE_ID` and `ROUTINE_FIRE_TOKEN` is set (or the id is not
valid), the dashboard says "Wake-up not set up" with the reason, in the chat and in Settings → Connected sources.

What you see after sending:

- **"Sent · Felix is on it"**: saved and Felix was woken. The answer appears here when Felix has written it. If there
  is still no answer after 10 minutes, it says so and offers **Open in Claude**.
- **Progress line**: above that text, "Waiting for Felix to start · 42s" becomes "Working: <step> · 2m 05s" once Felix
  runs `scripts/inbox_status.py <turn id> working "<step>"` (it pushes `memory/inbox/status/<turn id>.json`); a failed run
  shows "Felix hit an error: <reason>". The pill at the top of the thread list says "No messages waiting" or what is running.
  Cost is per waiting message and per open page (each device counts): the page reads that status file every 5 s and the
  reply every 15 s (about 960 GitHub calls an hour, limit 5000 an hour), slowing to a status read every 15 s and a reply
  read every 60 s (300 an hour) after 15 minutes. After Felix says done, the reply is read at the next 3 polls, then at
  that normal pace. A page follows at most 3 saved waiting threads (the newest, under 3
  hours old) plus its own sends; the others show as waiting without polling until one ahead of them is answered. The
  thread list itself reloads once a minute (and when you come back to the page or a reply lands): 2 GitHub reads (the inbox and the reply folder listing, which carries each
  file's sha) plus one per new or changed reply, about 120 an hour per open page; an unchanged reply is never read
  again, and a changed one shows at the next reload. Nothing is read while the page is hidden.
- **"Saved for Felix · … Felix answers at its next turn, the next time it runs"**: saved, but Felix was not woken
  (no token yet, the hourly limit, or the poke failed; the reason is shown). "Next turn" means the next time the
  main-lane Felix runs: when you message Felix in the Claude app, or a scheduled run. On a phone-only day that can be
  hours. **Open in Claude** is the instant path: open Felix's session, send it any message, and it answers the
  dashboard message in that turn.
- There is no time limit, and you can keep typing meanwhile. Each message waits for its own answer.
- **Open in Claude** appears as a button under the input and on waiting messages once `MAIN_SESSION_URL` (type
  **Text**) is set to the address of Felix's main session in the Claude app (it starts with `https://claude.ai/`).
  Felix can add this value itself.
- A chat message never approves a hard-rule action (deleting files, spending money, live trading, first contact with
  someone). Use the Approve buttons for those.

### Step 6. Redeploy and check

After adding variables, Felix runs `bash scripts/deploy-cloud.sh --deploy` again (Cloudflare applies new variables only to new
deploys). Then open `https://felix-agent.pages.dev`, sign in with the emailed code, and check Settings →
Connected sources: each line says "Healthy" or what is missing.

### Install it on your phone

- iPhone (Safari): open the address, sign in, tap **Share → Add to Home Screen**.
- Android (Chrome): open the address, sign in, tap **⋮ → Install app** (or Add to Home screen).

The app keeps only the site's own files (scripts, styles, fonts, icons) for speed. Approvals, messages and every other
piece of Felix's data are always loaded fresh and never stored on the phone.

## Changes Felix applies to its own setup

Apart from the Mac's `git pull --ff-only` (below), the dashboard never edits Felix's folder. Felix applies these (they cost no tokens), then tells you what changed.

1. **Pull at the start of each turn**, so Felix sees your approvals and messages from the dashboard: add a
   `UserPromptSubmit` hook to `~/felix/.claude/settings.json`:
   `{ "hooks": [ { "type": "command", "command": "D=\"$CLAUDE_PROJECT_DIR\"; export GIT_TERMINAL_PROMPT=0; git -C \"$D\" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1 || { git -C \"$D\" pull -q --no-rebase origin main >/dev/null 2>&1 || git -C \"$D\" merge --abort >/dev/null 2>&1; }; true", "timeout": 20 } ] }`.
   It skips the pull while a merge is in progress (so a conflict Felix is resolving is never thrown away) and never prompts for credentials.
   If a pull ever hits a merge conflict, the hook backs out of it, so the folder is never left half-merged.
   The Mac's FELIX local gets it too, which is how it picks up manual work while the Mac is on. The Mac's dashboard
   also runs `git pull --ff-only` in `~/felix` before it lists manual work (at most once a minute, or when you press
   "Check for new work"); if that cannot fast-forward, it shows the reason and the copy on the Mac.
2. **Share the event log and usage numbers**: apply the hooks in `docs/felix-hooks.md` section 1 (the cloud lane uses
   the same settings file) and the per-machine backup block in section 4b. Tasks, Subagents, Activity, Today and the
   usage estimate in the cloud come from `outputs/dashboard/events-<lane>.jsonl` and `usage-<lane>.json`, one file
   per machine or cloud session. Until then, those panels say "No live activity yet". The event log holds agent
   names, short task titles, tool and file names and approval ids; never prompt or command text.
3. **CLAUDE.md lines**:
   - *Dashboard inbox:* each turn, read `memory/inbox/chat.md`. For every turn with `status: noted` that has no reply
     file yet, act on it and write a short reply to its `reply:` path (`memory/inbox/replies/<id>.md`). Never edit
     `chat.md`. Turns with `via: routine` are answered by their own session. Turns in `dashboard-actions` such as
     "Approved S-… (Swify)" are decisions to relay to Swify Manager.
   - *Manual work:* for work only the Mac can do, write the handoff file (`/local-handoff`) and add a block to
     `memory/blockers.md`:
     ````
     ```manual
     id: M-YYYYMMDD-short-slug
     title: one line
     summary: one line
     handoff: outputs/handoffs/YYYY-MM-DD-slug.md
     created: YYYY-MM-DD
     status: waiting      # waiting / picked-up / done / blocked
     ```
     ````
     FELIX local, at the start of a turn on the Mac: for each `waiting` item, set `picked-up`, follow the handoff,
     then set `done` or `blocked` and log the result under "Local lane". The dashboard shows "Waiting for your Mac"
     until the status changes.
   - *Schedules:* jobs added in the cloud dashboard land in `schedules.json`; at its next turn Felix creates the
     matching cloud scheduled task.
   - *Approvals from the dashboard* arrive as a commit `dashboard: Approved <id>` that changes only that block's
     `status:` line. Felix treats it exactly like "Approved <id>" in chat, then logs it (the log line naming the id is
     what turns the dashboard's "Saved" into "Felix picked it up").
   - *Approvals with options* (A/B/C decisions): add to the block
     ````
     options:
       - A: Research another route
       - B: Reconnect the existing Gmail+Drive connectors to admin@
       - C: Park it
     recommended: A
     ````
     The dashboard then shows one button per option ("A · Research another route", the recommended one marked) and a
     small Reject. Picking one asks for a second tap that names the option (and the amount, if any). It sets
     `status: approved` and adds or replaces a `choice: A` line in that block only; the commit says
     `dashboard: Approved <id> (choice A)`. Swify items are never written: Felix's inbox gets
     "Approved <id> (Swify, choice A)". Blocks without options keep plain Approve / Reject.
4. **memory-check**: reply files in `memory/inbox/replies/` are short answers without frontmatter; let
   `scripts/memory-check.py` skip `memory/inbox/`.

## Models

The orchestrator (Felix) runs on Sonnet by default, on the Mac (`--model sonnet` for messages, approvals, retries and
scheduled jobs; Opus can be picked in Settings). Subagents are not forced onto one model:
Felix's Triage loop picks each one's model through the Agent tool, and the dashboard removes any
`CLAUDE_CODE_SUBAGENT_MODEL` from the environment before it starts Claude Code.

## Cloud mode on the Mac (optional)

On the Mac's own dashboard, "Cloud" reads the same GitHub repo through the local server. It needs
`FELIX_GITHUB_TOKEN` (a second fine-grained token made like step 3) in the environment that starts the local server.
Without it, Cloud mode on the Mac says so; "This Mac" works as before. Other optional names there:
`FELIX_CLOUD_ICAL_URL`, `FELIX_MAIN_SESSION_URL`, `FELIX_ROUTINE_ID`, `FELIX_ROUTINE_FIRE_TOKEN`.

## How it works (for Felix)

- `src/cloud/entry.ts` is the Pages worker (`_worker.js`): checks Access, serves the static site (inlined in the
  worker, since Pages' asset upload does not work through the cloud proxy) and `/api/cloud/*`.
- `src/cloud/worker.ts` is the API, `src/cloud/github.ts` the GitHub client (30 s read cache), `src/cloud/access.ts`
  the Access token check. Parsers are shared with the Mac server (`src/server/parse.ts`).
- Approval states in the cloud: **Saved** (the commit succeeded) → **Felix picked it up** (a later commit adds a line
  naming the id to a daily log, the block moves under "Resolved", or Swify's status changes). Nothing is shown as
  sent or done before the commit succeeds.
- `scripts/build-cloud.mjs` builds `dist/_worker.js` (fails if the worker would import Node modules or near the free
  3 MB limit). It reuses `.next`, so run `npm run build` again before `npm start` on the Mac.

## Testing (fakes only)

- `npm test` includes `test/cloud.test.ts` (approvals and options, inbox chat, wake-up and its hourly limit, merged event files, notes, schedules, Access) against
  `test/fixtures/fake-cloud.mjs`, a local fake of GitHub, the routine endpoint and Access. It never calls the real
  GitHub, Claude or Cloudflare.
- Screenshots of both modes:
  ```
  node scripts/phase3-fixture.mjs /tmp/fx            # fake repo for the cloud
  node test/fixtures/fake-cloud.mjs /tmp/fx 8790     # prints {"base", "token"}
  (cd test/fixtures && python3 -m http.server 8765 --bind 127.0.0.1) &
  node scripts/build-cloud.mjs
  CLOUD_ENV='{"GITHUB_TOKEN":"gh-fake-token","GITHUB_API":"http://127.0.0.1:8790","ROUTINE_API":"http://127.0.0.1:8790","ROUTINE_ID":"r1","ROUTINE_FIRE_TOKEN":"routine-fake-token","MAIN_SESSION_URL":"https://claude.ai/code/session_main_fake","ICAL_URL":"http://127.0.0.1:8765/calendar.ics","ACCESS_TEAM_DOMAIN":"http://127.0.0.1:8790","ACCESS_AUD":"fake-aud","ALLOWED_EMAIL":"franchesca@example.com"}' node scripts/cloud-local.mjs 8788 &
  node scripts/phase3b-shots.cjs cloud http://felix.localhost:8788 http://127.0.0.1:8790 <token>
  npm run build
  node scripts/phase3-fixture.mjs /tmp/mac
  FELIX_DIR=/tmp/mac FELIX_CLAUDE_BIN=$PWD/test/fixtures/fake-claude.mjs FAKE_CLAUDE_LOG=/tmp/claude.log npx next start -H 127.0.0.1 -p 3100 &
  node scripts/phase3b-shots.cjs mac http://127.0.0.1:3100 /tmp/mac /tmp/claude.log
  ```
  Saves to `review/phase3b/`. Stop every server afterwards.
