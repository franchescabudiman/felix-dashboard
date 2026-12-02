import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { clearCache } from "../src/cloud/github.ts";
import { handleApi } from "../src/cloud/worker.ts";
import { darkHtml, parseLoopNote, pickNewest, shippedIds, sortFeed } from "../src/server/loop-notes.ts";
import { loopFeed, flowchart } from "../src/server/loops.ts";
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
  assert.deepEqual(f.notes.map((n) => n.path.split("/").pop()), ["2026-12-01-ops.md", "2026-11-30-a-later.md", "2026-11-30-seo-audit.md", "2026-11-29-bare.md"]);
  assert.equal(f.notes[0].loop, "Operations");
  assert.equal(f.total, 4);
  assert.deepEqual(f.hubs.map((h) => h.loop), ["Marketing"]);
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
    assert.equal(f.notes.length, 4);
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
    "swify/memory/loops/operations/2026-12-01-ops.md", "swify/memory/loops/marketing/2026-11-30-a-later.md", "swify/memory/loops/marketing/2026-11-30-seo-audit.md",
    "swify/memory/loops/marketing/2026-11-29-bare.md",
  ]);
  assert.equal(feed.total, 4);
  assert.equal(feed.hubs.length, 1);
  assert.ok(!JSON.stringify(feed).includes(SECRET));
  const html = (await get("/businesses/flowchart")).json.html;
  assert.match(html, /<html class="dark"/);
  const asked: string[] = fake.requests.filter((r: string) => r.includes("/contents/"));
  assert.ok(asked.length >= 5);
  for (const p of asked) assert.match(p, /\/contents\/(swify\/memory\/loops\/(marketing|operations)(\/[\w.-]+\.md)?|swify\/memory\/projects\/(marketing|operations)-loop\.md|outputs\/felix\/swify-workflows-flowchart\.html)$/, p);
});

test("cloud mode: flowchart not published yet gives html null", async () => {
  fs.rmSync(path.join(root, "outputs/felix/swify-workflows-flowchart.html"));
  const f2 = await startFakeCloud({ root });
  clearCache();
  const res = await handleApi(new Request("https://felix-agent.pages.dev/api/cloud/businesses/flowchart"), f2.env());
  assert.deepEqual(await res.json(), { html: null });
  f2.close();
});
