import fs from "node:fs/promises";
import path from "node:path";
import type { ActivityEntry, Stats, Subagent, Task } from "../data/types.ts";
import { dashDir } from "./felix-dir.ts";

/**
 * The hook event log, .dashboard/events.jsonl. Lines are written by felix/scripts/dashboard-event.js
 * (Claude Code hooks) and by this server (approval_decided). Read by tailing: only new bytes are read.
 */
export interface FelixEvent {
  ts: string;
  event: string;
  session?: string;
  project?: string;
  /** Agent tool_use_id: one subagent run. */
  id?: string;
  agent_id?: string;
  agent?: string;
  task?: string;
  status?: string;
  duration_ms?: number;
  tool?: string;
  text?: string;
  ids?: string[];
  decision?: string;
  reason?: string;
  background?: boolean;
}

const FILE = "events.jsonl";
const KEEP = 5000;
const tail = { file: "", offset: 0, partial: "", events: [] as FelixEvent[] };

export function parseLines(text: string): FelixEvent[] {
  const out: FelixEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e.event === "string" && typeof e.ts === "string" && !Number.isNaN(Date.parse(e.ts))) out.push(e);
    } catch {
      /* a torn or foreign line: skip it */
    }
  }
  return out;
}

let reading: Promise<unknown> = Promise.resolve();
/** All events so far. Reads run one at a time: two at once would both add the same new lines. */
export function readEvents(): Promise<FelixEvent[]> {
  const p = reading.then(readNew);
  reading = p.catch(() => {});
  return p;
}

/** New lines since the last read. Starts over when the file is replaced or truncated. */
async function readNew(): Promise<FelixEvent[]> {
  const file = path.join(dashDir(), FILE);
  const st = await fs.stat(file).catch(() => null);
  if (!st) {
    Object.assign(tail, { file, offset: 0, partial: "", events: [] });
    return [];
  }
  if (tail.file !== file || st.size < tail.offset) Object.assign(tail, { file, offset: 0, partial: "", events: [] });
  if (st.size > tail.offset) {
    const fh = await fs.open(file, "r");
    try {
      const buf = Buffer.alloc(st.size - tail.offset);
      await fh.read(buf, 0, buf.length, tail.offset);
      tail.offset = st.size;
      const text = tail.partial + buf.toString("utf8");
      const cut = text.lastIndexOf("\n") + 1;
      tail.partial = text.slice(cut);
      tail.events.push(...parseLines(text.slice(0, cut)));
      if (tail.events.length > KEEP) tail.events.splice(0, tail.events.length - KEEP);
    } finally {
      await fh.close();
    }
  }
  return tail.events;
}

export async function appendEvent(e: Omit<FelixEvent, "ts">) {
  await fs.mkdir(dashDir(), { recursive: true });
  await fs.appendFile(path.join(dashDir(), FILE), JSON.stringify({ ts: new Date().toISOString(), ...e }) + "\n", { mode: 0o600 });
}

interface Run {
  task: Task;
  sub: Subagent;
  session?: string;
  agentId?: string;
  /** Background runs end at SubagentStop; foreground ones at the Agent tool result, which has the real duration. */
  bg: boolean;
  start: number;
  steps: ActivityEntry[];
}

