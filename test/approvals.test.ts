import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { decide, loadApprovals, parseBlocks, readDetails, setStatus } from "../src/server/approvals.ts";
import { REAL_FELIX, tempFelix } from "./helpers.ts";

const ID = "B-20261126-dec-invoices";

test("parses the real Felix and Swify blockers files (read-only)", { skip: !fs.existsSync(path.join(REAL_FELIX, "memory/blockers.md")) }, () => {
  const felix = parseBlocks(fs.readFileSync(path.join(REAL_FELIX, "memory/blockers.md"), "utf8"));
  assert.ok(felix.length >= 1);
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

const fakeClaim = (sent: string[]) => async () => ({ send: async (m: string) => void sent.push(m), release: () => sent.push("released") });

test("decide on Felix's file: atomic rewrite, mode kept, then 'Approved {id}'", async () => {
  const f = tempFelix();
  const file = path.join(f, "memory/blockers.md");
  fs.chmodSync(file, 0o640);
  const before = fs.readFileSync(file);
  const sent: string[] = [];
  await decide(ID, "approved", fakeClaim(sent));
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
  await decide("S-20261125-fixture-accounts", "rejected", fakeClaim(sent));
  assert.deepEqual(sent, ["Rejected S-20261125-fixture-accounts (Swify)"]);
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
  send: async (m: string) => {
    sent.push(m);
    throw new Error(why);
  },
  release: () => {},
});

test("telling Felix fails: Felix's status stays saved, 502 with resend; resend sends once, then refuses", async () => {
  const f = tempFelix();
  const file = path.join(f, "memory/blockers.md");
  const sent: string[] = [];
  await assert.rejects(decide(ID, "approved", failingClaim(sent)), (e: any) => e.status === 502 && e.resend === true && /^Status saved, but Felix was not told: Could not start/.test(e.message));
  assert.match(fs.readFileSync(file, "utf8"), /status: approved {6}#/);
  assert.ok(!fs.existsSync(path.join(f, ".dashboard/sent-approvals.json")));
  await assert.rejects(decide(ID, "rejected", fakeClaim(sent), true), (e: any) => e.status === 409, "resend must match the saved decision");
  await decide(ID, "approved", fakeClaim(sent), true);
  assert.deepEqual(sent, [`Approved ${ID}`, `Approved ${ID}`]);
  assert.match(fs.readFileSync(file, "utf8"), /status: approved {6}#/, "resend does not write again");
  await assert.rejects(decide(ID, "approved", fakeClaim(sent), true), (e: any) => e.status === 409 && /already sent/.test(e.message));
});

test("Swify: a failed send saves nothing; a sent id is remembered in .dashboard, not in an event window", async () => {
  const f = tempFelix();
  const S = "S-20261125-fixture-accounts";
  const sent: string[] = [];
  await assert.rejects(decide(S, "approved", failingClaim(sent, "Felix stopped: usage limit reached")), (e: any) => e.status === 502 && !e.resend && /usage limit/.test(e.message));
  await decide(S, "approved", fakeClaim(sent));
  assert.equal(JSON.parse(fs.readFileSync(path.join(f, ".dashboard/sent-approvals.json"), "utf8"))[S].decision, "approved");
  await assert.rejects(decide(S, "rejected", fakeClaim(sent)), (e: any) => e.status === 409 && /already sent/.test(e.message));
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
