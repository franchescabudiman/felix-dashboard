import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { clearCache } from "../src/cloud/github.ts";
import { handleApi } from "../src/cloud/worker.ts";
import { isLoopNotePath, laToday, pruneSaved, setReview, type LoopNote } from "../src/server/loop-notes.ts";
import { reviewNote } from "../src/server/loops.ts";
// @ts-expect-error plain JS test stub
import { startFakeCloud } from "./fixtures/fake-cloud.mjs";

// "Mark reviewed" on the Businesses tab: the allowlist, the one-line change, and both write paths (Mac files, GitHub commit).
const SITE = "https://felix-agent.pages.dev";
const NOTE_PATH = "swify/memory/loops/marketing/2026-11-30-seo-audit.md";
const NOTE = "---\ntype: project\n---\n# SEO audit — café\nTechnical audit.\n- Where: `swify/outputs/seo/audit.md`\n- QA: PASS (2026-11-30)\n- review: pending\n- Part of: [[marketing-loop]]\n";
const HUB_PATH = "swify/memory/projects/marketing-loop.md";
const HUB = "# Marketing loop\n- review: pending\n";
const OTHER = "swify/memory/accounts.md";
const SECRET = "SECRET-DO-NOT-TOUCH\n- review: pending\n";
const today = laToday();

let root = "";
let fake: any;
const put = (dir: string, p: string, s: string) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), s); };
const files = (dir: string) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.relative(dir, path.join(e.parentPath, e.name)), fs.readFileSync(path.join(e.parentPath, e.name), "utf8")]));
function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "felix-review-"));
  put(dir, NOTE_PATH, NOTE);
  put(dir, HUB_PATH, HUB);
  put(dir, OTHER, SECRET);
  put(dir, "memory/people/me.md", SECRET);
  put(dir, "swify/.secrets/x.md", SECRET);
  return dir;
}
const status = async (p: Promise<unknown>) => p.then(() => 0, (e) => (e as { status: number }).status);

before(async () => {
  root = scratch();
  fake = await startFakeCloud({ root });
});
after(() => fake.close());

test("allowlist: loop note files only; hubs, other notes, traversal and odd names are refused", () => {
  assert.ok(isLoopNotePath(NOTE_PATH));
  assert.ok(isLoopNotePath("swify/memory/loops/legal/2026-12-01-terms.md"));
  assert.ok(isLoopNotePath("swify/memory/loops/finance/2026-12-02-books.md"));
  for (const bad of [
    HUB_PATH, "swify/memory/projects/finance-loop.md", "swify/memory/loops/finance/sub/x.md", "swify/memory/loops/finance/x.txt", OTHER, "memory/people/me.md", "swify/.secrets/x.md", "swify/memory/loops/marketing", "swify/memory/loops/marketing/",
    "swify/memory/loops/marketing/../projects/legal-loop.md", "swify/memory/loops/marketing/..", "swify/memory/loops/marketing/sub/x.md",
    "swify/memory/loops/other/2026-01-01-x.md", "swify/memory/loops/marketing/.hidden.md", "swify/memory/loops/marketing/x.txt",
    "swify/memory/loops/marketing/x.md\0.txt", "/swify/memory/loops/marketing/x.md", "swify\\memory\\loops\\marketing\\x.md", "swify/memory/loops/marketing\\x.md",
    "./swify/memory/loops/marketing/x.md", "swify/memory/loops/marketing/%2e%2e/x.md", "", null, undefined, 5, { a: 1 },
  ]) assert.ok(!isLoopNotePath(bad), String(bad));
});

test("setReview: changes exactly one line, round trip restores the file", () => {
  const out = setReview(NOTE, "reviewed", "2026-12-02");
  const a = NOTE.split("\n"), b = out.split("\n");
  assert.equal(a.length, b.length);
  assert.deepEqual(a.flatMap((l, i) => (l === b[i] ? [] : [[l, b[i]]])), [["- review: pending", "- review: reviewed (2026-12-02)"]]);
  assert.equal(setReview(out, "pending"), NOTE);
  // CRLF files keep their line endings.
  assert.equal(setReview("# T\r\n- review: pending\r\nx\r\n", "reviewed", "2026-12-02"), "# T\r\n- review: reviewed (2026-12-02)\r\nx\r\n");
  assert.equal(setReview("- review: reviewed\n", "pending"), "- review: pending\n"); // undo also takes a bare "reviewed"
});

