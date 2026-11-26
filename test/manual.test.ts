import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { manualMessage, runManual, visibleManual } from "../src/server/manual.ts";
import { toManual } from "../src/server/parse.ts";
import { tempFelix } from "./helpers.ts";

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
});

test("Run on this Mac: sending, then sent; the block itself is never edited", async () => {
  const f = tempFelix();
  const blockers = fs.readFileSync(path.join(f, "memory/blockers.md"));
  const items = await visibleManual();
  assert.deepEqual(items.map((m) => m.id), [M, "M-20261125-chrome-login"], "done items are hidden");
  const sent: string[] = [];
  let finish!: (e?: string) => void;
  const { settled } = await runManual(M, fakeClaim(sent, new Promise((r) => (finish = r))));
  assert.deepEqual(sent, [manualMessage(items[0])]);
  assert.match(sent[0], /^Manual work M-20261126-rhino-export: follow outputs\/handoffs\/2026-11-26-rhino-export\.md\./);
  assert.equal((await visibleManual())[0].sending, true, "sending while Felix works");
  await assert.rejects(runManual(M, fakeClaim(sent)), (e: any) => e.status === 409, "no second send while sending");
  finish();
  assert.equal(await settled, true);
  assert.equal((await visibleManual())[0].sent, true);
  assert.deepEqual(fs.readFileSync(path.join(f, "memory/blockers.md")), blockers);
  await assert.rejects(runManual(M, fakeClaim(sent)), (e: any) => e.status === 409, "already sent");
});

test("a failed send is marked unsent with the reason; only 'Tell Felix again' repeats it", async () => {
  tempFelix();
  const sent: string[] = [];
  const failing = async () => ({ send: async () => { throw new Error("Claude Code was not found."); }, release: () => {} });
  await assert.rejects(runManual(M, failing), (e: any) => e.status === 502 && e.resend === true);
  const item = (await visibleManual())[0];
  assert.match(item.unsent!, /Felix was not told\. Claude Code was not found\./);
  await assert.rejects(runManual(M, fakeClaim(sent)), (e: any) => e.status === 409, "a plain run is refused");
  const { settled } = await runManual(M, fakeClaim(sent, Promise.resolve("Usage limit reached")), true);
  assert.equal(await settled, false, "Felix stopped later");
  assert.match((await visibleManual())[0].unsent!, /Felix did not finish\. Usage limit reached/);
});

test("refuses items that are not waiting, unknown or malformed ids", async () => {
  tempFelix();
  const sent: string[] = [];
  await assert.rejects(runManual("M-20261125-chrome-login", fakeClaim(sent)), (e: any) => e.status === 409);
  await assert.rejects(runManual("M-nope", fakeClaim(sent)), (e: any) => e.status === 404);
  await assert.rejects(runManual("../x", fakeClaim(sent)), (e: any) => e.status === 400);
  assert.deepEqual(sent, []);
});
