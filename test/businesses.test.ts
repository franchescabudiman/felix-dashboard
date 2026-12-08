import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { after, before, test } from "node:test";
import { cached, clearCache } from "../src/cloud/github.ts";
import { handleApi } from "../src/cloud/worker.ts";
import { darkHtml, financeRuns, legalRuns, nextRun, parseLoopNote, pickNewest, shippedIds, sortFeed } from "../src/server/loop-notes.ts";
import { loopFeed, flowchart } from "../src/server/loops.ts";
import { getJson } from "../src/data/get-json.ts";
// @ts-expect-error plain JS test stub
import { startFakeCloud } from "./fixtures/fake-cloud.mjs";

const NOTE = `---
type: project
---
# SEO audit
Technical audit, ranked by impact.
- Where: \`swify/outputs/seo/audit.md\`
- QA: PASS (2026-11-30)
- review: pending
- Part of: [[marketing-loop]]
`;
const HTML = `<!doctype html>\n<html lang="en"><head><script>x()</script></head><body>chart</body></html>`;
const SECRET = "SECRET-DO-NOT-READ";
// Shipped lists newest first: a-later shipped after seo-audit on the same day (reverse file-name order would flip them).
const HUB = "# Marketing loop\n\n## Shipped\nNewest first.\n- 2026-11-30 · [[2026-11-30-a-later]] · Later\n- 2026-11-30 · [[2026-11-30-seo-audit]] · SEO audit\n\n## Other\n- [[2026-11-29-bare]]\n";
const LEGAL_HUB = "# Legal loop\n\n## Shipped\n- 2026-12-01 · [[2026-12-01-terms]] · Terms\n- 2026-11-30 · [[2026-11-30-zzz-first]] · First\n- 2026-11-30 · [[2026-11-30-aaa-second]] · Second\n";

let root = "";
let fake: any;
before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "felix-biz-"));
  const put = (p: string, s: string) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), s); };
  put("swify/memory/loops/marketing/2026-11-30-seo-audit.md", NOTE);
  put("swify/memory/loops/marketing/2026-11-29-bare.md", "no heading, no fields\n");
  put("swify/memory/loops/operations/2026-12-01-ops.md", "# Ops note\nDid a thing.\n- QA: FAIL\n- review: reviewed\n");
  put("swify/memory/loops/operations/notes.txt", SECRET);
  put("swify/memory/loops/marketing/.hidden.md", SECRET);
  put("swify/memory/loops/marketing/2026-11-30-a-later.md", "# Later the same day\n");
  put("swify/memory/loops/legal/2026-12-01-terms.md", "# Terms draft\nDrafted terms.\n- QA: PASS\n- review: pending\n- Where: `swify/outputs/legal/terms.md`\n");
  put("swify/memory/loops/legal/2026-11-30-zzz-first.md", "# Legal first\n");
  put("swify/memory/loops/legal/2026-11-30-aaa-second.md", "# Legal second\n");
  put("swify/memory/loops/legal/draft.txt", SECRET);
  put("swify/memory/projects/legal-loop.md", LEGAL_HUB);
  put("swify/memory/projects/legal.md", SECRET);
  put("swify/memory/projects/marketing-loop.md", HUB);
  put("swify/memory/projects/booking-system.md", SECRET);
  put("memory/people/me.md", SECRET);
  put("outputs/felix/swify-workflows-flowchart.html", HTML);
  put("outputs/felix/other.html", SECRET);
  put("swify/.secrets/x.md", `# ${SECRET}\n`);
  fake = await startFakeCloud({ root });
});
after(() => fake.close());

test("parser: fields, date from the file name, missing fields are empty", () => {
  const n = parseLoopNote("Marketing", "swify/memory/loops/marketing/2026-11-30-seo-audit.md", NOTE);
  assert.deepEqual(n, { path: "swify/memory/loops/marketing/2026-11-30-seo-audit.md", date: "2026-11-30", title: "SEO audit", loop: "Marketing", what: "Technical audit, ranked by impact.", qa: "PASS (2026-11-30)", review: "pending", where: "swify/outputs/seo/audit.md" });
  const bare = parseLoopNote("Operations", "swify/memory/loops/operations/odd.md", "no heading\n");
  assert.deepEqual([bare.date, bare.title, bare.qa, bare.review, bare.where], ["", "odd", "", "", ""]);
  assert.equal(parseLoopNote("Marketing", "x/2026-01-01-a.md", "# A\n- review: Reviewed 2026-12-01\n").review, "reviewed");
});

