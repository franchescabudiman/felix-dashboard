# F.E.L.I.X. dashboard: agent instructions

Read `README.md` for what the dashboard does and where things are. Before you report any change, run all four and fix what fails:

```
npm test                       # unit tests plus test/rules.test.ts (the rules below)
npx tsc --noEmit
npm run build
node scripts/build-cloud.mjs   # builds dist/_worker.js; never deploys
```

There is no CI. `npm test` is the one command, locally and anywhere else.

- Never run `scripts/deploy-cloud.sh`, not even with `--help`: read its source. Felix deploys after QA PASS and Franchesca's OK.
- This machine is shared. Start test servers on a private port (for example 8950) and stop only the PIDs you started.
- An exception to a rule goes on the offending line as a comment with the reason, an expiry date and the name of the person who approved it.

## Rules and what enforces them

When a correction repeats, fix it at the highest level that works: architecture (one owner, one way), then types, then a test or lint whose message names the fix, and docs last. Add the rule here. Remove a rule once its mistake cannot happen.

| Rule | Enforced by | Past mistakes |
|---|---|---|
| A deploy script does nothing unless its arguments are exactly `--deploy` (or `--dry-run`). | `test/rules.test.ts` (deploy guard). | 2026-11-29: `deploy-portfolio.py --help` published unreviewed work. `scripts/deploy-cloud.sh` also deployed on `--help` until branch correct-1. |
| A path that came from data or a request is read or written only through `felixFile()` / `readFelix()` (`src/server/felix-dir.ts`). They apply `safeRel()` (`src/server/parse.ts`, which the cloud worker also uses, including for `POST /businesses/review`) and never follow a symlink. | Architecture: one path check, and `realInside` is gone, so the old import fails to compile. `test/rules.test.ts` fails when a file under `src/` gains a direct `fs` read or write, imports `fs` by name or in a new file, or builds a path from `felixDir()` outside its fixed-path baseline. `test/approvals.test.ts` fails if any real `details_path` or `handoff` in Felix's blockers files falls outside the allowlists, so check real values before narrowing one. The symlink and refusal tests in `test/businesses.test.ts`, `test/approvals.test.ts` and `test/review.test.ts`. | Businesses QA round 1 (2026-12-02): a symlinked loop note exposed a secret file. The handoff route never checked the deny list. |
| "Sent" is recorded only after Felix's run has ended without an error. | Architecture and types: `sentLog()` (`src/server/sent-log.ts`) owns the records; `mark()` accepts only "sending" or "unsent", and only `settle(ended)` writes "sent". `test/rules.test.ts` fails on any other writer. Late-failure tests in `test/approvals.test.ts` and `test/manual.test.ts`. | Phase 3 QA rounds 1 and 2 (2026-11-26): "Sent" as soon as a run started, then after an 8 s window. |
| Newest-first lists sort through `newestFirst(items, day, sameDay)` (`src/lib/time.ts`), which makes you choose the same-day order. Name files with a sortable date first. | Types: `sameDay` is required. `test/rules.test.ts` fails on a bare `.sort()` or a hand-written date or name comparator. The same-day tests in `test/cloud.test.ts` and `test/businesses.test.ts`. | 2026-11-30 (two rounds): event files kept by whole name dropped the live lane. 2026-12-02: same-day loop notes in slug order. |
| HTML from notes reaches the page only through `toHtml()` (`src/components/knowledge/note-html.ts`); any `srcDoc` iframe has `sandbox=""`. | `test/rules.test.ts` fails on `dangerouslySetInnerHTML` not fed by `toHtml()`, `srcDoc` without `sandbox=""`, or a second `esc`/`toHtml`. `note-html.test.ts` checks quotes and markup inside wikilinks. | Phase 2 QA round 1 (2026-11-26): stored XSS through a quote in a wikilink. The carry-over: code and bold markup landed inside `data-note`. |
| Never `fuser -k`, `pkill`, `killall` or `pgrep … \| xargs kill` on this machine. Stop the server process itself, not its `npx` wrapper, and check the port with `curl`. | `felix/scripts/bash-guard.py`, a PreToolUse hook: not wired yet (needs Franchesca's OK for the settings change). Until then, nothing enforces this rule. | Builder and reviewer lessons; port clashes between parallel sessions (2026-11-23). |
| Returning visitors get fresh files after a deploy. | Next.js hashed `/_next/static/` names, and `public/sw.js` keeps one cache per build (`/sw.js?v=<build id>`). | Portfolio QA rounds 5 and 6 (2026-11-25, enforced there by `check_versions()` in `felix/scripts/deploy-portfolio.py`); this repo's per-build cache came from dual-mode QA round 1. |
| UI state for a message, a note or an item lives in a slot keyed by its own id, never in "the last one". An effect that sets state returns the same object when nothing changed. | Docs only: a judgment call, and no React lint is installed. Write a test for the reducer or helper (as `pruneSaved` has) when you add one. | Chat (2026-11-30): a second message stopped the first one's poll. Mark reviewed round 1 (2026-12-02): a render loop pegged the CPU. |
| Loop run times shown on the Businesses page match the real triggers. | Nothing yet. The times live in Claude scheduled triggers, not in a repo file, so `RUNS` in `BusinessesPage.tsx` and Legal's and Finance's schedules in `src/server/loop-notes.ts` are copied by hand. Update both whenever a trigger moves. | 2026-12-02: Legal moved from daily at 8:41 AM to every 3 h, and the page needed a code change. |