test("setReview: refuses unless the line is there exactly once, in exactly that form", () => {
  for (const [text, action] of [
    ["# T\nno review line\n", "reviewed"], ["# T\n- review: pending\n- review: pending\n", "reviewed"], ["# T\n- review: reviewed (2026-12-01)\n", "reviewed"],
    ["# T\n* review: pending\n", "reviewed"], ["# T\n- Review: pending\n", "reviewed"], ["# T\n- review: pending later\n", "reviewed"],
    ["# T\n- review: pending \n", "reviewed"], ["# T\n  - review: pending\n", "reviewed"], ["# T\n- review: pending\n", "pending"],
    ["# T\n- review: Reviewed 2026-12-01\n", "pending"], ["# T\n- review: reviewed (2026-12-01)\n- review: reviewed\n", "pending"],
  ] as const) assert.throws(() => setReview(text, action), (e: any) => e.status === 409 && /nothing was changed/.test(e.message), text);
});

test("pruneSaved: a stale feed settles (same object, so the page's effect stops); fresh, changed or gone notes are dropped", () => {
  const note = (path: string, review: LoopNote["review"]): LoopNote => ({ path, review, date: "", title: "", loop: "Marketing", what: "", qa: "", where: "" });
  const A = "swify/memory/loops/marketing/a.md", B = "swify/memory/loops/marketing/b.md";
  const at = Date.now();
  const saved = { [A]: { to: "reviewed", was: "pending", at }, [B]: { to: "pending", was: "reviewed", at } } as const;
  const stale = [note(A, "pending"), note(B, "reviewed")];
  // The effect calls setSaved(s => pruneSaved(s, notes)) after every change; React stops only when it gets the same object back.
  let s: Record<string, any> = saved;
  for (let i = 0; i < 5; i++) s = pruneSaved(s, stale);
  assert.equal(s, saved);
  const empty = {};
  assert.equal(pruneSaved(empty, stale), empty);
  assert.deepEqual(pruneSaved(saved, [note(A, "reviewed"), note(B, "reviewed")]), { [B]: saved[B] }); // A caught up
  assert.deepEqual(pruneSaved(saved, [note(A, ""), note(B, "reviewed")]), { [B]: saved[B] }); // A changed another way
  assert.deepEqual(pruneSaved(saved, [note(B, "reviewed")]), { [B]: saved[B] }); // A left the newest 40
  // Felix flips A back to pending after the feed showed it reviewed: the entry is already gone, the feed wins.
  const after1 = pruneSaved(saved, [note(A, "reviewed"), note(B, "pending")]);
  assert.deepEqual(after1, {});
  assert.equal(pruneSaved(after1, [note(A, "pending")]), after1);
  // Felix flips A back before the feed ever showed it reviewed: the saved state gives way once the cache has surely expired.
  assert.equal(pruneSaved(saved, stale, at + 119_000), saved);
  assert.deepEqual(pruneSaved(saved, stale, at + 120_000), {});
});

test("laToday: Los Angeles date, not UTC", () => {
  assert.equal(laToday(new Date("2026-12-03T07:59:00Z")), "2026-12-02");
  assert.equal(laToday(new Date("2026-12-03T08:00:00Z")), "2026-12-03");
  assert.equal(laToday(new Date("2026-07-01T06:59:00Z")), "2026-06-30"); // summer time (UTC-7)
});

test("Mac mode: pending -> reviewed -> pending, one line, nothing else touched", async () => {
  const dir = scratch();
  process.env.FELIX_DIR = dir;
  const before = files(dir);
  assert.deepEqual(await reviewNote(NOTE_PATH, "reviewed"), { ok: true, review: "reviewed" });
  const mid = files(dir);
  assert.equal(mid[NOTE_PATH], NOTE.replace("- review: pending", `- review: reviewed (${today})`));
  assert.deepEqual({ ...mid, [NOTE_PATH]: "" }, { ...before, [NOTE_PATH]: "" });
  assert.equal(await status(reviewNote(NOTE_PATH, "reviewed")), 409); // already reviewed: refused, not rewritten
  await reviewNote(NOTE_PATH, "pending");
  assert.deepEqual(files(dir), before);
  assert.deepEqual(fs.readdirSync(path.dirname(path.join(dir, NOTE_PATH))), ["2026-11-30-seo-audit.md"]); // no temp file left
});

test("Mac mode: hubs, other files, traversal, bad action and a missing note are refused; nothing changes", async () => {
  const dir = scratch();
  process.env.FELIX_DIR = dir;
  const before = files(dir);
  for (const p of [HUB_PATH, OTHER, "memory/people/me.md", "swify/.secrets/x.md", "swify/memory/loops/marketing/../projects/marketing-loop.md", "../x.md"]) {
    assert.equal(await status(reviewNote(p, "reviewed")), 400, p);
  }
  assert.equal(await status(reviewNote(NOTE_PATH, "approved")), 400);
  assert.equal(await status(reviewNote(NOTE_PATH, undefined)), 400);
  assert.equal(await status(reviewNote("swify/memory/loops/marketing/2026-01-01-gone.md", "reviewed")), 404);
  assert.deepEqual(files(dir), before);
});