export interface Derived {
  tasks: Task[];
  subagents: Subagent[];
  activity: Record<string, ActivityEntry[]>;
  stats: Stats;
  lastEvent?: string;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** Tasks, subagents, activity and today's stats from the event log. Pure, so tests can pass a fixed `now`. */
export function derive(events: FelixEvent[], now = new Date()): Derived {
  const runs = new Map<string, Run>();
  const byAgent = new Map<string, Run>();
  let approvals = 0;
  const step = (r: Run, ts: string, text: string) => r.steps.push({ id: `${r.task.id}-${r.steps.length}`, taskId: r.task.id, time: ts, text });
  const end = (r: Run | undefined, ts: string, status: "done" | "failed", ms?: number) => {
    if (!r || r.task.status === "done" || r.task.status === "failed") return;
    const endAt = Date.parse(ts);
    r.task.status = r.sub.status = status;
    r.task.finishedAt = r.sub.endedAt = ts;
    r.task.elapsedSec = Math.round((ms ?? endAt - r.start) / 1000);
    step(r, ts, status === "done" ? "Finished" : "Failed");
  };
  const link = (r: Run, agentId?: string) => {
    if (!agentId || r.agentId) return;
    r.agentId = agentId;
    byAgent.set(agentId, r);
  };

  for (const e of events) {
    if (e.event === "subagent_started" && e.id && !runs.has(e.id)) {
      const name = e.agent || "subagent";
      const task = e.task || "Working";
      const r: Run = {
        task: { id: e.id, name: task, agent: name, status: "running", topic: task },
        sub: { id: e.id, name, task, status: "running", startedAt: e.ts },
        session: e.session, bg: !!e.background, start: Date.parse(e.ts), steps: [],
      };
      runs.set(e.id, r);
      step(r, e.ts, `Started: ${task}`);
    } else if (e.event === "subagent_linked" && e.agent_id && !byAgent.has(e.agent_id)) {
      // SubagentStart has no tool_use_id; pair it with the oldest unpaired run of that agent in the same session.
      // shortcut: two parallel runs of the same agent type may swap steps; upgrade if hooks ever carry tool_use_id here.
      const r = [...runs.values()].find((x) => !x.agentId && x.task.agent === e.agent && x.session === e.session && x.task.status === "running");
      if (r) link(r, e.agent_id);
    } else if (e.event === "step" && e.agent_id) {
      const r = byAgent.get(e.agent_id);
      if (r && r.task.status === "running") step(r, e.ts, e.text || e.tool || "Step");
    } else if (e.event === "subagent_backgrounded" && e.id) {
      const r = runs.get(e.id);
      if (r) {
        r.bg = true;
        link(r, e.agent_id);
      }
    } else if (e.event === "subagent_finished" && e.id) {
      const r = runs.get(e.id);
      if (r) link(r, e.agent_id);
      end(r, e.ts, e.status === "failed" ? "failed" : "done", e.duration_ms);
    } else if (e.event === "subagent_stopped" && e.agent_id) {
      const r = byAgent.get(e.agent_id);
      if (r?.bg) end(r, e.ts, "done");
    } else if (e.event === "session_ended" && e.session) {
      for (const r of runs.values()) if (r.session === e.session) end(r, e.ts, "failed");
    } else if (e.event === "approval_decided" && e.id) {
      if (sameDay(new Date(e.ts), now)) approvals++;
    }
  }

  const all = [...runs.values()];
  for (const r of all) if (r.task.status === "running") r.task.elapsedSec = Math.round((now.getTime() - r.start) / 1000);
  const tasks = all.map((r) => r.task).reverse(); // newest first
  const running = all.filter((r) => r.sub.status === "running").map((r) => r.sub).reverse();
  const finished = all.filter((r) => r.sub.status !== "running").sort((a, b) => Date.parse(b.sub.endedAt!) - Date.parse(a.sub.endedAt!)).map((r) => r.sub);
  const doneToday = all.filter((r) => r.task.status === "done" && sameDay(new Date(r.task.finishedAt!), now));
  return {
    tasks,
    subagents: [...running, ...finished.slice(0, Math.max(0, 4 - running.length))],
    activity: Object.fromEntries(all.map((r) => [r.task.id, r.steps])),
    stats: {
      tasksDone: doneToday.length,
      approvals,
      // Estimate: minutes of agent work done today. Shown as "Saved, est."
      minutesSaved: Math.round(doneToday.reduce((s, r) => s + (r.task.elapsedSec ?? 0), 0) / 60),
    },
    lastEvent: events.at(-1)?.ts,
  };
}

export async function derived(now = new Date()) {
  return derive(await readEvents(), now);
}
