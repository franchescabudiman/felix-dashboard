/**
 * Repo rules: checks for mistakes agents made here more than once (the table in CLAUDE.md lists them).
 * Each failure message names the file or function to use instead. RULES_ROOT points the checks at another copy of the
 * repo (used to prove a rule fails on the old mistake); it defaults to this repo.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const ROOT = process.env.RULES_ROOT || path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("rule: a deploy script does nothing unless its arguments are exactly --deploy (or --dry-run)", () => {
  const bad: string[] = [];
  for (const name of fs.readdirSync(path.join(ROOT, "scripts")).filter((n) => /^deploy/.test(n))) {
    const rel = `scripts/${name}`;
    if (!name.endsWith(".sh")) {
      bad.push(`${rel}: only .sh deploy scripts have a guard rule here. Write it in bash like scripts/deploy-cloud.sh, or add a rule for this file type.`);
      continue;
    }
    // The first command, after the shebang, comments and `set` lines, must be the guard, and its catch-all must exit.
    const lines = read(rel).split("\n");
    const first = lines.findIndex((l) => l.trim() && !/^\s*(#|set\s)/.test(l));
    const guard = lines.slice(first, first + 4).join("\n");
    const ok = /^case "\$\*" in\n\s*--deploy( \| --dry-run)?\) ;;\n\s*\*\).*\bexit 1\b/.test(guard) || /^\[ "\$\*" = "--deploy" \] \|\| \{.*\bexit 1; \}/.test(guard);
    if (!ok) bad.push(`${rel}: its first command must refuse every argument list except an exact --deploy. Copy the \`case "$*" in\` block at the top of scripts/deploy-cloud.sh. (On 2026-11-29 a deploy script run with --help published unreviewed work.)`);
  }
  assert.deepEqual(bad, []);
});

/** Files under src/ that read files directly, and how many such calls each may have (fixed paths only). */
const DIRECT_READS: Record<string, number> = {
  "src/server/felix-dir.ts": 2, // felixFile/readFelix and readDash: the owners
  "src/server/approvals.ts": 2, // the two fixed blockers.md paths
  "src/server/events.ts": 1, // .dashboard/events.jsonl
  "src/server/kg.ts": 2, // graph.json, and a note after felixFile
  "src/server/launchd.ts": 2, // ~/Library/LaunchAgents
  "src/server/loops.ts": 2, // a loop folder, and a note's bytes for the review write, both after felixFile
  "src/server/manual.ts": 1, // memory/blockers.md
  "src/server/schedules.ts": 2, // schedules.json
};

/** Files under src/ that write files, and how many write calls each may have. */
const DIRECT_WRITES: Record<string, number> = {
  "src/server/felix-dir.ts": 5, // writeAtomic itself and writeDash
  "src/server/approvals.ts": 1, // blockers.md status line, after felixFile
  "src/server/loops.ts": 1, // a loop note's review line, after felixFile
  "src/server/events.ts": 1, // .dashboard/events.jsonl
  "src/server/launchd.ts": 2, // ~/Library/LaunchAgents
  "src/server/schedules.ts": 2, // schedules.json
};

/** Files under src/ that build paths from felixDir() themselves (fixed paths only), and how many times. */
const FELIX_DIR_PATHS: Record<string, number> = {
  "src/server/felix-dir.ts": 2, // the owner
  "src/server/approvals.ts": 1, // blockers.md
  "src/server/kg.ts": 1, // graph.json
  "src/server/manual.ts": 2, // blockers.md and git pull
  "src/server/schedules.ts": 1, // schedules.json
  "src/server/watch.ts": 4, // watched folders
  "src/server/launchd.ts": 1, // the job's working folder
  "src/server/runner.ts": 1, // Claude Code's working folder
  "src/app/api/health/route.ts": 1, // health checks
};

/** Source files under `dir` (.ts/.tsx, tests excluded), as repo paths. */
const walk = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) && !d.name.endsWith(".test.ts") ? [`${dir}/${d.name}`] : []));