test("note text stays text: the parser keeps raw characters (the page renders them as text nodes)", () => {
  const n = parseLoopNote("Marketing", "a.md", `# <img src=x onerror="alert(1)">\n"quoted" <b>what</b>\n- Where: \`a"b'c\`\n`);
  assert.equal(n.title, `<img src=x onerror="alert(1)">`);
  assert.equal(n.where, `a"b'c`);
});

test("newest first, capped, odd file names dropped", () => {
  const files = ["2026-11-01-a.md", "2026-12-01-b.md", ".x.md", "a.txt", "../evil.md", "2026-11-15-c.md"].map((name) => ({ loop: "Marketing" as const, name }));
  assert.deepEqual(pickNewest(files, 2).map((f) => f.name), ["2026-12-01-b.md", "2026-11-15-c.md"]);
});

test("same-day notes follow the hub's Shipped order, then the file name", () => {
  assert.deepEqual(shippedIds(HUB), ["2026-11-30-a-later", "2026-11-30-seo-audit"]);
  const n = (name: string) => parseLoopNote("Marketing", `swify/memory/loops/marketing/${name}.md`, "# x\n");
  const sorted = sortFeed([n("2026-11-30-b"), n("2026-11-30-seo-audit"), n("2026-12-01-z"), n("2026-11-30-a-later"), n("2026-11-30-c"), n("undated")], shippedIds(HUB));
  assert.deepEqual(sorted.map((x) => x.path.split("/").pop()), ["2026-12-01-z.md", "2026-11-30-a-later.md", "2026-11-30-seo-audit.md", "2026-11-30-c.md", "2026-11-30-b.md", "undated.md"]);
});

test("flowchart: dark class added to <html> only", () => {
  assert.match(darkHtml(HTML), /<html class="dark" lang="en">/);
  assert.equal(darkHtml('<html class="x">'), '<html class="x">');
});

test("Mac mode reads the loop notes, hubs and flowchart only", async () => {
  process.env.FELIX_DIR = root;
  const f = await loopFeed();
  assert.deepEqual(f.notes.map((n) => n.path.split("/").pop()), ["2026-12-01-terms.md", "2026-12-01-ops.md", "2026-11-30-a-later.md", "2026-11-30-seo-audit.md", "2026-11-30-zzz-first.md", "2026-11-30-aaa-second.md", "2026-11-29-bare.md"]);
  // Same day: notes listed in a hub come first (in that hub's Shipped order), then unlisted ones; Legal's zzz/aaa order is the hub's, not the file name's.
  assert.equal(f.notes[1].loop, "Operations");
  assert.deepEqual(f.notes[0], { path: "swify/memory/loops/legal/2026-12-01-terms.md", date: "2026-12-01", title: "Terms draft", loop: "Legal", what: "Drafted terms.", qa: "PASS", review: "pending", where: "swify/outputs/legal/terms.md" });
  assert.equal(f.total, 7);
  assert.deepEqual(f.hubs.map((h) => h.loop), ["Marketing", "Legal"]);
  assert.ok(!JSON.stringify(f).includes(SECRET));
  assert.match((await flowchart())!, /<html class="dark"/);
});

test("Mac mode never follows a symlink, even one inside Felix's folder", async () => {
  process.env.FELIX_DIR = root;
  const link = path.join(root, "swify/memory/loops/operations/2026-12-04-link.md");
  fs.symlinkSync("../../../.secrets/x.md", link);
  try {
    const f = await loopFeed();
    assert.ok(!JSON.stringify(f).includes(SECRET));
    assert.equal(f.notes.length, 7);
  } finally {
    fs.unlinkSync(link);
  }
  // The flowchart path too: a link to .env reads as "not published".
  const r2 = fs.mkdtempSync(path.join(os.tmpdir(), "felix-biz-link-"));
  fs.writeFileSync(path.join(r2, ".env"), SECRET);
  fs.mkdirSync(path.join(r2, "outputs/felix"), { recursive: true });
  fs.symlinkSync("../../.env", path.join(r2, "outputs/felix/swify-workflows-flowchart.html"));
  process.env.FELIX_DIR = r2;
  assert.equal(await flowchart(), null);
  process.env.FELIX_DIR = root;
});

