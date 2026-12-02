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