test("rule: files in Felix's folder are opened through felixFile()/readFelix() (allowlist, no symlinks)", () => {
  const bad: string[] = [];
  for (const rel of walk("src")) {
    // fs must come in as a default import (`import fs from "node:fs/promises"`) so the counts below see every call.
    const imports = read(rel).match(/(import\s[^;]*?from\s*|require\(\s*|import\(\s*)["'](node:)?fs(\/promises)?["']/g) ?? [];
    if (imports.length && !(rel in DIRECT_READS || rel in DIRECT_WRITES || rel === "src/server/watch.ts" || rel === "src/app/api/health/route.ts")) {
      bad.push(`${rel}: imports fs but is not in the allowlist above. Read or write Felix's files with readFelix()/felixFile() from src/server/felix-dir.ts.`);
    }
    for (const i of imports) if (!/^import (fs|fsSync) from/.test(i)) bad.push(`${rel}: \`${i}\` hides fs calls from this rule. Use \`import fs from "node:fs/promises"\`, or better readFelix()/felixFile() from src/server/felix-dir.ts.`);
    const n = (read(rel).match(/\b(fs|fsSync)\.(readFile|readdir|open|createReadStream|readFileSync|readdirSync|openSync)\(/g) ?? []).length;
    const allowed = DIRECT_READS[rel] ?? 0;
    if (n > allowed) bad.push(`${rel}: ${n} direct file reads, ${allowed} allowed. Open Felix's files with readFelix(rel, allow) or felixFile(rel, allow) from src/server/felix-dir.ts: they apply the shared path allowlist (safeRel in src/server/parse.ts) and never follow a symlink. (Businesses QA, 2026-12-02: a symlinked loop note exposed a secret file.)`);
    const w = (read(rel).match(/\b(fs|fsSync)\.(writeFile|appendFile|rename|rm|unlink|copyFile|writeFileSync|appendFileSync|renameSync|rmSync|unlinkSync)\(|\bwriteAtomic\(/g) ?? []).length;
    const wAllowed = DIRECT_WRITES[rel] ?? 0;
    const d = (read(rel).match(/\bfelixDir\(\)/g) ?? []).length;
    const dAllowed = FELIX_DIR_PATHS[rel] ?? 0;
    if (d > dAllowed) bad.push(`${rel}: calls felixDir() ${d} times, ${dAllowed} allowed (fixed paths only). A path that comes from data or a request goes through felixFile(rel, allow) in src/server/felix-dir.ts instead.`);
    if (w > wAllowed) bad.push(`${rel}: ${w} file writes, ${wAllowed} allowed. Write into Felix's folder only to a path from felixFile(rel, allow) (src/server/felix-dir.ts), with writeAtomic(), as reviewNote in src/server/loops.ts does.`);
  }
  assert.deepEqual(bad, []);
});

test("rule: \"sent\" records are written only by sentLog() in src/server/sent-log.ts", () => {
  const bad = walk("src").filter((rel) => rel !== "src/server/sent-log.ts" && /writeDash\(\s*(["'`]sent-|SENT\b)/.test(read(rel)))
    .map((rel) => `${rel}: writes a .dashboard/sent-*.json record itself. Use sentLog(file) from src/server/sent-log.ts: mark() for "sending"/"unsent", settle(ended) for "sent", which waits for Felix's run to end. (QA failed twice on 2026-11-26 for "Sent" before Felix had it.)`);
  assert.deepEqual(bad, []);
});

test("rule: newest-first lists sort through newestFirst() in src/lib/time.ts (same-day order is chosen, not left to the name)", () => {
  const bare = /\.sort\(\s*\)/; // whole-name sort: within one day it orders by session id or slug
  const byDate = /\.sort\(\s*\(\s*a\s*,\s*b\s*\)\s*=>\s*\(?\s*a\.(date|day|name)\b/; // hand-written date comparator
  const bad = walk("src").flatMap((rel) => read(rel).split("\n").flatMap((l, i) => (bare.test(l) || byDate.test(l)
    ? [`${rel}:${i + 1}: sorts by name or date by hand. Use newestFirst(items, day, sameDay) from src/lib/time.ts and say how one day's items are ordered. (QA failed on this 2026-11-30 and 2026-12-02.)`]
    : [])));
  assert.deepEqual(bad, []);
});

test("rule: HTML from notes reaches the page only through toHtml() or a sandboxed iframe", () => {
  const bad = walk("src").flatMap((rel) => read(rel).split("\n").flatMap((l, i) => [
    ...(/dangerouslySetInnerHTML/.test(l) && !/__html: [^}]*\btoHtml\(/.test(l)
      ? [`${rel}:${i + 1}: raw HTML not built by toHtml(). Render note text with toHtml() from src/components/knowledge/note-html.ts, which escapes every value (stored XSS through a note link, QA 2026-11-26).`] : []),
    ...(/\bsrcDoc=/.test(l) && !/\bsandbox=""/.test(l)
      ? [`${rel}:${i + 1}: srcDoc without sandbox="". Give the iframe sandbox="" (no scripts, no same-origin), as in src/components/businesses/BusinessesPage.tsx.`] : []),
    ...(rel !== "src/components/knowledge/note-html.ts" && /^\s*(export )?(const|function) (esc|toHtml)\b/.test(l)
      ? [`${rel}:${i + 1}: a second HTML escaper or markdown renderer. Import esc/toHtml from src/components/knowledge/note-html.ts instead (the first copy in Note.tsx did not escape quotes).`] : []),
  ]));
  assert.deepEqual(bad, []);
});
