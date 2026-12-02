import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { decide, loadApprovals, parseBlocks, readDetails, setStatus, visibleApprovals } from "../src/server/approvals.ts";
import { DETAILS_PATH, HANDOFF_RE, safeRel } from "../src/server/parse.ts";
import { FIXTURES, REAL_FELIX, tempFelix } from "./helpers.ts";

const ID = "B-20261126-dec-invoices";

test("parses the real Felix and Swify blockers files (read-only)", { skip: !fs.existsSync(path.join(REAL_FELIX, "memory/blockers.md")) }, () => {
  const felix = parseBlocks(fs.readFileSync(path.join(REAL_FELIX, "memory/blockers.md"), "utf8"));
  // Felix's file may have no open approvals at times; every block present must still parse.
  for (const b of felix) assert.match(b.fields.id, /^B-\d{8}-/);
  const swifyFile = path.join(REAL_FELIX, "swify/memory/blockers.md");
  if (fs.existsSync(swifyFile)) {
    const swify = parseBlocks(fs.readFileSync(swifyFile, "utf8"));
    for (const b of swify) {
      assert.match(b.fields.id, /^S-\d{8}-/);
      assert.ok(["pending", "approved", "rejected"].includes(b.fields.status));
      assert.ok(!b.fields.details_path || !b.fields.details_path.startsWith("/"), "details_path is relative to FELIX_DIR");
    }
  }
});

test("parses quoted values, trailing comments and indented fences", () => {
  const f = tempFelix();
  const [a, b] = parseBlocks(fs.readFileSync(path.join(f, "memory/blockers.md"), "utf8"));
  assert.equal(a.fields.summary, "Send 12 invoice emails with PDFs, due on the 15th");
  assert.equal(a.fields.amount, "3480");
  assert.equal(a.fields.status, "pending");
  assert.equal(b.fields.id, "B-20261125-notes-app");
});

test("setStatus changes only the status value and keeps every other byte", () => {
  const f = tempFelix();
  const raw = fs.readFileSync(path.join(f, "memory/blockers.md"), "latin1");
  const out = setStatus(raw, ID, "approved");
  const a = raw.split("\n");
  const b = out.split("\n");
  assert.equal(a.length, b.length);
  const changed = a.map((l, i) => (l === b[i] ? -1 : i)).filter((i) => i >= 0);
  assert.equal(changed.length, 1);
  assert.equal(b[changed[0]], "  status: approved      # pending / approved / rejected");
  assert.equal(out.replace("status: approved      #", "status: pending      #"), raw);
});

test("setStatus keeps CRLF line endings and non-ASCII bytes", () => {
  const raw = Buffer.from("Café ☕\r\n```approval\r\nid: X-1\r\nstatus: 'pending'\r\n```\r\ntail é", "utf8").toString("latin1");
  const out = setStatus(raw, "X-1", "rejected");
  assert.equal(Buffer.from(out, "latin1").toString("utf8"), "Café ☕\r\n```approval\r\nid: X-1\r\nstatus: 'rejected'\r\n```\r\ntail é");
});

test("setStatus refuses unknown, non-pending and duplicated ids", () => {
  const f = tempFelix();
  const raw = fs.readFileSync(path.join(f, "memory/blockers.md"), "utf8");
  assert.throws(() => setStatus(raw, "B-nope", "approved"), (e: any) => e.status === 404);
  assert.throws(() => setStatus(raw, "B-20261120-old", "approved"), (e: any) => e.status === 409 && /already approved/.test(e.message));
  const dup = raw + "\n```approval\nid: B-20261125-notes-app\nstatus: pending\n```\n";
  assert.throws(() => setStatus(dup, "B-20261125-notes-app", "approved"), (e: any) => e.status === 409 && /more than once/.test(e.message));
});

/** A runner stand-in: records each message; the run ends when `end` resolves (default: at once, with no error). */
const fakeClaim = (sent: string[], end: Promise<string | undefined> = Promise.resolve(undefined)) => async () => ({
  send: async (m: string) => (sent.push(m), { ended: end }),
  release: () => sent.push("released"),
});
const told = async (...args: Parameters<typeof decide>) => assert.equal(await (await decide(...args)).settled, true);
const sentFile = (f: string) => path.join(f, ".dashboard/sent-approvals.json");
const records = (f: string) => JSON.parse(fs.readFileSync(sentFile(f), "utf8"));
const S = "S-20261125-fixture-accounts";

