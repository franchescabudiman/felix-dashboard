import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { verifyAccess } from "../src/cloud/access.ts";
import { clearCache } from "../src/cloud/github.ts";
import { handleApi, parseTurns } from "../src/cloud/worker.ts";
import { parseProgress, setStatus } from "../src/server/parse.ts";
// @ts-expect-error plain JS test stub
import { AUD, EMAIL, ROUTINE_TOKEN, TOKEN, startFakeCloud } from "./fixtures/fake-cloud.mjs";
import { FIXTURES } from "./helpers.ts";

// Every call goes to a local fake of GitHub, the routine endpoint and Cloudflare Access. Nothing real is touched.
const SITE = "https://felix-agent.pages.dev";
const ID = "B-20261126-dec-invoices";
const S = "S-20261125-fixture-accounts";
const BLOCKERS = "memory/blockers.md";
const INBOX = "memory/inbox/chat.md";

let root = "";
let fake: any;
const bodies: string[] = [];

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "felix-cloud-"));
  fs.cpSync(path.join(FIXTURES, "felix"), root, { recursive: true });
  fs.mkdirSync(path.join(root, "outputs/dashboard"), { recursive: true });
  fs.copyFileSync(path.join(root, ".dashboard/events.jsonl"), path.join(root, "outputs/dashboard/events.jsonl"));
  fs.copyFileSync(path.join(root, ".dashboard/usage.json"), path.join(root, "outputs/dashboard/usage.json"));
  fs.mkdirSync(path.join(root, "memory/people"), { recursive: true });
  fs.writeFileSync(path.join(root, "memory/people/me.md"), "# Franchesca\n");
  fs.writeFileSync(path.join(root, "memory/.env"), "SECRET=1\n");
  fs.mkdirSync(path.join(root, "swify/.secrets"), { recursive: true });
  fs.writeFileSync(path.join(root, "swify/.secrets/key.md"), "secret\n");
  fs.mkdirSync(path.join(root, "outputs/knowledge-graph"), { recursive: true });
  fs.writeFileSync(path.join(root, "outputs/knowledge-graph/graph.json"), JSON.stringify({
    nodes: [{ id: "me", title: "Franchesca", kind: "person", snippet: "Franchesca Lives in Santa Clara", path: "people/me.md", updated: "2026-11-26", dupOf: -1 }],
    edges: [], groups: [],
  }));
  fake = await startFakeCloud({ root });
});
after(() => fake.close());
beforeEach(() => {
  fake.reset();
  fake.opts.fireStatus = 200;
  fake.opts.replyAfterMs = -1;
  clearCache();
});

async function call(route: string, o: { body?: unknown; env?: object; headers?: Record<string, string>; method?: string; raw?: string; keep?: boolean } = {}) {
  const post = o.body !== undefined || o.raw !== undefined;
  const req = new Request(`${SITE}/api/cloud${route}`, {
    method: o.method ?? (post ? "POST" : "GET"),
    headers: post ? { origin: SITE, "content-type": "application/json", "sec-fetch-site": "same-origin", ...o.headers } : o.headers,
    body: post ? (o.raw ?? JSON.stringify(o.body)) : undefined,
  });
  const res = await handleApi(req, fake.env(o.env));
  const text = await res.text();
  bodies.push(text);
  if (!o.keep) clearCache(); // each call sees the repo as it is now, like a fresh request after the cache expires
  return { status: res.status, json: JSON.parse(text) };
}

test("approvals: pending items from Felix's and Swify's files", async () => {
  const r = await call("/approvals");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map((a: any) => a.id).sort(), [ID, "B-20261125-notes-app", S].sort());
  assert.ok(r.json.every((a: any) => !a.saved));
});