test("cloud mode: same feed, and GitHub is asked only for allowlisted paths", async () => {
  fake.reset();
  clearCache();
  const SITE = "https://felix-agent.pages.dev";
  const get = async (route: string) => {
    const res = await handleApi(new Request(`${SITE}/api/cloud${route}`), fake.env());
    return { status: res.status, json: await res.json() };
  };
  fake.requests.length = 0;
  const feed = (await get("/businesses/loops")).json;
  assert.deepEqual(feed.notes.map((n: any) => n.path), [
    "swify/memory/loops/legal/2026-12-01-terms.md", "swify/memory/loops/operations/2026-12-01-ops.md",
    "swify/memory/loops/marketing/2026-11-30-a-later.md", "swify/memory/loops/marketing/2026-11-30-seo-audit.md", "swify/memory/loops/legal/2026-11-30-zzz-first.md", "swify/memory/loops/legal/2026-11-30-aaa-second.md",
    "swify/memory/loops/marketing/2026-11-29-bare.md",
  ]);
  assert.equal(feed.total, 7);
  assert.equal(feed.hubs.length, 2);
  assert.ok(!JSON.stringify(feed).includes(SECRET));
  const html = (await get("/businesses/flowchart")).json.html;
  assert.match(html, /<html class="dark"/);
  const asked: string[] = fake.requests.filter((r: string) => r.includes("/contents/"));
  assert.ok(asked.length >= 5);
  for (const p of asked) assert.match(p, /\/contents\/(swify\/memory\/loops\/(marketing|operations|legal|finance)(\/[\w.-]+\.md)?|swify\/memory\/projects\/(marketing|operations|legal|finance)-loop\.md|outputs\/felix\/swify-workflows-flowchart\.html)$/, p);
});

test("cloud mode: flowchart not published yet gives html null", async () => {
  fs.rmSync(path.join(root, "outputs/felix/swify-workflows-flowchart.html"));
  const f2 = await startFakeCloud({ root });
  clearCache();
  const res = await handleApi(new Request("https://felix-agent.pages.dev/api/cloud/businesses/flowchart"), f2.env());
  assert.deepEqual(await res.json(), { html: null });
  f2.close();
});

test("Legal folder and hub missing or empty: empty feed, no errors (Mac and cloud)", async () => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), "felix-biz-empty-"));
  fs.mkdirSync(path.join(r, "swify/memory/loops/legal"), { recursive: true });
  process.env.FELIX_DIR = r;
  assert.deepEqual(await loopFeed(), { notes: [], hubs: [], total: 0 });
  fs.rmSync(path.join(r, "swify/memory/loops/legal"), { recursive: true });
  assert.deepEqual(await loopFeed(), { notes: [], hubs: [], total: 0 });
  const f = await startFakeCloud({ root: r });
  clearCache();
  const res = await handleApi(new Request("https://felix-agent.pages.dev/api/cloud/businesses/loops"), f.env());
  assert.deepEqual(await res.json(), { notes: [], hubs: [], total: 0 });
  f.close();
  process.env.FELIX_DIR = root;
});

