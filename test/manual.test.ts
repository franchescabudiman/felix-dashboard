import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { manualMessage, runManual, visibleManual } from "../src/server/manual.ts";
import { toManual } from "../src/server/parse.ts";
import { FIXTURES, tempFelix } from "./helpers.ts";

const M = "M-20261126-rhino-export";
/** A runner stand-in: records each message; the run ends when `end` resolves. */
const fakeClaim = (sent: string[], end: Promise<string | undefined> = Promise.resolve(undefined)) => async () => ({
  send: async (m: string) => (sent.push(m), { ended: end }),
  release: () => sent.push("released"),
});

test("toManual: valid blocks only; handoff must be a file under outputs/handoffs/", () => {
  const block = (id: string, handoff: string, status = "waiting") => `\`\`\`manual\nid: ${id}\nhandoff: ${handoff}\nstatus: ${status}\n\`\`\`\n`;
  const r = toManual(block("M-1", "outputs/handoffs/a.md") + block("M-2", "../../etc/passwd") + block("M-3", "outputs/handoffs/b.md", "maybe") + block("M 4", "outputs/handoffs/c.md"));
  assert.deepEqual(r.items.map((m) => m.id), ["M-1"]);
  assert.equal(r.invalid, 3);
  // Swify's Mac sittings keep their handoffs under swify/outputs/handoffs/ (real blocks, 2026-11-30).
  const s = toManual(block("M-20261130-swify-instagram-api", "swify/outputs/handoffs/2026-11-30-swify-instagram-api-setup.md") + block("M-5", "swify/memory/handoffs/x.md"));
  assert.deepEqual([s.items.map((m) => m.id), s.invalid], [["M-20261130-swify-instagram-api"], 1]);
});

test("Mac: a Swify handoff under swify/outputs/handoffs/ is read through readFelix", async () => {
  const { readFelix } = await import("../src/server/felix-dir.ts");
  const { HANDOFF_RE } = await import("../src/server/parse.ts");
  const f = tempFelix();
  const p = "swify/outputs/handoffs/2026-11-30-swify-instagram-api-setup.md";
  fs.mkdirSync(path.dirname(path.join(f, p)), { recursive: true });
  fs.writeFileSync(path.join(f, p), "# Sitting 2\n");
  assert.equal(await readFelix(p, HANDOFF_RE), "# Sitting 2\n");
  assert.equal(await readFelix("swify/outputs/handoffs/../../.secrets/x.md", HANDOFF_RE), null);
});

test("Run on this Mac: sending, then sent; the block itself is never edited", async () => {
  const f = tempFelix();
  const blockers = fs.readFileSync(path.join(f, "memory/blockers.md"));
  const { items } = await visibleManual();
  assert.deepEqual(items.map((m) => m.id), [M, "M-20261125-chrome-login"], "done items are hidden");
  const sent: string[] = [];
  let finish!: (e?: string) => void;
  const { settled } = await runManual(M, fakeClaim(sent, new Promise((r) => (finish = r))));
  assert.deepEqual(sent, [manualMessage(items[0])]);
  assert.match(sent[0], /^Manual work M-20261126-rhino-export: follow outputs\/handoffs\/2026-11-26-rhino-export\.md\./);
  assert.equal((await visibleManual()).items[0].sending, true, "sending while Felix works");
  await assert.rejects(runManual(M, fakeClaim(sent)), (e: any) => e.status === 409, "no second send while sending");
  finish();
  assert.equal(await settled, true);
  assert.equal((await visibleManual()).items[0].sent, true);
  assert.deepEqual(fs.readFileSync(path.join(f, "memory/blockers.md")), blockers);
  await assert.rejects(runManual(M, fakeClaim(sent)), (e: any) => e.status === 409, "already sent");
});

test("a failed send is marked unsent with the reason; only 'Tell Felix again' repeats it", async () => {
  tempFelix();
  const sent: string[] = [];
  const failing = async () => ({ send: async () => { throw new Error("Claude Code was not found."); }, release: () => {} });
  await assert.rejects(runManual(M, failing), (e: any) => e.status === 502 && e.resend === true);
  const item = (await visibleManual()).items[0];
  assert.match(item.unsent!, /Felix was not told\. Claude Code was not found\./);
  await assert.rejects(runManual(M, fakeClaim(sent)), (e: any) => e.status === 409, "a plain run is refused");
  const { settled } = await runManual(M, fakeClaim(sent, Promise.resolve("Usage limit reached")), true);
  assert.equal(await settled, false, "Felix stopped later");
  assert.match((await visibleManual()).items[0].unsent!, /Felix did not finish\. Usage limit reached/);
});

test("refuses items that are not waiting, unknown or malformed ids", async () => {
  tempFelix();
  const sent: string[] = [];
  await assert.rejects(runManual("M-20261125-chrome-login", fakeClaim(sent)), (e: any) => e.status === 409);
  await assert.rejects(runManual("M-nope", fakeClaim(sent)), (e: any) => e.status === 404);
  await assert.rejects(runManual("../x", fakeClaim(sent)), (e: any) => e.status === 400);
  assert.deepEqual(sent, []);
});

test("the Mac pulls new manual work from GitHub (ff-only, at most once a minute) and says why when it cannot", async (t) => {
  const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "pipe" }).toString();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "felix-git-"));
  const origin = path.join(base, "origin.git");
  const cloud = path.join(base, "cloud");
  const mac = path.join(base, "mac");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  fs.cpSync(path.join(FIXTURES, "felix"), cloud, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", cloud]);
  git(cloud, "add", "-A");
  git(cloud, "commit", "-qm", "init");
  git(cloud, "push", "-q", origin, "main");
  execFileSync("git", ["clone", "-q", origin, mac]);
  process.env.FELIX_DIR = mac;
  const now = Date.now();
  let clock = now + 3_600_000; // well past any earlier pull in this file
  t.mock.method(Date, "now", () => clock);

  let r = await visibleManual();
  assert.equal(r.checked.error, undefined);
  assert.deepEqual(r.items.map((m) => m.id), [M, "M-20261125-chrome-login"]);

  // Cloud Felix adds an item and pushes.
  const file = path.join(cloud, "memory/blockers.md");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("## Resolved", "```manual\nid: M-20261127-new\ntitle: New\nhandoff: outputs/handoffs/new.md\ncreated: 2026-11-27\nstatus: waiting\n```\n\n## Resolved"));
  git(cloud, "commit", "-qam", "new manual item");
  git(cloud, "push", "-q", origin, "main");
  clock += 5_000;
  assert.ok(!(await visibleManual()).items.some((m) => m.id === "M-20261127-new"), "throttled: no pull within a minute");
  clock += 10_000;
  assert.ok((await visibleManual(true)).items.some((m) => m.id === "M-20261127-new"), "Check for new work pulls after 10 s");

  // GitHub unreachable: the copy on disk stays, with the reason.
  git(mac, "remote", "set-url", "origin", path.join(base, "gone.git"));
  clock += 61_000;
  r = await visibleManual();
  assert.match(r.checked.error ?? "", /\S/);
  assert.ok(r.items.some((m) => m.id === "M-20261127-new"));
});