test("approve a Felix item: one commit that changes only its status line, then saved, then picked up", async () => {
  const before = fake.file(BLOCKERS);
  const r = await call("/approvals/decide", { body: { id: ID, decision: "approved" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, `Approved ${ID}`);
  assert.equal(fake.file(BLOCKERS), setStatus(before, ID, "approved"));
  const last = fake.commits().at(-1);
  assert.match(last.message, new RegExp(`^dashboard: Approved ${ID}\\n\\ncreated: 2026-11-26$`));
  let item = (await call("/approvals")).json.find((a: any) => a.id === ID);
  assert.deepEqual([item.saved.decision, item.saved.pickedUp], ["approved", false]);
  // Felix's own commit that names the id (e.g. its daily log) marks it picked up.
  fake.felixCommit("memory/log/2026-11-26.md", `- Approved ${ID}: sending the invoices now.\n`);
  item = (await call("/approvals")).json.find((a: any) => a.id === ID);
  assert.equal(item.saved.pickedUp, true);
  // A second decision is refused and writes nothing.
  const n = fake.commits().length;
  assert.equal((await call("/approvals/decide", { body: { id: ID, decision: "rejected" } })).status, 409);
  assert.equal(fake.commits().length, n);
});

test("decisions survive a busy repo: 150 unrelated commits later, still saved and still refused twice", async () => {
  await call("/approvals/decide", { body: { id: ID, decision: "approved" } });
  await call("/approvals/decide", { body: { id: S, decision: "approved" } });
  for (let i = 0; i < 150; i++) fake.felixCommit(`memory/notes/n${i}.md`, `note ${i}\n`);
  const items = (await call("/approvals")).json;
  assert.equal(items.find((a: any) => a.id === ID).saved.decision, "approved");
  assert.equal(items.find((a: any) => a.id === S).saved.decision, "approved");
  assert.equal((await call("/approvals/decide", { body: { id: ID, decision: "rejected" } })).status, 409);
  assert.equal((await call("/approvals/decide", { body: { id: S, decision: "rejected" } })).status, 409);
});

test("only a daily log line counts as picked up, not a generated page that repeats the id", async () => {
  await call("/approvals/decide", { body: { id: ID, decision: "approved" } });
  fake.felixCommit("outputs/knowledge-graph/index.html", `<p>${ID} status: approved</p>\n`);
  fake.felixCommit("memory/blockers-notes.md", `${ID}\n`);
  assert.equal((await call("/approvals")).json.find((a: any) => a.id === ID).saved.pickedUp, false);
  fake.felixCommit("swify/memory/log/2026-11-26.md", `- relayed ${ID}\n`);
  assert.equal((await call("/approvals")).json.find((a: any) => a.id === ID).saved.pickedUp, true);
});

test("a clash with a Felix commit saves nothing", async () => {
  const before = fake.file(BLOCKERS);
  const n = fake.commits().length;
  fake.conflictNext();
  const r = await call("/approvals/decide", { body: { id: ID, decision: "approved" } });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /nothing was saved/);
  assert.equal(fake.file(BLOCKERS), before);
  assert.equal(fake.commits().length, n);
  assert.ok(!(await call("/approvals")).json.find((a: any) => a.id === ID).saved, "still pending, not claimed as saved");
});

test("a Swify item: Swify's file is never written; the decision goes to the inbox for Felix to relay", async () => {
  const swify = fake.file("swify/memory/blockers.md");
  const r = await call("/approvals/decide", { body: { id: S, decision: "rejected" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, `Rejected ${S} (Swify)`);
  assert.equal(fake.file("swify/memory/blockers.md"), swify);
  const turns = parseTurns(fake.file(INBOX));
  assert.deepEqual([turns[0].conversation, turns[0].text, turns[0].status], ["dashboard-actions", `Rejected ${S} (Swify)`, "noted"]);
  assert.ok(fake.file(INBOX).startsWith("---\ntype: inbox\n"), "inbox note has frontmatter");
  let item = (await call("/approvals")).json.find((a: any) => a.id === S);
  assert.equal(item.saved.pickedUp, false);
  fake.felixCommit("swify/memory/blockers.md", swify.replace("status: pending", "status: rejected"));
  item = (await call("/approvals")).json.find((a: any) => a.id === S);
  assert.equal(item.saved.pickedUp, true);
});

test("refuses unknown, not-pending, duplicated and malformed ids", async () => {
  assert.equal((await call("/approvals/decide", { body: { id: "B-unknown", decision: "approved" } })).status, 404);
  assert.equal((await call("/approvals/decide", { body: { id: "B-20261120-old", decision: "approved" } })).status, 409);
  assert.equal((await call("/approvals/decide", { body: { id: "../x", decision: "approved" } })).status, 400);
  assert.equal((await call("/approvals/decide", { body: { id: ID, decision: "maybe" } })).status, 400);
  fake.felixCommit(BLOCKERS, fake.file(BLOCKERS) + `\n\`\`\`approval\nid: ${ID}\nstatus: pending\n\`\`\`\n`);
  const n = fake.commits().length;
  assert.equal((await call("/approvals/decide", { body: { id: ID, decision: "approved" } })).status, 409);
  assert.equal(fake.commits().length, n);
});

const OPT = "B-20261127-pick-route";
const OPT_BLOCK = `
- 2026-11-27 · [[swify]] · Pick a route
  \`\`\`approval
  id: B-20261127-pick-route
  title: Pick a way to connect Swify's Gmail and Drive
  project: swify
  summary: "Choose A, B or C."
  amount: 0
  drafted_by: felix
  created: 2026-11-27
  options:
    - A: Research another route
    - B: "Reconnect the existing Gmail+Drive connectors to admin@"
    - C: Park it
  recommended: A
  status: pending      # pending / approved / rejected
  \`\`\`
`;

test("options: one is picked; only that block's status and a new choice line change; told with the choice", async () => {
  fake.felixCommit(BLOCKERS, fake.file(BLOCKERS).replace("\n## Resolved", OPT_BLOCK + "\n## Resolved"));
  const listed = (await call("/approvals")).json.find((a: any) => a.id === OPT);
  assert.deepEqual(listed.options.map((o: any) => o.key + ":" + o.label), ["A:Research another route", "B:Reconnect the existing Gmail+Drive connectors to admin@", "C:Park it"]);
  assert.equal(listed.recommended, "A");
  const n = fake.commits().length;
  assert.equal((await call("/approvals/decide", { body: { id: OPT, decision: "approved" } })).status, 400, "an option must be picked");
  assert.equal((await call("/approvals/decide", { body: { id: OPT, decision: "approved", choice: "D" } })).status, 400);
  assert.equal(fake.commits().length, n, "nothing written");
  const before = fake.file(BLOCKERS);
  const r = await call("/approvals/decide", { body: { id: OPT, decision: "approved", choice: "B" } });
  assert.equal(r.json.sent, `Approved ${OPT} (choice B)`);
  assert.equal(fake.file(BLOCKERS), before.replace("  status: pending      # pending / approved / rejected\n  ```\n\n## Resolved", "  status: approved      # pending / approved / rejected\n  choice: B\n  ```\n\n## Resolved"));
  assert.match(fake.commits().at(-1).message, new RegExp(`^dashboard: Approved ${OPT} \\(choice B\\)\\n\\ncreated: 2026-11-27$`));
  assert.equal((await call("/approvals")).json.find((a: any) => a.id === OPT).saved.decision, "approved", "the choice commit counts as a decision");
  assert.equal((await call("/approvals/decide", { body: { id: OPT, decision: "approved", choice: "A" } })).status, 409);
});

test("options on a Swify item: Swify's file untouched; the inbox gets 'Approved <id> (Swify, choice A)'", async () => {
  const sw = fake.file("swify/memory/blockers.md");
  fake.felixCommit("swify/memory/blockers.md", sw + OPT_BLOCK.replace(OPT, "S-20261127-pick"));
  const swBefore = fake.file("swify/memory/blockers.md");
  const r = await call("/approvals/decide", { body: { id: "S-20261127-pick", decision: "approved", choice: "A" } });
  assert.equal(r.json.sent, "Approved S-20261127-pick (Swify, choice A)");
  assert.equal(fake.file("swify/memory/blockers.md"), swBefore);
  assert.equal(parseTurns(fake.file(INBOX)).at(-1)!.text, "Approved S-20261127-pick (Swify, choice A)");
  assert.equal((await call("/approvals/decide", { body: { id: ID, decision: "approved", choice: "A" } })).status, 400, "no options, no choice");
});

test("writes need POST, JSON, the site's own origin and a small body", async () => {
  const d = { id: ID, decision: "approved" };
  assert.equal((await call("/approvals/decide", { body: d, headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("/approvals/decide", { body: d, headers: { origin: "" } })).status, 403);
  assert.equal((await call("/approvals/decide", { body: d, headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await call("/approvals/decide", { body: d, headers: { "content-type": "text/plain" } })).status, 403);
  assert.equal((await call("/approvals/decide", { raw: JSON.stringify({ ...d, pad: "x".repeat(20_000) }) })).status, 413);
  assert.equal((await call("/approvals/decide", { raw: "{not json" })).status, 400);
  assert.equal(fake.commits().length, 1, "nothing written");
});

test("chat without a routine: a note in the inbox, then Felix's reply file is shown", async () => {
  const r = await call("/chat/send", { body: { message: "What is on today?", conversationId: "c1" } });
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.state, r.json.turn.n, r.json.turn.reply], ["noted", 1, "memory/inbox/replies/c1-1.md"]);
  assert.equal(fake.fires.length, 0);
  assert.equal((await call("/chat/reply?conversation=c1&n=1")).json.reply, null);
  fake.felixCommit("memory/inbox/replies/c1-1.md", "---\ntype: inbox-reply\n---\nPilates at 6.\n");
  assert.equal((await call("/chat/reply?conversation=c1&n=1")).json.reply, "Pilates at 6.");
  const h = (await call("/chat/history")).json;
  assert.deepEqual(h[0].messages, [{ role: "user", text: "What is on today?" }, { role: "felix", text: "Pilates at 6." }]);
  assert.equal((await call("/chat/send", { body: { message: "", conversationId: "c1" } })).status, 400);
  assert.equal((await call("/chat/send", { body: { message: "x".repeat(4001), conversationId: "c1" } })).status, 413);
  assert.equal((await call("/chat/send", { body: { message: "hi", conversationId: "dashboard-actions" } })).status, 400);
  assert.equal((await call("/chat/reply?conversation=../x&n=1")).status, 400);
});

test("progress: the status file of a turn is read fresh; a missing or broken file is no status; ids are checked", async () => {
  await call("/chat/send", { body: { message: "Plan my week", conversationId: "cp1" } });
  assert.equal((await call("/chat/status?conversation=cp1&n=1")).json.status, null, "no file yet");
  fake.felixCommit("memory/inbox/status/cp1-1.json", JSON.stringify({ state: "working", step: "  Reading\n memory ", at: "2026-12-08T10:00:00.000Z" }));
  assert.deepEqual((await call("/chat/status?conversation=cp1&n=1")).json.status, { state: "working", step: "Reading memory", at: "2026-12-08T10:00:00.000Z" });
  await new Promise((r) => setTimeout(r, 2100));
  fake.felixCommit("memory/inbox/status/cp1-1.json", JSON.stringify({ state: "done", step: "", at: "2026-12-08T10:01:00.000Z" }));
  assert.equal((await call("/chat/status?conversation=cp1&n=1")).json.status.state, "done", "a new status shows within 2 s");
  for (const bad of ["not json", JSON.stringify({ state: "thinking", step: "x", at: "2026-12-08T10:00:00Z" }), JSON.stringify({ state: "done", step: "x", at: "yesterday" }), "null"]) {
    fake.felixCommit("memory/inbox/status/cp1-1.json", bad);
    await new Promise((r) => setTimeout(r, 2100));
    assert.equal((await call("/chat/status?conversation=cp1&n=1")).json.status, null, bad);
  }
  assert.equal((await call("/chat/status?conversation=../x&n=1")).status, 400);
  assert.equal((await call("/chat/status?conversation=cp1&n=x")).status, 400);
  assert.equal(parseProgress(JSON.stringify({ state: "error", step: "x".repeat(300), at: "2026-12-08T10:00:00Z" }))!.step.length, 120);
});

test("progress: history names the turn still waiting for Felix, and none once it is answered", async () => {
  await call("/chat/send", { body: { message: "one", conversationId: "cp2" } });
  await call("/chat/send", { body: { message: "two", conversationId: "cp2" } });
  assert.equal((await call("/chat/history")).json.find((c: any) => c.id === "cp2").waitingTurn, 2);
  fake.felixCommit("memory/inbox/replies/cp2-1.md", "A1\n");
  fake.felixCommit("memory/inbox/replies/cp2-2.md", "A2\n");
  await new Promise((r) => setTimeout(r, 2100));
  const h = (await call("/chat/history")).json.find((c: any) => c.id === "cp2");
  assert.deepEqual([h.status, h.waitingTurn], ["answered", undefined]);
});

test("lanes: a new thread carries its lane, a follow-up stays in it, old turns are Felix's, bad lanes are refused", async () => {
  const r = await call("/chat/send", { body: { message: "Swify question", conversationId: "cl1", lane: "swify" } });
  assert.equal(r.status, 200);
  assert.match(fake.file(INBOX), /lane: swify/);
  await call("/chat/send", { body: { message: "follow up", conversationId: "cl1", lane: "local" } });
  const turns = parseTurns(fake.file(INBOX)).filter((t) => t.conversation === "cl1");
  assert.deepEqual(turns.map((t) => t.lane), ["swify", "swify"], "the follow-up keeps the thread's lane");
  await call("/chat/send", { body: { message: "plain", conversationId: "cl2" } });
  assert.doesNotMatch(fake.file(INBOX).split("cl2-1")[1].split("```")[0], /lane:/, "the default lane is not written");
  assert.equal(parseTurns(fake.file(INBOX)).find((t) => t.conversation === "cl2")!.lane, "felix");
  assert.equal((await call("/chat/send", { body: { message: "x", conversationId: "cl3", lane: "nope" } })).status, 400);
  const h = (await call("/chat/history")).json;
  assert.deepEqual([h.find((c: any) => c.id === "cl1").lane, h.find((c: any) => c.id === "cl1").status], ["swify", "waiting"]);
  fake.felixCommit("memory/inbox/replies/cl1-2.md", "---\ntype: inbox-reply\n---\nDone.\n");
  assert.equal((await call("/chat/history")).json.find((c: any) => c.id === "cl1").status, "answered");
});

test("lanes: a via: routine turn with no lane line is in the Routines lane and is rewritten without one", async () => {
  const routine = '```turn\nid: cr1-1\nconversation: cr1\nn: 1\nat: 2026-12-08T05:00:00.000Z\nvia: routine\nstatus: noted\nreply: memory/inbox/replies/cr1-1.md\ntext: "Loop report"\n```';
  fake.felixCommit(INBOX, `# Dashboard inbox\n\n${routine}\n`);
  assert.equal(parseTurns(fake.file(INBOX))[0].lane, "routine");
  await call("/chat/send", { body: { message: "next", conversationId: "cr2" } });
  assert.ok(fake.file(INBOX).includes(routine), "the routine turn is unchanged, no lane line added");
  assert.equal((await call("/chat/history")).json.find((c: any) => c.id === "cr1").lane, "routine");
});

test("a reply that was missing when first asked for shows within one poll after Felix pushes it (a missing file is never cached)", async () => {
  await call("/chat/send", { body: { message: "Any news?", conversationId: "cm1" } });
  const real = Date.now;
  let later = 0;
  Date.now = () => real() + later; // the page polls every few seconds; the worker's cache is time-based
  try {
    const poll = () => call("/chat/history", { keep: true }).then((r) => r.json.find((c: any) => c.id === "cm1"));
    assert.equal((await call("/chat/reply?conversation=cm1&n=1", { keep: true })).json.reply, null, "no reply file yet");
    assert.equal((await poll()).status, "waiting");
    fake.felixCommit("memory/inbox/replies/cm1-1.md", "---\ntype: inbox-reply\n---\nAll done.\n");
    later = 3_000; // past the 2 s freshness window, far inside the old 30 s and 600 s windows
    const h = await poll();
    assert.equal(h.status, "answered");
    assert.equal(h.messages.at(-1).text, "All done.", "not 'Waiting for Felix' under an answered thread");
    assert.equal((await call("/chat/reply?conversation=cm1&n=1", { keep: true })).json.reply, "All done.");
  } finally {
    Date.now = real;
  }
});

test("an updated reply (\"on it\", then the answer) shows in the thread list within 2 s", async () => {
  await call("/chat/send", { body: { message: "Long job", conversationId: "cm2" } });
  fake.felixCommit("memory/inbox/replies/cm2-1.md", "On it.\n");
  const real = Date.now;
  let later = 0;
  Date.now = () => real() + later;
  try {
    const poll = () => call("/chat/history", { keep: true }).then((r) => r.json.find((c: any) => c.id === "cm2").messages.at(-1).text);
    assert.equal(await poll(), "On it.");
    fake.felixCommit("memory/inbox/replies/cm2-1.md", "Done: booked.\n");
    later = 2_100;
    assert.equal(await poll(), "Done: booked.");
  } finally {
    Date.now = real;
  }
});

test("history cost: replies are read once per version (by blob sha), not on every reload", async () => {
  for (const c of ["hc1", "hc2", "hc3"]) {
    await call("/chat/send", { body: { message: `ask ${c}`, conversationId: c } });
    fake.felixCommit(`memory/inbox/replies/${c}-1.md`, `---\ntype: inbox-reply\n---\nAnswer ${c} ${Date.now()}\n`);
  }
  const real = Date.now;
  let later = 0;
  Date.now = () => real() + later; // one reload a minute, like the page: past every read cache
  const reload = async () => {
    const before = fake.requests.length;
    const h = (await call("/chat/history", { keep: true })).json;
    const asked = fake.requests.slice(before);
    return { h, replies: asked.filter((r: string) => /\/contents\/memory\/inbox\/replies\/hc\d-1\.md$/.test(r)).length, all: asked.length };
  };
  try {
    assert.equal((await reload()).replies, 3, "first load reads each reply once");
    later = 61_000;
    const again = await reload();
    assert.deepEqual([again.replies, again.all], [0, 2], "a reload costs the inbox and the reply listing only");
    fake.felixCommit("memory/inbox/replies/hc2-1.md", "Changed answer.\n");
    later = 122_000;
    const changed = await reload();
    assert.equal(changed.replies, 1, "only the changed reply is read");
    assert.equal(changed.h.find((c: any) => c.id === "hc2").messages.at(-1).text, "Changed answer.");
  } finally {
    Date.now = real;
  }
});

test("an empty reply file (or only front matter) is still waiting in history", async () => {
  await call("/chat/send", { body: { message: "Anything?", conversationId: "ce1" } });
  fake.felixCommit("memory/inbox/replies/ce1-1.md", "---\ntype: inbox-reply\n---\n\n");
  const h = (await call("/chat/history")).json.find((c: any) => c.id === "ce1");
  assert.deepEqual([h.status, h.waitingTurn], ["waiting", 1]);
  assert.match(h.messages.at(-1).text, /^Waiting for Felix/);
});

test("workflows: the generated list is served from the repo; a missing file says how to make it", async () => {
  assert.equal((await call("/workflows")).status, 404);
  fake.felixCommit("outputs/dashboard/workflows.json", JSON.stringify({ items: [], errors: [] }));
  clearCache();
  assert.deepEqual((await call("/workflows")).json, { items: [], errors: [] });
});

test("main session link: shown only when MAIN_SESSION_URL is a claude.ai address; waiting notes carry it", async () => {
  const MAIN = "https://claude.ai/code/session_main123";
  assert.deepEqual((await call("/chat/config")).json, { mainSessionUrl: null, routine: false });
  assert.equal((await call("/chat/config", { env: { MAIN_SESSION_URL: "https://evil.example/x" } })).json.mainSessionUrl, null);
  assert.equal((await call("/chat/config", { env: { MAIN_SESSION_URL: "https://claude.ai//evil.example/x" } })).json.mainSessionUrl, null);
  assert.equal((await call("/chat/config", { env: { MAIN_SESSION_URL: MAIN } })).json.mainSessionUrl, MAIN);
  const r = await call("/chat/send", { body: { message: "Any news?", conversationId: "c5" }, env: { MAIN_SESSION_URL: MAIN } });
  assert.equal(r.json.state, "noted", "no routine: the message goes to the main lane's inbox");
  assert.equal(fake.fires.length, 0);
  const h = (await call("/chat/history", { env: { MAIN_SESSION_URL: MAIN } })).json.find((c: any) => c.id === "c5");
  assert.deepEqual(h.messages.at(-1), { role: "felix", text: "Waiting for Felix. Felix answers at its next turn.", href: MAIN, linkText: "Open in Claude" });
  assert.equal((await call("/chat/history")).json.find((c: any) => c.id === "c5").messages.at(-1).href, undefined, "no link when unset");
});

const ROUTINE = { ROUTINE_ID: "trig_fake", ROUTINE_FIRE_TOKEN: ROUTINE_TOKEN };

test("wake-up: the note is saved first, then the main lane is poked with only the turn id, never the message", async () => {
  const r = await call("/chat/send", { body: { message: "Book dinner Saturday", conversationId: "c2" }, env: ROUTINE });
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.state, r.json.turn.id], ["woke", "c2-1"]);
  assert.deepEqual(fake.fires.map((f: any) => [f.routine, f.text]), [["trig_fake", "dashboard note c2-1"]]);
  assert.ok(!fake.fires[0].text.includes("Book dinner"), "the message text never goes to the trigger");
  const t = parseTurns(fake.file(INBOX))[0];
  assert.deepEqual([t.via, t.status, t.reply], ["note", "noted", "memory/inbox/replies/c2-1.md"], "the main lane answers it like any note");
  assert.ok(t.woke && !t.session_url);
  fake.felixCommit("memory/inbox/replies/c2-1.md", "Booked 7:30 PM.\n");
  assert.equal((await call("/chat/reply?conversation=c2&n=1")).json.reply, "Booked 7:30 PM.");
});

test("wake-up fails safe: a failed or refused poke leaves an honest note, with the reason, and is not retried", async () => {
  for (const status of [500, 429]) {
    fake.opts.fireStatus = status;
    const r = await call("/chat/send", { body: { message: "hello", conversationId: `c3${status}` }, env: ROUTINE });
    assert.equal(r.status, 200, "the message is saved even when the poke fails");
    assert.equal(r.json.state, "noted");
    assert.match(r.json.why, new RegExp(`could not be woken \\(Claude answered ${status}\\)`));
  }
  assert.equal(fake.fires.length, 2, "one attempt per message");
  assert.ok(parseTurns(fake.file(INBOX)).every((t) => t.status === "noted" && !t.woke));
  const bad = await call("/chat/send", { body: { message: "x", conversationId: "c3x" }, env: { ROUTINE_ID: "bad id!", ROUTINE_FIRE_TOKEN: ROUTINE_TOKEN } });
  assert.deepEqual([bad.json.state, fake.fires.length], ["noted", 2], "an invalid routine id never fires");
  assert.match(bad.json.why, /^Wake-up not set up: ROUTINE_ID is missing or not a valid routine id\.$/);
  const half = await call("/chat/send", { body: { message: "x", conversationId: "c3y" }, env: { ROUTINE_ID: "trig_fake" } });
  assert.deepEqual([half.json.state, half.json.why, fake.fires.length], ["noted", "Wake-up not set up: ROUTINE_FIRE_TOKEN is missing.", 2]);
  const h = (await call("/health", { env: { ROUTINE_ID: "trig_fake" } })).json.sources.conversations;
  assert.deepEqual([h.ok, h.reason.startsWith("Wake-up not set up: ROUTINE_FIRE_TOKEN is missing.")], [false, true]);
  assert.equal((await call("/chat/config", { env: { ROUTINE_ID: "trig_fake" } })).json.routine, false);
});

test("wake-up: 30 pokes an hour, then notes only, saying why", async () => {
  const now = Date.now();
  const turns = Array.from({ length: 30 }, (_, i) => ["```turn", `id: c9-${i + 1}`, "conversation: c9", `n: ${i + 1}`, `at: ${new Date(now - i * 60_000).toISOString()}`, "via: note", "status: noted", `woke: ${new Date(now - i * 60_000).toISOString()}`, `reply: memory/inbox/replies/c9-${i + 1}.md`, 'text: "x"', "```"].join("\n"));
  fake.felixCommit(INBOX, "# Dashboard inbox\n\n" + turns.join("\n\n") + "\n");
  const r = await call("/chat/send", { body: { message: "one more", conversationId: "c4" }, env: ROUTINE });
  assert.equal(r.status, 200);
  assert.equal(r.json.state, "noted");
  assert.match(r.json.why, /30 times in the last hour/);
  assert.equal(fake.fires.length, 0);
  assert.equal(parseTurns(fake.file(INBOX)).length, 31, "the note is still saved");
});

test("events from every machine are merged; usage takes the newest snapshot", async () => {
  const before = (await call("/log")).json.tasks.length;
  const ts = new Date().toISOString();
  fake.felixCommit("outputs/dashboard/events-cloud-abc.jsonl", JSON.stringify({ ts, event: "subagent_started", id: "toolu_cloud1", agent: "researcher", task: "Cloud lane task" }) + "\n");
  const log = (await call("/log")).json;
  assert.equal(log.tasks.length, before + 1);
  assert.equal(log.tasks[0].name, "Cloud lane task");
  fake.felixCommit("outputs/dashboard/usage-mac.json", JSON.stringify({ ts, five_hour: { used_percentage: 77 } }));
  assert.equal((await call("/usage")).json.fiveHour.percent, 77);
});

test("approval details and handoffs: real-shaped Swify paths open; secrets and escapes refused", async () => {
  const swifyBlockers = path.join(root, "swify/memory/blockers.md");
  const felixBlockers = path.join(root, BLOCKERS);
  const before = [fs.readFileSync(swifyBlockers, "utf8"), fs.readFileSync(felixBlockers, "utf8")];
  const paths = ["swify/outputs/legal/lawyer-fee-comparison.md", "swify/routines/legal-loop.md", "swify/drafts/legal/launch-no-lawyer/launch-without-lawyer.md", "swify/.secrets/key.md", "swify/outputs/../.secrets/key.md"];
  const block = (i: number, p: string) => `\n\`\`\`approval\nid: S-20261201-shape-${i}\ntitle: t\nproject: swify\nsummary: s\namount: 0\ncreated: 2026-12-01\nstatus: pending\ndetails_path: ${p}\n\`\`\`\n`;
  const handoff = "swify/outputs/handoffs/2026-11-30-swify-instagram-api-setup.md";
  try {
    for (const p of paths.slice(0, 3)) {
      fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
      fs.writeFileSync(path.join(root, p), `# ${p}\n`);
    }
    fs.mkdirSync(path.dirname(path.join(root, handoff)), { recursive: true });
    fs.writeFileSync(path.join(root, handoff), "# Sitting 2\n");
    fs.appendFileSync(swifyBlockers, paths.map((p, i) => block(i, p)).join(""));
    fs.appendFileSync(felixBlockers, `\n\`\`\`manual\nid: M-20261130-swify-instagram-api\ntitle: t\nhandoff: ${handoff}\ncreated: 2026-11-30\nstatus: waiting\n\`\`\`\n`);
    fake.reset();
    for (const [i, p] of paths.entries()) {
      const r = await call(`/approvals/details?id=S-20261201-shape-${i}`);
      if (i < 3) assert.equal(r.json.markdown, `# ${p}\n`, p);
      else assert.equal(r.status, 404, p);
    }
    assert.equal((await call("/manual/details?id=M-20261130-swify-instagram-api")).json.markdown, "# Sitting 2\n");
  } finally {
    fs.writeFileSync(swifyBlockers, before[0]);
    fs.writeFileSync(felixBlockers, before[1]);
    fake.reset();
  }
});

test("notes: memory/ and swify/memory/ .md only; secrets and escapes refused", async () => {
  assert.equal((await call("/knowledge/note?path=people/me.md")).json.markdown, "# Franchesca\n");
  for (const p of ["../CLAUDE.md", ".env", "people/../../CLAUDE.md", "swify/.secrets/key.md", "/etc/passwd", "people\\me.md"]) {
    assert.equal((await call(`/knowledge/note?path=${encodeURIComponent(p)}`)).status, 404, p);
  }
  const g = (await call("/knowledge/graph")).json;
  assert.deepEqual([g.noteCount, g.nodes[0].summary], [1, "Lives in Santa Clara"]);
});

test("schedules: add one with a sha-checked commit; bad input refused", async () => {
  const r = await call("/schedules", { body: { name: "Morning brief", prompt: "Brief me on today", schedule: "daily 07:00" } });
  assert.equal(r.status, 200);
  assert.match(r.json.schedule.id, /^morning-brief-[0-9a-f]{4}$/);
  assert.equal(JSON.parse(fake.file("schedules.json"))[0].prompt, "Brief me on today");
  assert.equal((await call("/schedules")).json[0].when, "Daily · 7:00 AM");
  assert.equal((await call("/schedules", { body: { name: "x", prompt: "y", schedule: "every minute" } })).status, 400);
});

test("event log, stats, usage (always est.), manual work and calendar", async () => {
  const log = (await call("/log")).json;
  assert.ok(log.tasks.length > 0 && "tasksDone" in log.stats);
  assert.equal((await call("/usage")).json.estimated, true);
  const manual = (await call("/manual")).json;
  assert.deepEqual(manual.map((m: any) => [m.id, m.status]), [["M-20261126-rhino-export", "waiting"], ["M-20261125-chrome-login", "picked-up"]]);
  assert.match((await call("/manual/details?id=M-20261126-rhino-export")).json.markdown, /For FELIX local/);
  assert.deepEqual((await call("/calendar")).json, { setup: true, items: [] });
  const ics = fs.readFileSync(path.join(FIXTURES, "calendar.ics"));
  const srv = http.createServer((_q, s) => s.end(ics));
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const r = await call("/calendar?limit=2", { env: { ICAL_URL: `http://127.0.0.1:${(srv.address() as any).port}/cal.ics` } });
  srv.close();
  assert.equal(r.status, 200);
  assert.equal(r.json.setup, false);
  const h = (await call("/health")).json;
  assert.equal(h.ok, true);
  assert.equal(h.sources.conversations.ok, true, "the inbox works without a routine");
  assert.doesNotMatch(h.sources.conversations.reason, /routine/);
});

test("missing token: plain message, no GitHub call", async () => {
  const r = await call("/approvals", { env: { GITHUB_TOKEN: "" } });
  assert.equal(r.status, 503);
  assert.match(r.json.error, /no GitHub token/);
});

test("no response ever contains a secret", () => {
  assert.ok(bodies.length > 20);
  for (const b of bodies) assert.ok(!b.includes(TOKEN) && !b.includes(ROUTINE_TOKEN), b.slice(0, 200));
});

test("Cloudflare Access: signature, issuer, audience, expiry and email are all checked; fails closed", async () => {
  const env = { ACCESS_TEAM_DOMAIN: fake.base, ACCESS_AUD: AUD, ALLOWED_EMAIL: EMAIL };
  const req = (token?: string) => new Request(SITE, { headers: token ? { "cf-access-jwt-assertion": token } : {} });
  assert.equal(await verifyAccess(req(fake.sign()), env), EMAIL);
  const refused = async (r: Request, e: object = env, status = 403) => assert.rejects(verifyAccess(r, e as any), (x: any) => x.status === status);
  await refused(req());
  await refused(req(fake.sign({ email: "someone@example.com" })));
  await refused(req(fake.sign({ aud: ["other"] })));
  await refused(req(fake.sign({ iss: "https://evil.cloudflareaccess.com" })));
  await refused(req(fake.sign({ exp: Math.floor(Date.now() / 1000) - 3600 })));
  const t = fake.sign().split(".");
  await refused(req(`${t[0]}.${Buffer.from(JSON.stringify({ iss: fake.base, aud: [AUD], email: EMAIL, exp: 9e9 })).toString("base64url")}.${t[2]}`));
  await refused(req(`${Buffer.from('{"alg":"none"}').toString("base64url")}.${t[1]}.`));
  await refused(req(fake.sign()), { ...env, ACCESS_AUD: "" }, 503);
  // Unknown key ids refetch the keys at most once a minute.
  const certs = () => fake.requests.filter((r: string) => r.endsWith("/cdn-cgi/access/certs")).length;
  const n = certs();
  await refused(req(fake.sign({}, "rotated-1")));
  await refused(req(fake.sign({}, "rotated-2")));
  assert.ok(certs() - n <= 1, "at most one refetch");
  await refused(req(fake.sign()), { ...env, ACCESS_TEAM_DOMAIN: "https://example.com" }, 503);
});

test("a fresh setup with no shared event log or usage: calm 'missing' answers (200), never errors", async () => {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "felix-bare-"));
  fs.cpSync(path.join(FIXTURES, "felix"), bare, { recursive: true });
  const other = await startFakeCloud({ root: bare });
  try {
    const get = async (route: string) => {
      const res = await handleApi(new Request(`${SITE}/api/cloud${route}`), other.env());
      return { status: res.status, json: await res.json() };
    };
    const log = await get("/log");
    assert.deepEqual([log.status, log.json.missing], [200, "No live activity yet: Felix's activity log isn't switched on in the cloud."]);
    const use = await get("/usage");
    assert.equal(use.status, 200);
    assert.match(use.json.missing, /No usage numbers in the cloud yet/);
    const h = (await get("/health")).json;
    assert.deepEqual([h.sources.tasks.ok, h.sources.usage.ok], [false, false]);
  } finally {
    await other.close();
  }
});

test("event files: the Mac's file and the 12 newest cloud files (by date in the name) count; repeated lines count once", async () => {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "felix-files-"));
  fs.cpSync(path.join(FIXTURES, "felix"), bare, { recursive: true });
  const dir = path.join(bare, "outputs/dashboard");
  fs.mkdirSync(dir, { recursive: true });
  const ev = (id: string, task: string, ts = new Date().toISOString()) => JSON.stringify({ ts, event: "subagent_started", id, agent: "ops", task, session: id === "live" ? "s" : id }) + "\n";
  const t0 = Date.now() - 60_000;
  const step = JSON.stringify({ ts: new Date(t0 + 1000).toISOString(), event: "subagent_linked", agent: "ops", agent_id: "a1", session: "s" }) + "\n"
    + JSON.stringify({ ts: new Date(t0 + 2000).toISOString(), event: "step", agent_id: "a1", text: "One step" }) + "\n";
  // The live main-lane file has the lowest id of all, so a sort by id alone would drop it.
  const live = ev("live", "Live main-lane task", new Date(t0).toISOString()) + step;
  fs.writeFileSync(path.join(dir, "events-cloud-20261130-0a1b.jsonl"), live);
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(dir, `events-cloud-20261129-f${i.toString(16)}.jsonl`), ev(`old${i}`, `Old task ${i}`, "2026-11-29T10:00:00Z"));
  fs.writeFileSync(path.join(dir, "events-cloud-20261128-ff.jsonl"), ev("oldest", "Oldest task", "2026-11-28T10:00:00Z"));
  fs.writeFileSync(path.join(dir, "events-mac.jsonl"), ev("mac", "Mac task", "2026-11-20T10:00:00Z"));
  // The same session's tail again under the next day's name: identical lines must not double the steps.
  fs.writeFileSync(path.join(dir, "events-cloud-20261201-0a1b.jsonl"), live);
  const other = await startFakeCloud({ root: bare });
  try {
    const res = await handleApi(new Request(`${SITE}/api/cloud/log`), other.env());
    const log = await res.json();
    const names = log.tasks.map((t: any) => t.name);
    assert.ok(names.includes("Live main-lane task"), "the newest cloud file is read");
    assert.ok(names.includes("Mac task"), "the Mac's file is always read");
    assert.ok(!names.includes("Oldest task"), "only the 12 newest cloud files count");
    assert.equal(names.filter((n: string) => n === "Live main-lane task").length, 1);
    assert.deepEqual(log.activity.live.map((e: any) => e.text), ["Started: Live main-lane task", "One step"], "repeated lines count once");
  } finally {
    await other.close();
  }
});

