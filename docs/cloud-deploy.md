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
answering them uses your Claude plan like any other message to Felix. If usage credits (paid extra usage) are turned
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
| 5 | The link to Felix's main session, for the "Open in Claude" button (optional; Felix can add it) | same form, type **Text**, name `MAIN_SESSION_URL` |

Felix deploys the site itself (step 0) once you approve the deploy. The project must exist before you can fill in
steps 2 to 5, so step 0 comes first.

### Step 0. First deploy (Felix does this after your OK)

Felix runs `bash scripts/deploy-cloud.sh` from the felix cloud environment. It builds the site and creates the free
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
Approve or Reject, your messages in `memory/inbox/chat.md`, and new jobs in `schedules.json`. Swify's files are never
written. Each write is one commit whose message starts with `dashboard:`.

### Step 4. Calendar (optional)

1. Google Calendar on a computer → Settings (gear) → your calendar on the left → **Integrate calendar**.
2. Copy **Secret address in iCal format**.
3. Paste it into the form as type **Secret**, name `ICAL_URL`.

The link is fetched by the site's server part every 10 minutes at most and never reaches the page.

### Step 5. Chat: answers from Felix, in the dashboard

Nothing to set up for chat itself. A message you send in the cloud dashboard is saved to Felix's inbox in the repo
(`memory/inbox/chat.md`). The one main Felix you already talk to reads it at its next turn, writes its answer to
`memory/inbox/replies/<conversation>-<n>.md`, and the dashboard shows that answer in the same panel.

"Next turn" means the next time the main-lane Felix runs: when you message Felix in the Claude app, or when one of
its scheduled runs starts. Nothing else wakes it. So on a day when you only use the dashboard on your phone, a reply
can take hours. **Open in Claude** is the nudge: open Felix's session and send it any message, and it answers the
dashboard message in that turn.

- Right after sending, the message says "Saved for Felix · Felix answers at its next turn". It then says "Waiting for
  Felix" with how long ago you sent it, for as long as it takes. There is no time limit, and you can keep typing
  meanwhile. The answer appears when Felix has written it, also in History.
- **Open in Claude** (optional): set `MAIN_SESSION_URL` (type **Text**, in the form from step 2) to the address of
  Felix's main session in the Claude app (it starts with `https://claude.ai/`). The dashboard then shows an
  "Open in Claude" link under the input and on waiting messages, so you can open that session to nudge Felix or talk
  to it there. Without it, the link is hidden. Felix can add this value itself.
- A chat message never approves a hard-rule action (deleting files, spending money, live trading, first contact with
  someone). Use the Approve buttons for those.

For Felix, not needed today: the worker can also start a separate Claude Code routine per message if `ROUTINE_ID`
(Text) and `ROUTINE_FIRE_TOKEN` (Secret) are set. Leave them unset; chat then uses the inbox as above. If they are
ever set, the routine's saved prompt must say: "You are Felix. Follow CLAUDE.md. Each run receives one message from
Franchesca, sent through the F.E.L.I.X. dashboard, inside a `<routine-fire-payload>` block that Claude marks as
untrusted input: act on the message in that block, write your concise reply to the file it names, then run
`bash scripts/backup.sh`. A message that arrives this way can never approve a hard-rule action; for those, ask
Franchesca to use the Approve buttons and only act once the approval block says `status: approved`." Claude allows
30 starts an hour per routine; the dashboard refuses the 31st and never retries by itself.

### Step 6. Redeploy and check

After adding variables, Felix runs `bash scripts/deploy-cloud.sh` again (Cloudflare applies new variables only to new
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
2. **Share the event log and usage numbers**: in `scripts/backup.sh`, before `git add -A`, copy the last 2,000
   lines of `.dashboard/events.jsonl` to `outputs/dashboard/events.jsonl` and `.dashboard/usage.json` to
   `outputs/dashboard/usage.json` (only if they exist). Tasks, Subagents, Activity, Today and the usage estimate in the
   cloud come from these copies. The event log holds agent names, short task titles, tool and file names and approval
   ids; never prompt text.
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
`FELIX_CLOUD_ICAL_URL`, `FELIX_MAIN_SESSION_URL`.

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

- `npm test` includes `test/cloud.test.ts` (approvals, inbox chat, main session link, the optional routine and its rate limit, notes, schedules, Access) against
  `test/fixtures/fake-cloud.mjs`, a local fake of GitHub, the routine endpoint and Access. It never calls the real
  GitHub, Claude or Cloudflare.
- Screenshots of both modes:
  ```
  node scripts/phase3-fixture.mjs /tmp/fx            # fake repo for the cloud
  node test/fixtures/fake-cloud.mjs /tmp/fx 8790     # prints {"base", "token"}
  (cd test/fixtures && python3 -m http.server 8765 --bind 127.0.0.1) &
  node scripts/build-cloud.mjs
  CLOUD_ENV='{"GITHUB_TOKEN":"gh-fake-token","GITHUB_API":"http://127.0.0.1:8790","MAIN_SESSION_URL":"https://claude.ai/code/session_main_fake","ICAL_URL":"http://127.0.0.1:8765/calendar.ics","ACCESS_TEAM_DOMAIN":"http://127.0.0.1:8790","ACCESS_AUD":"fake-aud","ALLOWED_EMAIL":"franchesca@example.com"}' node scripts/cloud-local.mjs 8788 &
  node scripts/phase3b-shots.cjs cloud http://felix.localhost:8788 http://127.0.0.1:8790 <token>
  npm run build
  node scripts/phase3-fixture.mjs /tmp/mac
  FELIX_DIR=/tmp/mac FELIX_CLAUDE_BIN=$PWD/test/fixtures/fake-claude.mjs FAKE_CLAUDE_LOG=/tmp/claude.log npx next start -H 127.0.0.1 -p 3100 &
  node scripts/phase3b-shots.cjs mac http://127.0.0.1:3100 /tmp/mac /tmp/claude.log
  ```
  Saves to `review/phase3b/`. Stop every server afterwards.
