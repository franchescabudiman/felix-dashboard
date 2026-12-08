#!/usr/bin/env node
// Stand-in for `claude -p --output-format stream-json --verbose --include-partial-messages` in tests and screenshots.
// Never calls a model. Emits the same line types Claude Code 2.1.x does (system init, stream_event deltas,
// a subagent line with parent_tool_use_id, assistant, rate_limit_event, result).
// Env: FAKE_CLAUDE_MODE=slow|error|crash, FAKE_CLAUDE_DELAY (ms per word), FAKE_CLAUDE_LOG (append argv, cwd, stdin as JSON),
// FAKE_CLAUDE_WAIT (ms to wait before the result line), FAKE_CLAUDE_ERROR (end with this error, e.g. "Usage limit reached").
import fs from "node:fs";
import { randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const stdin = fs.readFileSync(0, "utf8");
if (process.env.FAKE_CLAUDE_LOG) fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, cwd: process.cwd(), stdin, pid: process.pid }) + "\n");
const mode = process.env.FAKE_CLAUDE_MODE || "";
const delay = Number(process.env.FAKE_CLAUDE_DELAY ?? (mode === "slow" ? 400 : 5));
const r = args.indexOf("--resume");
const session_id = r >= 0 ? args[r + 1] : randomUUID();
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const ev = (event, parent = null) => out({ type: "stream_event", event, parent_tool_use_id: parent, uuid: randomUUID(), session_id });

out({ type: "system", subtype: "init", uuid: randomUUID(), session_id, cwd: process.cwd(), model: "claude-fake", permissionMode: "auto", tools: ["Agent", "Read"], mcp_servers: [], slash_commands: [], output_style: "default", skills: [], plugins: [], apiKeySource: "none", claude_code_version: "2.1.332" });
if (mode === "crash") process.exit(3);
const reply = /approved|rejected/i.test(stdin)
  ? `Noted: ${stdin.trim()}. Resuming that work now.`
  : `Today: Design review at 3:30 PM, then Pilates at 6:00 PM.${r >= 0 ? " (continued)" : ""}`;
ev({ type: "message_start", message: { id: "msg_fake", role: "assistant", content: [] } });
ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_fake_read", name: "Read" } });
ev({ type: "content_block_stop", index: 0 });
ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "subagent text that must not show" } }, "toolu_fake_sub");
for (const word of reply.split(/(?<= )/)) {
  ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: word } });
  await sleep(delay);
}
ev({ type: "content_block_stop", index: 0 });
ev({ type: "message_stop" });
out({ type: "assistant", message: { id: "msg_fake", role: "assistant", content: [{ type: "text", text: reply }] }, parent_tool_use_id: null, uuid: randomUUID(), session_id });
out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1795708800 }, uuid: randomUUID(), session_id });
await sleep(Number(process.env.FAKE_CLAUDE_WAIT ?? 0));
if (mode === "error" || process.env.FAKE_CLAUDE_ERROR) out({ type: "result", subtype: "error_during_execution", is_error: true, result: process.env.FAKE_CLAUDE_ERROR ?? "", session_id, uuid: randomUUID(), duration_ms: 10, num_turns: 1 });
else out({ type: "result", subtype: "success", is_error: false, result: reply, session_id, uuid: randomUUID(), duration_ms: 50, duration_api_ms: 40, num_turns: 1, stop_reason: "end_turn", total_cost_usd: 0 });