test("Mac mode: a symlinked note or folder is never followed or rewritten", async () => {
  const dir = scratch();
  process.env.FELIX_DIR = dir;
  fs.symlinkSync("../../../.secrets/x.md", path.join(dir, "swify/memory/loops/marketing/2026-12-04-link.md"));
  fs.symlinkSync("marketing", path.join(dir, "swify/memory/loops/legal")); // the whole folder is a link to another one
  const before = files(dir);
  assert.equal(await status(reviewNote("swify/memory/loops/marketing/2026-12-04-link.md", "reviewed")), 404);
  assert.equal(await status(reviewNote("swify/memory/loops/legal/2026-11-30-seo-audit.md", "reviewed")), 404);
  assert.deepEqual(files(dir), before);
  assert.equal(fs.readFileSync(path.join(dir, "swify/.secrets/x.md"), "utf8"), SECRET);
  assert.ok(fs.lstatSync(path.join(dir, "swify/memory/loops/marketing/2026-12-04-link.md")).isSymbolicLink());
});

test("Mac mode: a note with no review line is refused and left alone; two quick clicks never both write", async () => {
  const dir = scratch();
  process.env.FELIX_DIR = dir;
  put(dir, "swify/memory/loops/legal/2026-12-01-bare.md", "# Bare\nno review line\n");
  assert.equal(await status(reviewNote("swify/memory/loops/legal/2026-12-01-bare.md", "reviewed")), 409);
  assert.equal(fs.readFileSync(path.join(dir, "swify/memory/loops/legal/2026-12-01-bare.md"), "utf8"), "# Bare\nno review line\n");
  const both = await Promise.allSettled([reviewNote(NOTE_PATH, "reviewed"), reviewNote(NOTE_PATH, "reviewed")]);
  assert.deepEqual(both.map((r) => r.status), ["fulfilled", "rejected"]);
  assert.equal(fs.readFileSync(path.join(dir, NOTE_PATH), "utf8"), NOTE.replace("- review: pending", `- review: reviewed (${today})`));
});

// ---------- Cloud: a sha-checked GitHub commit ----------

async function post(route: string, body: unknown, o: { headers?: Record<string, string>; method?: string } = {}) {
  clearCache();
  const res = await handleApi(new Request(`${SITE}/api/cloud${route}`, {
    method: o.method ?? "POST", headers: { origin: SITE, "content-type": "application/json", "sec-fetch-site": "same-origin", ...o.headers }, body: o.method === "GET" ? undefined : JSON.stringify(body),
  }), fake.env());
  return { status: res.status, json: await res.json() };
}
const asked = () => fake.requests.filter((r: string) => r.includes("/contents/"));

test("cloud: one commit on main, message names the path, only that line changes, round trip", async () => {
  fake.reset();
  const before = fake.file(NOTE_PATH);
  const r = await post("/businesses/review", { path: NOTE_PATH, action: "reviewed" });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(fake.file(NOTE_PATH), before.replace("- review: pending", `- review: reviewed (${today})`));
  assert.equal(fake.commits().length, 2);
  assert.equal(fake.commits().at(-1).message, `dashboard: Reviewed ${NOTE_PATH}`);
  assert.equal(fake.file(HUB_PATH), HUB);
  assert.equal((await post("/businesses/review", { path: NOTE_PATH, action: "reviewed" })).status, 409); // already reviewed
  assert.equal(fake.commits().length, 2);
  assert.equal((await post("/businesses/review", { path: NOTE_PATH, action: "pending" })).status, 200);
  assert.equal(fake.file(NOTE_PATH), before);
  assert.equal(fake.commits().at(-1).message, `dashboard: Review pending ${NOTE_PATH}`);
});

test("cloud: a write conflict is re-read and retried once; a second conflict fails visibly with nothing saved", async () => {
  fake.reset();
  fake.requests.length = 0;
  fake.conflictNext(1);
  const r = await post("/businesses/review", { path: NOTE_PATH, action: "reviewed" });
  assert.equal(r.status, 200);
  assert.equal(fake.requests.filter((x: string) => x.startsWith("PUT")).length, 2);
  assert.equal(fake.requests.filter((x: string) => x.startsWith("GET") && x.includes(NOTE_PATH)).length, 2); // read again before the retry
  fake.reset();
  fake.requests.length = 0;
  fake.conflictNext(2);
  const bad = await post("/businesses/review", { path: NOTE_PATH, action: "reviewed" });
  assert.equal(bad.status, 409);
  assert.match(bad.json.error, /nothing was saved/);
  assert.equal(fake.requests.filter((x: string) => x.startsWith("PUT")).length, 2); // retried once, no more
  assert.equal(fake.file(NOTE_PATH), NOTE);
  assert.equal(fake.commits().length, 1);
});

