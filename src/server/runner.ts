import { execFile, spawn, type ChildProcess } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { LANE_LABEL, laneOf, type Lane } from "../data/types.ts";
import { felixDir, httpError, readDash, writeDash } from "./felix-dir.ts";

/**
 * The only place the dashboard talks to Felix: runs Claude Code headless in FELIX_DIR, one run at a time,
 * continuing the dashboard conversation's own session. The message goes in on stdin (never a shell, never argv).
 */

export interface StoredConversation {
  id: string;
  title: string;
  updated: string;
  /** Missing on older conversations: Felix's. */
  lane?: Lane;
  sessionId?: string;
  messages: { role: "user" | "felix"; text: string }[];
}
export type Chunk = { t: "text"; v: string } | { t: "step"; v: string } | { t: "error"; v: string } | { t: "done" };

const STORE = "conversations.json";
const KEEP = 50;
const MAX_RUN_MS = 30 * 60_000;
export const MODELS = ["opus", "sonnet", "haiku"];
/** Approvals and retries go to this conversation, so Felix keeps their context and History shows the replies. */
export const ACTIONS_ID = "dashboard-actions";

/** Session rollover (token-diet): a session idle longer than this, or holding more context, restarts with a handoff. 0 = off. */
export const MAX_IDLE_MIN = 55;
export const MAX_CTX_TOKENS = 150_000;

/**
 * Pure decision. `statsOut` is the output of `handoff.py --stats` ("<idle-min> <ctx-tokens>"), or null when the
 * transcript or the script is unavailable: then keep the old behaviour (resume).
 */
export function rolloverDecision(statsOut: string | null, maxIdle = MAX_IDLE_MIN, maxCtx = MAX_CTX_TOKENS) {
  const m = statsOut?.trim().match(/^(\d+) (\d+)$/);
  if (!m) return { action: "resume" as const, why: "no stats, resuming" };
  const idle = Number(m[1]), ctx = Number(m[2]);
  const roll = (maxIdle > 0 && idle > maxIdle) || (maxCtx > 0 && ctx > maxCtx);
  return { action: roll ? ("rollover" as const) : ("resume" as const), idle, ctx, why: roll ? "over limit" : "within limits" };
}

