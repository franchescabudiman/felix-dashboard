import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { claudeArgs, history, readLine, reserve, rolloverDecision, transcriptPath, type Chunk, type ParseState } from "../src/server/runner.ts";
import { FIXTURES, tempFelix } from "./helpers.ts";

// Never the real claude: the fake emits realistic stream-json and costs nothing.
process.env.FELIX_CLAUDE_BIN = path.join(FIXTURES, "fake-claude.mjs");

async function ask(message: string, conversationId: string): Promise<{ text: string; errors: string[]; steps: string[] }> {
  const slot = await reserve();
  const run = await slot.start({ message, conversationId, model: "sonnet" });
  return new Promise((resolve) => {
    let text = "";
    const errors: string[] = [];
    const steps: string[] = [];
    run.subscribe((c: Chunk) => {
      if (c.t === "text") text += c.v;
      if (c.t === "step") steps.push(c.v);
      if (c.t === "error") errors.push(c.v);
      if (c.t === "done") resolve({ text, errors, steps });
    });
  });
}
const calls = (log: string) => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("readLine keeps main-agent text deltas and drops subagent output", () => {
  const s: ParseState = { text: "", sawDelta: false };
  const d = (text: string, parent: string | null = null) => JSON.stringify({ type: "stream_event", parent_tool_use_id: parent, session_id: "S1", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  assert.equal(readLine(d("Hi "), s), "Hi ");
  assert.equal(readLine(d("secret", "toolu_1"), s), "");
  assert.equal(readLine(JSON.stringify({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "text", text: "Hi there" }] } }), s), "", "no duplicate after deltas");
  assert.equal(readLine("not json", s), "");
  assert.equal(readLine(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Hi there", session_id: "S1" }), s), "");
  assert.equal(s.sessionId, "S1");
  const tool = (name: string, parent: string | null) => JSON.stringify({ type: "stream_event", parent_tool_use_id: parent, event: { type: "content_block_start", content_block: { type: "tool_use", name } } });
  assert.equal(readLine(tool("Read", null), s), "", "a tool call adds no text");
  assert.equal(s.step, "Using Read", "but names the step");
  readLine(tool("Bash", "toolu_1"), s);
  assert.equal(s.step, "Using Read", "a subagent's tool call is not the main step");

  const noDeltas = { text: "", sawDelta: false };
  assert.equal(readLine(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Only result" }), noDeltas), "Only result");
});

test("claudeArgs: stream-json, verbose, partial messages, resume and model; never the message", () => {
  assert.deepEqual(claudeArgs({ resume: "abc", model: "opus" }), ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "auto", "--resume", "abc", "--model", "opus"]);
  assert.deepEqual(claudeArgs({}).slice(-2), ["--model", "sonnet"], "Sonnet is the orchestrator's default");
});

test("streams a reply, stores the session, resumes it next time, passes text only on stdin", async () => {
  const f = tempFelix();
  const log = path.join(f, "calls.jsonl");
  process.env.FAKE_CLAUDE_LOG = log;
  const evil = "What's on today? $(touch /tmp/pwned) `id`; --dangerously-skip-permissions";
  const first = await ask(evil, "c1");
  assert.equal(first.text, "Today: Design review at 3:30 PM, then Pilates at 6:00 PM.");
  assert.deepEqual(first.errors, []);
  assert.deepEqual(first.steps, ["Using Read"], "the tool Felix used shows as a step");
  const [c1] = calls(log);
  assert.equal(c1.stdin, evil);
  assert.ok(!c1.args.includes(evil) && !c1.args.includes("--resume"));
  assert.equal(fs.realpathSync(c1.cwd), fs.realpathSync(f));
  const stored = JSON.parse(fs.readFileSync(path.join(f, ".dashboard/conversations.json"), "utf8"));
  const sid = stored[0].sessionId;
  assert.match(sid, /^[0-9a-f-]{36}$/);
  const second = await ask("And tomorrow?", "c1");
  assert.match(second.text, /\(continued\)$/);
  assert.equal(calls(log)[1].args[calls(log)[1].args.indexOf("--resume") + 1], sid);
  await ask("Fresh start", "c2");
  assert.ok(!calls(log)[2].args.includes("--resume"), "New conversation starts fresh");
  const h = await history();
  assert.deepEqual(h.map((c) => c.id), ["c2", "c1"]);
  assert.equal(h[1].messages.length, 4);
  assert.ok(!("sessionId" in h[0]), "session ids stay on the server");
  assert.equal(fs.statSync(path.join(f, ".dashboard/conversations.json")).mode & 0o777, 0o600);
  delete process.env.FAKE_CLAUDE_LOG;
});

test("one run at a time; abort kills the process and frees the runner", async () => {
  const f = tempFelix();
  const log = path.join(f, "calls.jsonl");
  process.env.FAKE_CLAUDE_LOG = log;
  process.env.FAKE_CLAUDE_MODE = "slow";
  const slot = await reserve();
  const run = await slot.start({ message: "long job", conversationId: "c3" });
  await assert.rejects(reserve(), (e: any) => e.status === 409);
  let gotText = false;
  run.subscribe((c) => c.t === "text" && (gotText = true));
  while (!gotText) await new Promise((r) => setTimeout(r, 20));
  const pid = calls(log)[0].pid;
  run.abort();
  await run.exited;
  assert.throws(() => process.kill(pid, 0), "fake claude was killed");
  delete process.env.FAKE_CLAUDE_MODE;
  const next = await ask("after abort", "c3");
  assert.equal(next.errors.length, 0);
  const c3 = (await history()).find((c) => c.id === "c3")!;
  assert.match(c3.messages[1].text, /\(stopped\)$/);
  delete process.env.FAKE_CLAUDE_LOG;
});

test("errors come back as plain English", async () => {
  tempFelix();
  process.env.FAKE_CLAUDE_MODE = "error";
  assert.match((await ask("x", "c4")).errors[0], /^Felix stopped/);
  process.env.FAKE_CLAUDE_MODE = "crash";
  assert.match((await ask("x", "c5")).errors[0], /exited with code 3/);
  delete process.env.FAKE_CLAUDE_MODE;
  process.env.FELIX_CLAUDE_BIN = "/nonexistent/claude";
  assert.match((await ask("x", "c6")).errors[0], /Could not start Claude Code/);
  process.env.FELIX_CLAUDE_BIN = path.join(FIXTURES, "fake-claude.mjs");
});

test("actions wait for Felix: a missing binary or an error result rejects, and History keeps the reason", async () => {
  const { reserveActions, ACTIONS_ID } = await import("../src/server/runner.ts");
  tempFelix();
  process.env.FELIX_CLAUDE_BIN = "/nonexistent/claude";
  await assert.rejects((await reserveActions()).send("Approved B-1"), /Could not start Claude Code/);
  process.env.FELIX_CLAUDE_BIN = path.join(FIXTURES, "fake-claude.mjs");
  process.env.FAKE_CLAUDE_MODE = "error";
  await assert.rejects((await reserveActions()).send("Approved B-2"), /^Error: Felix stopped/);
  delete process.env.FAKE_CLAUDE_MODE;
  await (await reserveActions()).send("Approved B-3");
  const actions = (await history()).find((c) => c.id === ACTIONS_ID)!;
  assert.deepEqual(actions.messages.map((m) => m.text.slice(0, 33)), [
    "Approved B-1", "Felix did not answer: Could not s",
    "Approved B-2", "Noted: Approved B-2. Resuming tha", "Felix did not answer: Felix stopp",
    "Approved B-3", "Noted: Approved B-3. Resuming tha",
  ]);
});

test("rolloverDecision: thresholds, 0 = off, missing stats resume", () => {
  assert.equal(rolloverDecision("10 50000").action, "resume");
  assert.equal(rolloverDecision("55 150000").action, "resume", "limits are exclusive");
  assert.equal(rolloverDecision("56 1000").action, "rollover");
  assert.equal(rolloverDecision("1 150001").action, "rollover");
  assert.equal(rolloverDecision("999 999999", 0, 0).action, "resume");
  assert.equal(rolloverDecision(null).action, "resume");
  assert.equal(rolloverDecision("garbage").action, "resume");
});

test("transcriptPath replaces non-alphanumerics with dashes", () => {
  assert.equal(transcriptPath("/Users/a b/felix repo", "S1", "/h"), "/h/.claude/projects/-Users-a-b-felix-repo/S1.jsonl");
});
