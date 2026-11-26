import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { appendEvent, derive, parseLines, readEvents } from "../src/server/events.ts";
import { fromSnapshot } from "../src/server/usage.ts";
import { FIXTURES, REAL_FELIX, tempFelix } from "./helpers.ts";

const NOW = new Date("2026-11-26T12:00:00Z");
const sample = () => fs.readFileSync(path.join(FIXTURES, "felix/.dashboard/events.jsonl"), "utf8");

test("parses the sample log and skips torn lines", () => {
  const ev = parseLines(sample());
  assert.equal(ev.length, sample().trim().split("\n").length - 1);
});

test("derives tasks, subagents, activity and today's stats", () => {
  const d = derive(parseLines(sample()), NOW);
  const by = Object.fromEntries(d.tasks.map((t) => [t.id, t]));
  assert.deepEqual(d.tasks.map((t) => t.id), ["toolu_E", "toolu_D", "toolu_C", "toolu_B", "toolu_A", "toolu_Y", "toolu_Z"]);
  assert.equal(by.toolu_A.status, "done");
  assert.equal(by.toolu_A.elapsedSec, 180);
  assert.equal(by.toolu_C.status, "running");
  assert.equal(by.toolu_C.elapsedSec, 3590);
  assert.equal(by.toolu_D.status, "failed");
  assert.equal(by.toolu_E.status, "running", "background agent keeps running until SubagentStop");
  assert.equal(by.toolu_Y.status, "failed", "ended with its session");
  assert.equal(by.toolu_Z.agent, "ops");
  assert.deepEqual(d.subagents.map((s) => s.id), ["toolu_E", "toolu_C", "toolu_D", "toolu_B"]);
  assert.deepEqual(d.activity.toolu_A.map((a) => a.text), ["Started: Compare AI chip roadmaps", "WebSearch", "WebFetch", "Write: chip-roadmaps.md", "Finished"]);
  assert.deepEqual(d.activity.toolu_E.map((a) => a.text), ["Started: Draft 2 client replies", "Write: replies.md"]);
  assert.deepEqual(d.stats, { tasksDone: 2, approvals: 1, minutesSaved: 5 });
});

test("SubagentStop finishes a background agent once", () => {
  const ev = parseLines(sample());
  ev.push({ ts: "2026-11-26T11:50:00.000Z", event: "subagent_stopped", agent_id: "aE", agent: "writer" });
  ev.push({ ts: "2026-11-26T11:51:00.000Z", event: "subagent_stopped", agent_id: "aE", agent: "writer" });
  const e = derive(ev, NOW).tasks.find((t) => t.id === "toolu_E")!;
  assert.equal(e.status, "done");
  assert.equal(e.finishedAt, "2026-11-26T11:50:00.000Z");
});

test("tails the file: only new lines, restart on truncation", async () => {
  const f = tempFelix();
  const file = path.join(f, ".dashboard/events.jsonl");
  const n = (await readEvents()).length;
  fs.appendFileSync(file, '{"ts":"2026-11-26T11:59:00.000Z","event":"request"}\n{"ts":"2026-11-26T11:59:01.000Z","ev');
  assert.equal((await readEvents()).length, n + 1, "partial line waits");
  fs.appendFileSync(file, 'ent":"request"}\n');
  assert.equal((await readEvents()).length, n + 2);
  await appendEvent({ event: "approval_decided", id: "B-x", decision: "approved" });
  assert.equal((await readEvents()).at(-1)!.id, "B-x");
  fs.writeFileSync(file, '{"ts":"2026-11-26T11:00:00.000Z","event":"request"}\n');
  assert.equal((await readEvents()).length, 1);
});

test("reads at the same moment never count a new line twice", async () => {
  tempFelix();
  const n = (await readEvents()).length;
  await appendEvent({ event: "approval_decided", id: "B-once", decision: "approved" });
  const all = await Promise.all([readEvents(), readEvents(), readEvents(), readEvents(), readEvents()]);
  for (const ev of all) assert.equal(ev.filter((e) => e.id === "B-once").length, 1);
  assert.equal((await readEvents()).length, n + 1);
});