/** Claude Code keeps a session at ~/.claude/projects/<cwd, non-alphanumerics as "-">/<id>.jsonl. */
export const transcriptPath = (cwd: string, sessionId: string, home = os.homedir()) =>
  path.join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`);

// cwd is the felix repo so python3 resolves its pinned version there.
const py = (cwd: string, args: string[]) =>
  new Promise<string>((res, rej) =>
    execFile("python3", [path.join(cwd, "scripts", "handoff.py"), ...args], { cwd, timeout: 20_000, maxBuffer: 1 << 20 }, (e, out, err) =>
      e ? rej(new Error(err.trim().split("\n").pop() || e.message.split("\n")[0])) : res(out),
    ),
  );

/**
 * Decides resume vs rollover for a stored session and logs it to .dashboard/rollover.json (last 200, gitignored).
 * Returns the handoff text when the session should not be resumed. Any failure (missing transcript, handoff.py error)
 * falls back to resume. One run at a time (`reserve`) also keeps this runner to one lane, inside the max-3-lanes rule.
 */
async function rollover(cwd: string, sessionId: string): Promise<string | null> {
  let d: ReturnType<typeof rolloverDecision> = { action: "resume", why: "no stats, resuming" };
  let handoff: string | null = null;
  try {
    const file = transcriptPath(cwd, sessionId);
    d = rolloverDecision(await py(cwd, ["--stats", "--transcript", file])); // exits "no transcript" when the file is missing
    if (d.action === "rollover") handoff = await py(cwd, ["--project", "felix", "--transcript", file]);
  } catch (e) {
    d = { action: "resume", why: `handoff.py failed (${e instanceof Error ? e.message : "error"}), resuming` };
    handoff = null;
  }
  try {
    const log = await readDash<unknown[]>("rollover.json", []);
    await writeDash("rollover.json", [...log, { at: new Date().toISOString(), sessionId, ...d }].slice(-200));
  } catch {
    /* logging is a convenience */
  }
  return handoff?.trim() || null;
}

export const claudeBin = () => process.env.FELIX_CLAUDE_BIN || "claude";

/** The orchestrator's model (Franchesca, 2026-11-26: Sonnet by default). Subagents keep the models Felix's Triage loop picks. */
export const DEFAULT_MODEL = "sonnet";

/** Same permission mode Felix already uses for headless Swify runs (scripts/swify-run.sh). */
export function claudeArgs(o: { resume?: string; model?: string }): string[] {
  const a = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "auto"];
  if (o.resume) a.push("--resume", o.resume);
  a.push("--model", o.model || DEFAULT_MODEL);
  return a;
}

/** `step`: the tool the main agent is using now, for the progress line in Threads. */
export interface ParseState { text: string; sawDelta: boolean; sessionId?: string; error?: string; step?: string }

/** One stream-json line -> the reply text it adds (main agent only; subagent output has a parent_tool_use_id). */
export function readLine(line: string, s: ParseState): string {
  let m: Record<string, any>;
  try {
    m = JSON.parse(line);
  } catch {
    return "";
  }
  if (typeof m.session_id === "string") s.sessionId = m.session_id;
  if (m.parent_tool_use_id) return "";
  let add = "";
  if (m.type === "stream_event") {
    const e = m.event ?? {};
    if (e.type === "content_block_start" && e.content_block?.type === "tool_use" && typeof e.content_block.name === "string") s.step = `Using ${e.content_block.name}`;
    if (e.type === "content_block_start" && e.content_block?.type === "text" && s.text && !s.text.endsWith("\n")) add = "\n\n";
    if (e.type === "content_block_delta" && e.delta?.type === "text_delta") {
      s.sawDelta = true;
      add += e.delta.text ?? "";
    }
  } else if (m.type === "assistant" && !s.sawDelta) {
    const t = (m.message?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    if (t) add = (s.text ? "\n\n" : "") + t;
  } else if (m.type === "result") {
    if (m.is_error || m.subtype !== "success") s.error = `Felix stopped: ${typeof m.result === "string" && m.result ? m.result : m.subtype ?? "unknown error"}`;
    else if (!s.text && typeof m.result === "string") add = m.result;
  }
  s.text += add;
  return add;
}

export interface Run {
  subscribe(fn: (c: Chunk) => void): () => void;
  abort(): void;
  exited: Promise<void>;
  /** Resolves when the run finishes cleanly or 8 s pass without an error; rejects with the error if it fails first. */
  ready: Promise<void>;
}

// shortcut: start-up failures (missing binary, not logged in, usage limit) show within a few seconds; a later failure
// only reaches History. Raise this if real failures turn out to be slower.
const READY_MS = 8_000;

interface Slot { run?: Run; aborting: boolean; exited: Promise<void> }
let current: Slot | null = null;

export const isBusy = () => current !== null;

/**
 * Reserves the runner. Throws 409 when Felix is still replying. A run that is being stopped (the user hit New or
 * sent again) gets up to 5 s to exit first. Call `start` once, or `release` if you end up not running.
 */
export async function reserve() {
  if (current?.aborting) await Promise.race([current.exited, new Promise((r) => setTimeout(r, 5000))]);
  if (current) throw httpError(409, "Felix is still working on the last message. Try again when it finishes.");
  const slot: Slot = { aborting: false, exited: Promise.resolve() };
  current = slot;
  return {
    start: (o: { message: string; conversationId: string; model?: string; title?: string; lane?: Lane }) => startRun(slot, o),
    release: () => {
      if (current === slot && !slot.run) current = null;
    },
  };
}

async function loadStore() {
  return readDash<StoredConversation[]>(STORE, []);
}

export async function history() {
  return (await loadStore()).map(({ sessionId: _s, ...c }) => ({ ...c, lane: laneOf(c.lane), status: "answered" as const }));
}

async function startRun(slot: Slot, o: { message: string; conversationId: string; model?: string; title?: string; lane?: Lane }): Promise<Run> {
  let store: StoredConversation[];
  try {
    store = await loadStore();
  } catch {
    store = [];
  }
  const prev = store.find((c) => c.id === o.conversationId);
  const cwd = felixDir();
  const handoff = prev?.sessionId ? await rollover(cwd, prev.sessionId) : null;
  const resume = handoff ? undefined : prev?.sessionId;
  // A follow-up stays in its thread's lane. Felix's own lane needs no note; the others tell Felix where the message belongs.
  const lane = prev ? laneOf(prev.lane) : laneOf(o.lane);
  const said = lane === "felix" ? o.message : `[Dashboard lane: ${LANE_LABEL[lane]}] ${o.message}`;
  const input = handoff ? `${handoff}\n\n---\n\n${said}` : said;
  const env = { ...process.env };
  delete env.CLAUDECODE; // the dashboard may itself be started from a Claude Code shell
  delete env.CLAUDE_CODE_SUBAGENT_MODEL; // never force one model onto every subagent: Felix's Triage loop picks them
  const chunks: Chunk[] = [];
  const subs = new Set<(c: Chunk) => void>();
  let settle!: (err?: string) => void;
  const ready = new Promise<void>((res, rej) => {
    let done = false;
    settle = (err) => {
      if (done) return;
      done = true;
      if (err) rej(new Error(err));
      else res();
    };
  });
  ready.catch(() => {}); // chat callers read errors from the stream instead
  const readyTimer = setTimeout(() => settle(), READY_MS);
  readyTimer.unref?.();
  const push = (c: Chunk) => {
    chunks.push(c);
    subs.forEach((f) => f(c));
    if (c.t === "error" || c.t === "done") settle(c.t === "error" ? c.v : undefined);
  };
  const state: ParseState = { text: "", sawDelta: false };
  let child: ChildProcess;
  let finished = false;
  let resolveExit!: () => void;
  slot.exited = new Promise((r) => (resolveExit = r));

  const finish = async (error?: string) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    if (state.text && !error && state.error) error = state.error;
    if (!state.text && !error) error = state.error ?? "Felix finished without a reply.";
    try {
      const all = await loadStore().catch(() => store);
      const c = all.find((x) => x.id === o.conversationId) ?? { id: o.conversationId, title: o.title ?? o.message.slice(0, 48), lane, updated: "", messages: [] };
      c.messages.push({ role: "user", text: o.message });
      if (state.text) c.messages.push({ role: "felix", text: state.text + (slot.aborting ? " (stopped)" : "") });
      if (error && !slot.aborting) c.messages.push({ role: "felix", text: `Felix did not answer: ${error}` });
      c.updated = new Date().toISOString();
      if (state.sessionId) c.sessionId = state.sessionId;
      await writeDash(STORE, [c, ...all.filter((x) => x.id !== c.id)].slice(0, KEEP));
    } catch {
      /* History is a convenience; the reply already streamed */
    }
    if (error && !slot.aborting) push({ t: "error", v: error });
    push({ t: "done" });
    if (current === slot) current = null;
    resolveExit();
  };

  const kill = () => {
    if (!child?.pid || child.exitCode !== null) return;
    try {
      process.kill(-child.pid, "SIGTERM"); // whole process group: Claude Code plus any tool it started
    } catch {
      child.kill("SIGTERM");
    }
    setTimeout(() => {
      try {
        if (child.exitCode === null) process.kill(-child.pid!, "SIGKILL");
      } catch {
        /* already gone */
      }
    }, 3000).unref();
  };
  const timer = setTimeout(() => {
    slot.aborting = true;
    push({ t: "error", v: "Felix took longer than 30 minutes, so the run was stopped." });
    kill();
  }, MAX_RUN_MS);

  child = spawn(/*turbopackIgnore: true*/ claudeBin(), claudeArgs({ resume, model: o.model }), {
    cwd, env, stdio: ["pipe", "pipe", "ignore"], detached: true,
  });
  child.on("error", () => finish("Could not start Claude Code. Check that it is installed, or set FELIX_CLAUDE_BIN."));
  child.stdin!.on("error", () => {});
  child.stdin!.end(input);
  let buf = "";
  child.stdout!.setEncoding("utf8");
  let sentStep: string | undefined;
  const feed = (line: string) => {
    const add = readLine(line, state);
    if (add) push({ t: "text", v: add });
    if (state.step && state.step !== sentStep) push({ t: "step", v: (sentStep = state.step) });
  };
  child.stdout!.on("data", (d: string) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      feed(line);
    }
  });
  child.on("close", (code) => {
    if (buf) feed(buf);
    void finish(code === 0 || slot.aborting ? undefined : state.error ?? `Claude Code exited with code ${code}.`);
  });

  const run: Run = {
    subscribe(fn) {
      chunks.forEach(fn);
      subs.add(fn);
      return () => subs.delete(fn);
    },
    abort() {
      if (finished) return;
      slot.aborting = true;
      kill();
    },
    exited: slot.exited,
    ready,
  };
  slot.run = run;
  return run;
}

/** Reserves the runner for a short message in the actions conversation (approvals, retries); the reply is not awaited. */
export async function reserveActions(model?: string) {
  const r = await reserve();
  return {
    /**
     * Starts the run and waits until Felix is clearly working; throws the reason if it fails first.
     * `ended` resolves when the run is over: with the error if Felix stopped later, else undefined.
     */
    send: async (message: string) => {
      const run = await r.start({ message, conversationId: ACTIONS_ID, model, title: "Approvals and retries" });
      let error: string | undefined;
      run.subscribe((c) => {
        if (c.t === "error") error ??= c.v;
      });
      await run.ready;
      return { ended: run.exited.then(() => error) };
    },
    release: r.release,
  };
}