test("decide on Felix's file: atomic rewrite, mode kept, then 'Approved {id}'", async () => {
  const f = tempFelix();
  const file = path.join(f, "memory/blockers.md");
  fs.chmodSync(file, 0o640);
  const before = fs.readFileSync(file);
  const sent: string[] = [];
  await told(ID, "approved", fakeClaim(sent));
  assert.deepEqual(sent, [`Approved ${ID}`]);
  const after = fs.readFileSync(file);
  assert.equal(after.toString("latin1"), setStatus(before.toString("latin1"), ID, "approved"));
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith(".tmp")), []);
  await assert.rejects(decide(ID, "rejected", fakeClaim(sent)), (e: any) => e.status === 409);
  await assert.rejects(decide("B-unknown", "approved", fakeClaim(sent)), (e: any) => e.status === 404);
  await assert.rejects(decide("../etc", "approved", fakeClaim(sent)), (e: any) => e.status === 400);
  assert.deepEqual(sent, [`Approved ${ID}`], "nothing sent for refused ids");
});

test("decide on a Swify id never writes Swify's file and tells Felix '(Swify)'", async () => {
  const f = tempFelix();
  const swify = path.join(f, "swify/memory/blockers.md");
  const before = fs.readFileSync(swify);
  const sent: string[] = [];
  await told(S, "rejected", fakeClaim(sent));
  assert.deepEqual(sent, [`Rejected ${S} (Swify)`]);
  assert.deepEqual(fs.readFileSync(swify), before);
});

test("a missing Swify blockers file is fine", async () => {
  const f = tempFelix();
  fs.renameSync(path.join(f, "swify"), path.join(f, "swify-gone"));
  const { items } = await loadApprovals();
  assert.ok(items.every((a) => a.origin === "felix"));
});

test("money approvals carry the exact amount and action", async () => {
  tempFelix();
  const a = (await loadApprovals()).items.find((x) => x.id === ID)!;
  assert.equal(a.amount, 3480);
  assert.equal(a.action, `Send 12 invoice emails with PDFs, due on the 15th. Amount: $3,480. Tells Felix "Approved ${ID}".`);
  assert.match(a.action, new RegExp(`Approved ${ID}`));
});

test("every details_path and handoff in Felix's real blockers files passes the allowlists (read-only)", { skip: !fs.existsSync(path.join(REAL_FELIX, "memory/blockers.md")) }, () => {
  const bad: string[] = [];
  for (const rel of ["memory/blockers.md", "swify/memory/blockers.md"]) {
    const file = path.join(REAL_FELIX, rel);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    for (const b of parseBlocks(text)) if (b.fields.details_path && !safeRel(b.fields.details_path, DETAILS_PATH)) bad.push(`${rel}: details_path ${b.fields.details_path}`);
    for (const b of parseBlocks(text, "manual")) if (!safeRel(b.fields.handoff ?? "", HANDOFF_RE)) bad.push(`${rel}: handoff ${b.fields.handoff}`);
  }
  assert.deepEqual(bad, [], "widen DETAILS_PATH or HANDOFF_RE in src/server/parse.ts (QA 2026-12-02: a narrowed allowlist hid real Swify details)");
});

test("Mac: real-shaped Swify details_paths open (swify/outputs, swify/routines, swify/drafts); secrets still refused", async () => {
  const f = tempFelix();
  const a = (await loadApprovals()).items.find((x) => x.origin === "swify")!;
  for (const p of ["swify/outputs/legal/lawyer-fee-comparison.md", "swify/routines/legal-loop.md", "swify/drafts/legal/launch-no-lawyer/launch-without-lawyer.md", "outputs/hr-things/renderer-options.md"]) {
    fs.mkdirSync(path.dirname(path.join(f, p)), { recursive: true });
    fs.writeFileSync(path.join(f, p), `# ${p}\n`);
    assert.equal(await readDetails({ ...a, detailsPath: p }), `# ${p}\n`, p);
  }
  for (const p of ["swify/outputs/.env.md", "swify/exports/list.md", "swify/.secrets/key.md", "swify/code/x.md", "swify/outputs/x.txt"]) {
    fs.mkdirSync(path.dirname(path.join(f, p)), { recursive: true });
    fs.writeFileSync(path.join(f, p), "secret");
    assert.equal(await readDetails({ ...a, detailsPath: p }), null, p);
  }
});