test("Legal schedule: every 3 h from 7:41 to 22:41 LA through 17 Dec, then Mondays 8:41", () => {
  const at = (iso: string) => legalRuns(new Date(iso));
  const daily = "every 3 h, 7:41 AM to 10:41 PM, through 17 Dec";
  assert.deepEqual(at("2026-12-02T13:00:00Z"), { when: daily, next: "7:41 AM" }); // 5:00 AM LA
  assert.deepEqual(at("2026-12-02T16:00:00Z"), { when: daily, next: "10:41 AM" }); // 8:00 AM LA
  assert.deepEqual(at("2026-12-02T20:00:00Z"), { when: daily, next: "1:41 PM" }); // noon LA
  assert.deepEqual(at("2026-12-02T21:41:00Z"), { when: daily, next: "4:41 PM" }); // exactly 1:41 PM LA: that run has started
  assert.deepEqual(at("2026-12-03T05:00:00Z"), { when: daily, next: "10:41 PM" }); // 9:00 PM LA
  assert.deepEqual(at("2026-12-03T07:00:00Z"), { when: daily, next: "7:41 AM tomorrow" }); // 11:00 PM LA, last run done
  assert.deepEqual(at("2026-12-17T14:00:00Z"), { when: daily, next: "7:41 AM" }); // 17 Dec 6:00 AM LA: launch day still runs
  assert.deepEqual(at("2026-12-17T20:00:00Z"), { when: daily, next: "1:41 PM" });
  assert.deepEqual(at("2026-12-18T07:00:00Z"), { when: "Mondays 8:41 AM", next: "8:41 AM Mon 21 Dec" }); // 11:00 PM LA on 17 Dec: last daily run done
  assert.deepEqual(at("2026-12-17T07:30:00Z"), { when: daily, next: "7:41 AM tomorrow" }); // 11:30 PM LA on 16 Dec: 17 Dec is still daily
  assert.deepEqual(at("2026-12-19T20:00:00Z"), { when: "Mondays 8:41 AM", next: "8:41 AM Mon 21 Dec" }); // Saturday
  assert.deepEqual(at("2026-12-20T20:00:00Z"), { when: "Mondays 8:41 AM", next: "8:41 AM tomorrow" }); // Sunday
  assert.deepEqual(at("2026-12-21T14:00:00Z"), { when: "Mondays 8:41 AM", next: "8:41 AM" }); // Monday 6:00 AM LA
  assert.deepEqual(at("2026-12-21T18:00:00Z"), { when: "Mondays 8:41 AM", next: "8:41 AM Mon 28 Dec" }); // Monday 10:00 AM LA, run passed
});

test("next run of a once-a-day loop (LA time)", () => {
  assert.equal(nextRun(11 * 60 + 23, new Date("2026-12-30T00:00:00Z")), "tomorrow"); // 4:00 PM LA, run passed
  assert.equal(nextRun(11 * 60 + 23, new Date("2026-12-30T17:00:00Z")), "today"); // 9:00 AM LA
});

test("Finance: notes sort newest first with the hub's same-day order; the hub link shows; an empty folder is quiet", async () => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), "felix-biz-fin-"));
  const put = (p: string, s: string) => { fs.mkdirSync(path.dirname(path.join(r, p)), { recursive: true }); fs.writeFileSync(path.join(r, p), s); };
  process.env.FELIX_DIR = r;
  fs.mkdirSync(path.join(r, "swify/memory/loops/finance"), { recursive: true });
  assert.deepEqual(await loopFeed(), { notes: [], hubs: [], total: 0 }); // folder empty, no hub
  put("swify/memory/loops/finance/2026-12-02-zzz-first.md", "# Fin first\n- QA: PASS\n- review: pending\n");
  put("swify/memory/loops/finance/2026-12-02-aaa-second.md", "# Fin second\n");
  put("swify/memory/loops/finance/2026-12-03-newer.md", "# Fin newer\n");
  put("swify/memory/loops/finance/notes.txt", SECRET);
  put("swify/memory/projects/finance-loop.md", "# Finance loop\n\n## Shipped\n- 2026-12-03 · [[2026-12-03-newer]] · N\n- 2026-12-02 · [[2026-12-02-zzz-first]] · F\n- 2026-12-02 · [[2026-12-02-aaa-second]] · S\n");
  const f = await loopFeed();
  assert.deepEqual(f.notes.map((n) => n.path.split("/").pop()), ["2026-12-03-newer.md", "2026-12-02-zzz-first.md", "2026-12-02-aaa-second.md"]);
  assert.equal(f.notes[1].loop, "Finance");
  assert.deepEqual(f.hubs, [{ loop: "Finance", path: "swify/memory/projects/finance-loop.md", title: "Finance loop" }]);
  assert.ok(!JSON.stringify(f).includes(SECRET));
  process.env.FELIX_DIR = root;
});