const HOOK = path.join(REAL_FELIX, "scripts/dashboard-event.js");
test("Felix's hook script turns real hook payloads into the events above", { skip: !fs.existsSync(HOOK) }, () => {
  // Copy the script into a throwaway Felix folder so the test never writes into Felix's real one.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "felix-hook-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.copyFileSync(HOOK, path.join(root, "scripts/dashboard-event.js"));
  const run = (payload: object, arg?: string) =>
    execFileSync(process.execPath, [path.join(root, "scripts/dashboard-event.js"), ...(arg ? [arg] : [])], { input: JSON.stringify(payload), encoding: "utf8" });
  const base = { session_id: "s1", transcript_path: "/x.jsonl", cwd: root, permission_mode: "auto" };
  const outputs = [
    run({ ...base, hook_event_name: "UserPromptSubmit", prompt: "secret prompt text" }),
    run({ ...base, hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: "toolu_1", tool_input: { description: "Compare chips", prompt: "long brief", subagent_type: "researcher" } }),
    run({ ...base, hook_event_name: "SubagentStart", agent_id: "ag1", agent_type: "researcher" }),
    run({ ...base, hook_event_name: "PostToolUse", agent_id: "ag1", agent_type: "researcher", tool_name: "Bash", tool_use_id: "t2", tool_input: { command: "curl -H 'Authorization: Bearer SECRET' x", description: "Fetch prices" }, tool_response: {} }),
    run({ ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "t3", tool_input: { file_path: path.join(root, "memory/blockers.md"), old_string: "x", new_string: "  ```approval\n  id: B-20261126-new\n  status: pending\n  ```" } }),
    run({ ...base, hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "t4", tool_input: { file_path: "/a/b.md" } }),
    run({ ...base, hook_event_name: "SubagentStop", agent_id: "ag1", agent_type: "researcher", stop_hook_active: false, last_assistant_message: "done" }),
    run({ ...base, hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "toolu_1", tool_input: {}, tool_response: { status: "completed", agentId: "ag1", totalDurationMs: 48211 } }),
    run({ ...base, cwd: path.join(root, "swify"), hook_event_name: "SessionEnd", reason: "other" }),
    run({ not: "a hook" }),
  ];
  assert.ok(outputs.every((o) => o === ""), "hooks print nothing");
  const text = fs.readFileSync(path.join(root, ".dashboard/events.jsonl"), "utf8");
  assert.ok(!/secret prompt|SECRET|long brief|curl/.test(text), "no prompt, brief or command text logged");
  const ev = parseLines(text);
  assert.deepEqual(ev.map((e) => e.event), ["request", "subagent_started", "subagent_linked", "step", "approval_requested", "subagent_stopped", "subagent_finished", "session_ended"]);
  assert.deepEqual(ev[4].ids, ["B-20261126-new"]);
  assert.equal(ev[7].project, "swify");
  const d = derive(ev, new Date());
  assert.equal(d.tasks[0].status, "done");
  assert.equal(d.tasks[0].elapsedSec, 48);
  assert.deepEqual(d.activity.toolu_1.map((a) => a.text), ["Started: Compare chips", "Bash: Fetch prices", "Finished"]);
  // Status line mode: saves exact limits, prints one line.
  const line = run({ model: { display_name: "Opus" }, rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1795708800 }, seven_day: { used_percentage: 41.2, resets_at: 1796054400 } } }, "statusline");
  assert.equal(line, "Opus · 5h 24% · 7d 41%\n");
  const snap = JSON.parse(fs.readFileSync(path.join(root, ".dashboard/usage.json"), "utf8"));
  assert.equal(snap.five_hour.used_percentage, 23.5);
  assert.equal(run({ model: { display_name: "Opus" } }, "statusline"), "Opus\n", "no rate_limits: prints, keeps old snapshot");
});

test("usage snapshot: exact when fresh, est. when stale or reset", () => {
  const s = JSON.parse(fs.readFileSync(path.join(FIXTURES, "felix/.dashboard/usage.json"), "utf8"));
  const fresh = fromSnapshot(s, Date.parse("2026-11-26T12:05:00Z"));
  assert.equal(fresh.estimated, false);
  assert.equal(fresh.fiveHour.percent, 34);
  assert.equal(fresh.weekly.resetsAt, "2026-11-30T16:00:00.000Z");
  assert.equal(fromSnapshot(s, Date.parse("2026-11-26T13:00:00Z")).estimated, true);
  const after = fromSnapshot(s, Date.parse("2026-12-01T09:00:00Z"));
  assert.equal(after.fiveHour.percent, 0);
  assert.equal(after.fiveHour.resetsAt, "");
  assert.equal(after.weekly.resetsAt, "2026-12-07T16:00:00.000Z");
});

test("hook caps approval ids at 20 per edit", { skip: !fs.existsSync(HOOK) }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "felix-hook-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.copyFileSync(HOOK, path.join(root, "scripts/dashboard-event.js"));
  const content = Array.from({ length: 30 }, (_, i) => "```approval\nid: B-20261126-n" + i + "\nstatus: pending\n```").join("\n");
  execFileSync(process.execPath, [path.join(root, "scripts/dashboard-event.js")], {
    input: JSON.stringify({ session_id: "s", cwd: root, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: path.join(root, "memory/blockers.md"), content } }),
  });
  const [e] = parseLines(fs.readFileSync(path.join(root, ".dashboard/events.jsonl"), "utf8"));
  assert.equal(e.ids!.length, 20);
});