test("details_path resolves inside FELIX_DIR only (.md, no secrets)", async () => {
  const f = tempFelix();
  const a = (await loadApprovals()).items.find((x) => x.id === ID)!;
  assert.match((await readDetails(a))!, /December invoices/);
  const swifyA = (await loadApprovals()).items.find((x) => x.origin === "swify")!;
  assert.match((await readDetails(swifyA))!, /Swify accounts/);
  fs.mkdirSync(path.join(f, "swify/.secrets"));
  fs.writeFileSync(path.join(f, "swify/.secrets/key.md"), "secret");
  for (const p of ["../../../etc/passwd", "/etc/passwd", "swify/.secrets/key.md", "CLAUDE", "memory/../../outside.md"]) {
    assert.equal(await readDetails({ ...a, detailsPath: p }), null, p);
  }
  fs.symlinkSync("/etc/hostname", path.join(f, "memory/link.md"));
  assert.equal(await readDetails({ ...a, detailsPath: "memory/link.md" }), null, "symlink out of FELIX_DIR");
});

const failingClaim = (sent: string[], why = "Could not start Claude Code.") => async () => ({
  send: async (m: string): Promise<{ ended: Promise<string | undefined> }> => {
    sent.push(m);
    throw new Error(why);
  },
  release: () => {},
});
/** A run end the test controls: resolve with an error text (Felix stopped later) or undefined (finished fine). */
function later() {
  let end!: (err?: string) => void;
  const p = new Promise<string | undefined>((r) => (end = r));
  return { p, end };
}
const visible = async (id: string) => (await visibleApprovals()).find((a) => a.id === id);