test("event files: every cloud file with the newest date counts, so a busy day never drops the live main lane; capped at 30", async () => {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "felix-busy-"));
  fs.cpSync(path.join(FIXTURES, "felix"), bare, { recursive: true });
  const dir = path.join(bare, "outputs/dashboard");
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date();
  const day = now.toISOString().slice(0, 10).replace(/-/g, "");
  const line = (o: object) => JSON.stringify({ ts: now.toISOString(), ...o }) + "\n";
  // 13 wake-up sessions today (ids f0…fc) that ran no subagent, plus the main lane, whose id sorts first.
  for (let i = 0; i < 13; i++) {
    const s = `f${i.toString(16)}`;
    fs.writeFileSync(path.join(dir, `events-cloud-${day}-${s}.jsonl`), line({ event: "request_received", session: s }) + line({ event: "session_ended", session: s }));
  }
  fs.writeFileSync(path.join(dir, `events-cloud-${day}-0a1b2c3d4e5f.jsonl`), line({ event: "subagent_started", id: "toolu_live", agent: "builder", task: "LIVE TASK NOW", session: "main" }));
  const other = await startFakeCloud({ root: bare });
  try {
    const log = await (await handleApi(new Request(`${SITE}/api/cloud/log`), other.env())).json();
    assert.deepEqual(log.tasks.map((t: any) => [t.name, t.status]), [["LIVE TASK NOW", "running"]]);
    // A very busy day: 40 files share the newest date. At most 30 cloud files are read.
    for (let i = 13; i < 40; i++) other.felixCommit(`outputs/dashboard/events-cloud-${day}-f${i.toString(16)}.jsonl`, line({ event: "request_received" }));
    clearCache();
    const before = other.requests.length;
    await handleApi(new Request(`${SITE}/api/cloud/log`), other.env());
    const reads = other.requests.slice(before).filter((r: string) => r.includes("/outputs/dashboard/events-cloud-")).length;
    assert.equal(reads, 30);
  } finally {
    await other.close();
  }
});