test("cloud: Felix commits a change in between, so the retry sees the newer text", async () => {
  fake.reset();
  fake.conflictNext(1);
  fake.felixCommit(NOTE_PATH, NOTE.replace("Technical audit.", "Technical audit, edited."));
  const r = await post("/businesses/review", { path: NOTE_PATH, action: "reviewed" });
  assert.equal(r.status, 200);
  assert.equal(fake.file(NOTE_PATH), NOTE.replace("Technical audit.", "Technical audit, edited.").replace("- review: pending", `- review: reviewed (${today})`));
});

test("cloud: hubs, other files, traversal, a missing note and a missing review line are refused with nothing written", async () => {
  fake.reset();
  fake.requests.length = 0;
  for (const p of [HUB_PATH, OTHER, "memory/people/me.md", "swify/memory/loops/marketing/../projects/marketing-loop.md", "swify/memory/loops/marketing/sub/x.md"]) {
    const r = await post("/businesses/review", { path: p, action: "reviewed" });
    assert.equal(r.status, 400, p);
  }
  assert.equal((await post("/businesses/review", { path: NOTE_PATH, action: "done" })).status, 400);
  assert.equal((await post("/businesses/review", { path: 7, action: "reviewed" })).status, 400);
  assert.deepEqual(asked(), []); // refused before GitHub was asked anything
  assert.equal((await post("/businesses/review", { path: "swify/memory/loops/legal/2026-01-01-gone.md", action: "reviewed" })).status, 404);
  fake.felixCommit("swify/memory/loops/legal/2026-12-01-bare.md", "# Bare\nno review line\n");
  const bare = await post("/businesses/review", { path: "swify/memory/loops/legal/2026-12-01-bare.md", action: "reviewed" });
  assert.equal(bare.status, 409);
  assert.match(bare.json.error, /nothing was changed/);
  assert.ok(!fake.requests.some((x: string) => x.startsWith("PUT")));
  assert.equal(fake.commits().length, 2); // initial + the bare note I added; the dashboard wrote none
});

test("cloud: a loop note that is a symlink on GitHub is refused; the target is never written", async () => {
  fake.reset();
  fake.requests.length = 0;
  const link = "swify/memory/loops/marketing/2026-12-04-link.md";
  fake.symlink(link, OTHER); // GitHub answers with the target's bytes and path
  const r = await post("/businesses/review", { path: link, action: "reviewed" });
  assert.equal(r.status, 404);
  assert.match(r.json.error, /is a link to another file/);
  assert.ok(!fake.requests.some((x: string) => x.startsWith("PUT")));
  assert.equal(fake.file(OTHER), SECRET);
  assert.equal(fake.commits().length, 1);
});

test("cloud: same checks as approvals: POST only, same-origin, JSON, no token in the answer", async () => {
  fake.reset();
  fake.requests.length = 0;
  const body = { path: NOTE_PATH, action: "reviewed" };
  assert.equal((await post("/businesses/review", body, { method: "GET" })).status, 404); // no such GET route
  assert.equal((await post("/businesses/review", body, { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await post("/businesses/review", body, { headers: { origin: "" } })).status, 403);
  assert.equal((await post("/businesses/review", body, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await post("/businesses/review", body, { headers: { "content-type": "text/plain" } })).status, 403);
  assert.ok(!fake.requests.some((x: string) => x.startsWith("PUT")));
  assert.equal(fake.file(NOTE_PATH), NOTE);
  const ok = await post("/businesses/review", body);
  assert.ok(!JSON.stringify(ok.json).includes("gh-fake-token"));
});

test("Mac mode: a Finance note can be marked reviewed; the Finance hub is refused and left alone", async () => {
  const dir = scratch();
  process.env.FELIX_DIR = dir;
  const n = "swify/memory/loops/finance/2026-12-02-books.md", h = "swify/memory/projects/finance-loop.md";
  put(dir, n, "# Books\n- review: pending\n");
  put(dir, h, "# Finance loop\n- review: pending\n");
  assert.equal(await status(reviewNote(h, "reviewed")), 400);
  assert.equal(fs.readFileSync(path.join(dir, h), "utf8"), "# Finance loop\n- review: pending\n");
  await reviewNote(n, "reviewed");
  assert.equal(fs.readFileSync(path.join(dir, n), "utf8"), `# Books\n- review: reviewed (${today})\n`);
});