test("telling Felix fails at once: status stays saved, item comes back unsent; resend sends once, then refuses", async () => {
  const f = tempFelix();
  const file = path.join(f, "memory/blockers.md");
  const sent: string[] = [];
  await assert.rejects(decide(ID, "approved", failingClaim(sent)), (e: any) => e.status === 502 && e.resend === true && e.message === "Status saved, but Felix was not told. Could not start Claude Code.");
  assert.match(fs.readFileSync(file, "utf8"), /status: approved {6}#/);
  assert.deepEqual((await visible(ID))!.unsent, { decision: "approved", error: "Status saved, but Felix was not told. Could not start Claude Code." });
  await assert.rejects(decide(ID, "rejected", fakeClaim(sent), true), (e: any) => e.status === 409, "resend must match the saved decision");
  await told(ID, "approved", fakeClaim(sent), true);
  assert.deepEqual(sent, [`Approved ${ID}`, `Approved ${ID}`]);
  assert.match(fs.readFileSync(file, "utf8"), /status: approved {6}#/, "resend does not write again");
  assert.equal(await visible(ID), undefined);
  assert.equal(records(f)[ID].state, "sent");
  await assert.rejects(decide(ID, "approved", fakeClaim(sent), true), (e: any) => e.status === 409 && /already sent/.test(e.message));
});

test("resend is refused for an id with no failed send, e.g. one approved outside the dashboard", async () => {
  const f = tempFelix();
  const before = fs.readFileSync(path.join(f, "memory/blockers.md"));
  const sent: string[] = [];
  for (const id of ["B-20261120-old", ID, S]) {
    await assert.rejects(decide(id, "approved", fakeClaim(sent), true), (e: any) => e.status === 409 && /no failed send/.test(e.message), id);
  }
  assert.deepEqual(sent, []);
  assert.deepEqual(fs.readFileSync(path.join(f, "memory/blockers.md")), before);
  assert.ok(!fs.existsSync(sentFile(f)));
});

test("Swify, Felix fails later: 'sending' until the run ends, then back as unsent; Swify's file never changes", async () => {
  const f = tempFelix();
  const swify = fs.readFileSync(path.join(f, "swify/memory/blockers.md"));
  const sent: string[] = [];
  const run = later();
  const { settled } = await decide(S, "approved", fakeClaim(sent, run.p));
  assert.equal((await visible(S))!.sending, true, "shows as sending while Felix works");
  assert.equal(records(f)[S].state, "sending");
  await assert.rejects(decide(S, "approved", fakeClaim(sent)), (e: any) => e.status === 409 && /right now/.test(e.message));
  run.end("Felix stopped: Usage limit reached");
  assert.equal(await settled, false);
  const a = (await visible(S))!;
  assert.ok(!a.sending);
  assert.deepEqual(a.unsent, { decision: "approved", error: "Felix did not finish. Felix stopped: Usage limit reached." });
  assert.deepEqual(fs.readFileSync(path.join(f, "swify/memory/blockers.md")), swify);
  await told(S, "approved", fakeClaim(sent), true);
  assert.equal(await visible(S), undefined);
  assert.deepEqual(sent, [`Approved ${S} (Swify)`, `Approved ${S} (Swify)`]);
  assert.deepEqual(fs.readFileSync(path.join(f, "swify/memory/blockers.md")), swify);
});

test("Swify, Felix finishes later: hidden only once the run ends with no error", async () => {
  const f = tempFelix();
  const run = later();
  const { settled } = await decide(S, "rejected", fakeClaim([], run.p));
  assert.equal((await visible(S))!.sending, true);
  run.end(undefined);
  assert.equal(await settled, true);
  assert.equal(await visible(S), undefined);
  assert.equal(records(f)[S].state, "sent");
  await assert.rejects(decide(S, "approved", fakeClaim([])), (e: any) => e.status === 409 && /already sent/.test(e.message));
});

test("Felix's item, Felix fails later: status stays saved, item comes back unsent with Tell Felix again", async () => {
  tempFelix();
  const run = later();
  const { settled } = await decide(ID, "approved", fakeClaim([], run.p));
  assert.equal((await visible(ID))!.sending, true);
  run.end("Claude Code exited with code 1.");
  assert.equal(await settled, false);
  assert.deepEqual((await visible(ID))!.unsent, { decision: "approved", error: "Status saved, but Felix did not finish. Claude Code exited with code 1." });
});

test("Swify: a failed send at once is marked unsent; approving again works, then the id is remembered", async () => {
  const f = tempFelix();
  const sent: string[] = [];
  await assert.rejects(decide(S, "approved", failingClaim(sent, "Felix stopped: usage limit reached")), (e: any) => e.status === 502 && e.resend === true && e.message === "Felix was not told. Felix stopped: usage limit reached.");
  assert.equal((await visible(S))!.unsent!.decision, "approved");
  await told(S, "approved", fakeClaim(sent));
  assert.equal(records(f)[S].decision, "approved");
  await assert.rejects(decide(S, "rejected", fakeClaim(sent)), (e: any) => e.status === 409 && /already sent/.test(e.message));
});

test("a send the server never finished (it restarted) shows as unsent, and resend works", async () => {
  const f = tempFelix();
  fs.writeFileSync(sentFile(f), JSON.stringify({ [S]: { decision: "approved", created: "2026-11-25T00:00:00.000Z", state: "sending", at: "2026-11-25T10:00:00.000Z", pid: -1 } }));
  assert.deepEqual((await visible(S))!.unsent, { decision: "approved", error: "Felix did not finish. The dashboard stopped while Felix was working." });
  await told(S, "approved", fakeClaim([]), true);
  assert.equal(await visible(S), undefined);
});

test("a reopened item shows again: Felix's back to pending, or Swify's with a new created date", async () => {
  const f = tempFelix();
  await told(ID, "approved", fakeClaim([]));
  await told(S, "approved", fakeClaim([]));
  assert.equal(await visible(ID), undefined);
  assert.equal(await visible(S), undefined);
  const felixFile = path.join(f, "memory/blockers.md");
  fs.writeFileSync(felixFile, fs.readFileSync(felixFile, "utf8").replace("status: approved      #", "status: pending      #"));
  const swifyFile = path.join(f, "swify/memory/blockers.md");
  fs.writeFileSync(swifyFile, fs.readFileSync(swifyFile, "utf8").replace("created: 2026-11-25", "created: 2026-11-27"));
  assert.equal((await visible(ID))!.status, "pending");
  assert.equal((await visible(S))!.status, "pending");
  const sent: string[] = [];
  await told(ID, "rejected", fakeClaim(sent));
  await told(S, "rejected", fakeClaim(sent));
  assert.deepEqual(sent, [`Rejected ${ID}`, `Rejected ${S} (Swify)`]);
});

test("a damaged sent-approvals.json: plain message naming the file, and nothing is written or sent", async () => {
  const f = tempFelix();
  const felixFile = path.join(f, "memory/blockers.md");
  const before = fs.readFileSync(felixFile);
  for (const bad of ["{not json", "[]", "null"]) {
    fs.mkdirSync(path.dirname(sentFile(f)), { recursive: true });
    fs.writeFileSync(sentFile(f), bad);
    const sent: string[] = [];
    const named = (e: any) => e.status === 500 && /\.dashboard\/sent-approvals\.json/.test(e.message) && /nothing was changed/.test(e.message);
    await assert.rejects(decide(ID, "approved", fakeClaim(sent)), named, bad);
    await assert.rejects(decide(S, "approved", fakeClaim(sent)), named, bad);
    await assert.rejects(visibleApprovals(), named, bad);
    assert.deepEqual(sent, [], "runner never claimed");
    assert.deepEqual(fs.readFileSync(felixFile), before);
    assert.equal(fs.readFileSync(sentFile(f), "utf8"), bad);
  }
});

test("real runner and fake claude: failing after 8.5 s marks unsent; succeeding after 8.5 s marks sent", { timeout: 40_000 }, async () => {
  const { reserveActions } = await import("../src/server/runner.ts");
  const f = tempFelix();
  process.env.FELIX_CLAUDE_BIN = path.join(FIXTURES, "fake-claude.mjs");
  process.env.FAKE_CLAUDE_WAIT = "8500";
  try {
    process.env.FAKE_CLAUDE_ERROR = "Usage limit reached";
    let t = Date.now();
    const fail = await decide(S, "approved", () => reserveActions());
    assert.ok(Date.now() - t >= 7900, "answers after the 8 s window");
    assert.equal((await visible(S))!.sending, true);
    assert.equal(await fail.settled, false);
    assert.equal((await visible(S))!.unsent!.error, "Felix did not finish. Felix stopped: Usage limit reached.");
    delete process.env.FAKE_CLAUDE_ERROR;
    t = Date.now();
    const ok = await decide(S, "approved", () => reserveActions(), true);
    assert.ok(Date.now() - t >= 7900);
    assert.equal((await visible(S))!.sending, true);
    assert.equal(await ok.settled, true);
    assert.equal(await visible(S), undefined);
    assert.equal(records(f)[S].state, "sent");
  } finally {
    delete process.env.FAKE_CLAUDE_WAIT;
    delete process.env.FAKE_CLAUDE_ERROR;
  }
});

test("details_path follows Felix's deny rules, including .env.* names", async () => {
  const f = tempFelix();
  const a = (await loadApprovals()).items.find((x) => x.id === ID)!;
  for (const name of [".env.md", "memory/.env.local.md", "swify/exports/list.md"]) {
    fs.mkdirSync(path.dirname(path.join(f, name)), { recursive: true });
    fs.writeFileSync(path.join(f, name), "secret");
    assert.equal(await readDetails({ ...a, detailsPath: name }), null, name);
  }
});

test("readNote: memory notes only, deny rules, and a symlinked FELIX_DIR works", async () => {
  const { readNote } = await import("../src/server/kg.ts");
  const f = tempFelix();
  const link = f + "-link";
  fs.symlinkSync(f, link);
  process.env.FELIX_DIR = link;
  assert.match((await readNote("drafts/dec-invoices.md"))!.markdown, /December invoices/);
  assert.match((await readNote("swify/memory/accounts.md"))!.markdown, /Swify accounts/);
  fs.writeFileSync(path.join(f, "memory/.env.md"), "secret");
  for (const p of ["../CLAUDE.md", "swify/memory/../../CLAUDE.md", ".env.md", "", "/etc/passwd"]) assert.equal(await readNote(p), null, p);
});

test("readBody: 64 KB cap by Content-Length and while streaming", async () => {
  const { readBody } = await import("../src/server/felix-dir.ts");
  const big = "x".repeat(70_000);
  const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request("http://127.0.0.1/x", { method: "POST", body, headers, duplex: "half" } as RequestInit);
  assert.deepEqual(await readBody(post('{"a":1}')), { a: 1 });
  await assert.rejects(readBody(post("{}", { "content-length": "999999" })), (e: any) => e.status === 413);
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new TextEncoder().encode(big.slice(0, 10_000))); c.close(); } });
  await assert.rejects(readBody(post(stream)), (e: any) => e.status === 413);
  await assert.rejects(readBody(post("[1]")), (e: any) => e.status === 400);
});