test("Finance schedule: daily 6:07 AM through 17 Dec, then Mondays and the 1st", () => {
  const at = (iso: string) => financeRuns(new Date(iso));
  const daily = "daily 6:07 AM through 17 Dec";
  const rare = "Mondays and the 1st of each month, 6:07 AM";
  assert.deepEqual(at("2026-12-02T13:00:00Z"), { when: daily, next: "6:07 AM" }); // 5:00 AM LA
  assert.deepEqual(at("2026-12-02T14:07:00Z"), { when: daily, next: "6:07 AM tomorrow" }); // exactly 6:07 AM LA: started
  assert.deepEqual(at("2026-12-02T20:00:00Z"), { when: daily, next: "6:07 AM tomorrow" });
  assert.deepEqual(at("2026-12-17T07:30:00Z"), { when: daily, next: "6:07 AM tomorrow" }); // 11:30 PM LA on 16 Dec: 17 Dec still daily
  assert.deepEqual(at("2026-12-17T14:00:00Z"), { when: daily, next: "6:07 AM" }); // 17 Dec 6:00 AM LA
  assert.deepEqual(at("2026-12-17T20:00:00Z"), { when: daily, next: "6:07 AM Mon 21 Dec" }); // 17 Dec noon: last daily run done
  assert.deepEqual(at("2026-12-18T20:00:00Z"), { when: rare, next: "6:07 AM Mon 21 Dec" }); // Friday
  assert.deepEqual(at("2026-12-21T13:00:00Z"), { when: rare, next: "6:07 AM" }); // Monday 5:00 AM LA
  assert.deepEqual(at("2026-12-21T20:00:00Z"), { when: rare, next: "6:07 AM Mon 28 Dec" }); // Monday noon, run passed
  assert.deepEqual(at("2026-12-28T20:00:00Z"), { when: rare, next: "6:07 AM Fri 1 Jan" }); // the 1st comes before the next Monday
  assert.deepEqual(at("2027-01-01T20:00:00Z"), { when: rare, next: "6:07 AM Mon 4 Jan" }); // the 1st itself, run passed
  assert.deepEqual(at("2027-01-01T13:00:00Z"), { when: rare, next: "6:07 AM" }); // the 1st, 5:00 AM LA
  assert.deepEqual(at("2027-01-31T20:00:00Z"), { when: rare, next: "6:07 AM tomorrow" }); // 31 Jan noon LA: 1 Feb is a Monday and the 1st
});

test("loop feed fetch: a server that hangs (before or during the answer) becomes an error; normal answers and errors pass through", async () => {
  // /silent never answers; /stall sends the headers and half the body, then stops; /ok and /bad answer at once.
  const server = http.createServer((req, res) => {
    if (req.url === "/stall") { res.writeHead(200, { "content-type": "application/json" }); res.write('{"notes":'); return; }
    if (req.url === "/ok") return res.end(JSON.stringify({ notes: [], hubs: [], total: 0 }));
    if (req.url === "/bad") { res.writeHead(502, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: "GitHub answered 500." })); }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    await assert.rejects(getJson(`${base}/silent`, 300), /took too long/);
    await assert.rejects(getJson(`${base}/stall`, 300), /took too long/);
    assert.deepEqual(await getJson(`${base}/ok`, 300), { notes: [], hubs: [], total: 0 });
    await assert.rejects(getJson(`${base}/bad`, 300), /GitHub answered 500\./);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("cloud read cache: never hands a read still in flight to another caller; keeps finished answers; a write drops reads that started before it", async () => {
  // On Cloudflare a request cannot wait on another request's fetch: if the first request ends early (one failed read),
  // the shared read never settles and the next Loop results request hangs. So only finished answers are shared.
  clearCache();
  let calls = 0;
  const slow = () => new Promise<string>((r) => setTimeout(() => r(`v${++calls}`), 20));
  const [a, b] = await Promise.all([cached("k", slow), cached("k", slow)]);
  assert.equal(calls, 2, "a second caller must not get the first caller's read while it is in flight");
  assert.deepEqual([a, b], ["v1", "v2"]);
  assert.equal(await cached("k", slow), "v2", "a finished answer is reused within 30 s");
  assert.equal(calls, 2);
  await assert.rejects(cached("bad", () => Promise.reject(new Error("GitHub answered 500."))), /500/);
  assert.equal(await cached("bad", async () => "ok"), "ok", "a failed read is not cached");
  assert.equal(await cached("gone", async () => null), null);
  assert.equal(await cached("gone", async () => "now here"), "now here", "a missing file (null) is not cached");
  const before = cached("w", slow);
  clearCache(); // a write lands while that read is still running
  await before;
  assert.equal(await cached("w", async () => "fresh"), "fresh", "a read that started before a write is not stored");
  clearCache();
});