test("options: parsed with the recommended pick; a choice line is added or replaced inside that block only", async () => {
  const { checkChoice, decisionText } = await import("../src/server/parse.ts");
  const block = (extra = "", eol = "\n") => ["```approval", "id: B-opt", "options:", "  - A: Research another route", "  - B: 'Park it'", "recommended: A", extra, "status: pending", "```"].filter((l) => l !== "").join(eol) + eol;
  const text = "# Blockers\n" + block() + "\n```approval\nid: B-other\nchoice: Z\nstatus: pending\n```\n";
  const [b] = parseBlocks(text);
  assert.deepEqual(b.options, [{ key: "A", label: "Research another route" }, { key: "B", label: "Park it" }]);
  assert.equal(b.fields.recommended, "A");
  assert.equal(setStatus(text, "B-opt", "approved", "B"), text.replace("status: pending\n```\n\n", "status: approved\nchoice: B\n```\n\n"));
  const again = "# Blockers\n" + block("choice: A  # old") + "\n";
  assert.equal(setStatus(again, "B-opt", "approved", "B"), again.replace("choice: A  # old", "choice: B").replace("status: pending", "status: approved"));
  const crlf = block("", "\r\n");
  assert.equal(setStatus(crlf, "B-opt", "approved", "A"), crlf.replace("status: pending\r\n", "status: approved\r\nchoice: A\r\n"));
  assert.throws(() => setStatus(text, "B-opt", "approved"), (e: any) => e.status === 400);
  assert.throws(() => setStatus(text, "B-opt", "rejected", "A"), (e: any) => e.status === 400);
  assert.equal(setStatus(text, "B-opt", "rejected"), text.replace("status: pending\n```\n\n", "status: rejected\n```\n\n"));
  assert.throws(() => checkChoice([], "approved", "A"), (e: any) => e.status === 400);
  assert.equal(decisionText("S-1", "approved", "swify", "A"), "Approved S-1 (Swify, choice A)");
  assert.equal(decisionText("B-1", "rejected", "felix"), "Rejected B-1");
});

test("Mac: an approval with options writes status + choice and tells Felix the choice; no pick, nothing written", async () => {
  const f = tempFelix();
  const file = path.join(f, "memory/blockers.md");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8") + "\n```approval\nid: B-opt\ntitle: Pick\ncreated: 2026-11-27\noptions:\n  - A: One\n  - B: Two\nrecommended: B\nstatus: pending\n```\n");
  const before = fs.readFileSync(file, "latin1");
  const sent: string[] = [];
  await assert.rejects(decide("B-opt", "approved", fakeClaim(sent)), (e: any) => e.status === 400);
  assert.deepEqual(sent, []);
  assert.equal(fs.readFileSync(file, "latin1"), before);
  await told("B-opt", "approved", fakeClaim(sent), false, "B");
  assert.deepEqual(sent, ["Approved B-opt (choice B)"]);
  assert.equal(fs.readFileSync(file, "latin1"), setStatus(before, "B-opt", "approved", "B"));
  assert.equal(records(f)["B-opt"].choice, "B");
});
