/**
 * Pure parsers shared by the Mac server (src/server) and the cloud worker (src/cloud). No Node APIs here:
 * the worker bundle is built with platform "browser" and fails if anything below imports node:*.
 */
import ICAL from "ical.js";
import { categoryOf } from "../data/kg-category.ts";
import type { Approval, CalendarItem, Progress, KnowledgeGraph, Stats, Subagent, Task, ActivityEntry, Usage, UsageLimit } from "../data/types.ts";
import { parseSchedule, type ScheduleEntry } from "../data/schedule-spec.ts";

/** Plain-English error carrying an HTTP status for the route to return. */
export const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });

/**
 * Paths Felix's own settings deny (Read(./.env), Read(./.env.*), swify/.secrets/**, swify/exports/**), checked on the
 * path relative to Felix's real folder. Any .env or .env.* name anywhere, and any .secrets or exports folder, is refused.
 */
export const denied = (rel: string) => rel.split(/[\\/]/).some((seg) => /^\.env(\..*)?$/.test(seg) || seg === ".secrets" || seg === "exports");

/**
 * The path check every reader shares (Mac: felixFile/readFelix in src/server/felix-dir.ts; cloud: src/cloud/worker.ts).
 * `rel` must be a plain relative path with "/" only (no "", "." or ".." parts), not denied, and pass `allow`.
 * shortcut: GitHub serves a symlink's target, so cloud reads trust that the repo never commits secrets (.env and
 * swify/.secrets are gitignored); check each file's type through the contents API if secrets ever live in the repo.
 */
export const safeRel = (rel: string, allow: { test(rel: string): boolean }) =>
  !!rel && !rel.includes("\\") && !rel.startsWith("/") && !rel.split("/").some((s) => s === ".." || s === "." || s === "") && !denied(rel) && allow.test(rel);
/** The note view: .md files under memory/ or swify/memory/. */
export const NOTE_PATH = /^(swify\/)?memory\/.+\.md$/;
/**
 * An approval's details_path: .md files under memory/, outputs/, routines/ or drafts/, in Felix's folder or swify/.
 * Every details_path in Felix's and Swify's blockers.md must pass (test/approvals.test.ts checks the real files).
 */
export const DETAILS_PATH = /^(swify\/)?(memory|outputs|routines|drafts)\/.+\.md$/;

// ---- Approval blocks (memory/blockers.md, swify/memory/blockers.md) ----
/** Blocker files holding ```approval blocks (format: felix/CLAUDE.md, Escalation). Felix's file may be edited here; Swify's never is. */
export const BLOCKER_FILES = { felix: "memory/blockers.md", swify: "swify/memory/blockers.md" } as const;
export type Origin = keyof typeof BLOCKER_FILES;
export type Decision = "approved" | "rejected";
export type RealApproval = Approval & { origin: Origin };

const CLOSE = /^[ \t]*```[ \t]*\r?$/;
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** One YAML scalar: "double" or 'single' quoted, or plain with an optional trailing "  # comment". */
function scalar(raw: string): string {
  const v = raw.trim();
  const dq = v.match(/^"(?:[^"\\]|\\.)*"/);
  if (dq) {
    try {
      return JSON.parse(dq[0]);
    } catch {
      return dq[0].slice(1, -1);
    }
  }
  const sq = v.match(/^'((?:[^']|'')*)'/);
  if (sq) return sq[1].replace(/''/g, "'");
  return v.replace(/\s+#.*$/, "").trim();
}

/** One answer an approval offers, from its `options:` list (e.g. "  - A: Research another route"). */
export interface Option { key: string; label: string }
export interface Block { fields: Record<string, string>; options: Option[]; start: number; end: number }

/** Every closed ```approval block (or ```manual, see toManual), with its line range. Keys keep their first value. */
export function parseBlocks(text: string, fence: "approval" | "manual" | "turn" = "approval"): Block[] {
  const OPEN = new RegExp(`^[ \\t]*\`\`\`${fence}[ \\t]*\\r?$`);
  const lines = text.split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!OPEN.test(lines[i])) continue;
    const fields: Record<string, string> = {};
    const options: Option[] = [];
    let key = "";
    let j = i + 1;
    for (; j < lines.length && !CLOSE.test(lines[j]); j++) {
      const line = lines[j].replace(/\r$/, "");
      const opt = key === "options" && line.match(/^\s*-\s*([A-Za-z0-9]{1,3})\s*:\s*(.*)$/);
      if (opt) {
        if (!options.some((o) => o.key === opt[1])) options.push({ key: opt[1], label: scalar(opt[2]) || opt[1] });
        continue;
      }
      const m = line.match(/^\s*([a-z_]+):(.*)$/);
      if (!m) continue;
      key = m[1];
      if (!(m[1] in fields)) fields[m[1]] = scalar(m[2]);
    }
    if (j >= lines.length) break; // unclosed block: not an approval yet
    out.push({ fields, options, start: i, end: j });
    i = j;
  }
  return out;
}

/**
 * An approval with options needs one of them to be approved; one without options takes none. Returns the checked
 * choice (or undefined). Shared by the Mac and the cloud so both refuse the same things.
 */
export function checkChoice(options: Option[], decision: Decision, choice: unknown): string | undefined {
  if (decision === "rejected" || !options.length) {
    if (choice !== undefined && choice !== null && choice !== "") throw httpError(400, decision === "rejected" ? "A rejection takes no option." : "This approval has no options to pick from.");
    return undefined;
  }
  if (typeof choice !== "string" || !options.some((o) => o.key === choice)) throw httpError(400, `Pick one of the options: ${options.map((o) => o.key).join(", ")}.`);
  return choice;
}

/** What Felix is told (and what the dashboard's commit says): "Approved <id>", "Approved <id> (Swify, choice A)", … */
export function decisionText(id: string, decision: Decision, origin: Origin, choice?: string) {
  const tags = [origin === "swify" && "Swify", choice && `choice ${choice}`].filter(Boolean).join(", ");
  return `${decision === "approved" ? "Approved" : "Rejected"} ${id}${tags ? ` (${tags})` : ""}`;
}

/**
 * Returns `text` with only the `status:` value of approval `id` changed from pending to `decision` and, when a choice is
 * given, a `choice:` line set in that same block (replaced if present, else added right after `status:`).
 * Every other byte stays as it was. Refuses unknown, duplicated and non-pending ids, and choices the block does not offer.
 */
export function setStatus(text: string, id: string, decision: Decision, choice?: string): string {
  const hits = parseBlocks(text).filter((b) => b.fields.id === id);
  if (hits.length === 0) throw httpError(404, `No approval with id ${id}.`);
  if (hits.length > 1) throw httpError(409, `The id ${id} appears more than once, so nothing was changed. Ask Felix to fix blockers.md.`);
  const b = hits[0];
  if (b.fields.status !== "pending") throw httpError(409, `${id} is already ${b.fields.status || "missing a status"}, not pending.`);
  const picked = checkChoice(b.options, decision, choice);
  const lines = text.split("\n");
  const k = lines.findIndex((l, n) => n > b.start && n < b.end && /^\s*status:/.test(l));
  lines[k] = lines[k].replace(/^(\s*status:\s*)(["']?)pending\2/, `$1$2${decision}$2`);
  if (picked) {
    const c = lines.findIndex((l, n) => n > b.start && n < b.end && /^\s*choice:/.test(l));
    const eol = lines[k].endsWith("\r") ? "\r" : "";
    if (c >= 0) lines[c] = lines[c].replace(/^(\s*choice:).*?(\r?)$/, `$1 ${picked}$2`);
    else lines.splice(k + 1, 0, `${lines[k].match(/^\s*/)![0]}choice: ${picked}${eol}`);
  }
  return lines.join("\n");
}

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export function toApproval(f: Record<string, string>, origin: Origin, options: Option[] = []): RealApproval {
  const amount = Number(f.amount) || 0;
  const money = amount ? usd(amount) : "";
  const title = f.title || f.id;
  const created = /^\d{4}-\d{2}-\d{2}/.test(f.created ?? "") && !Number.isNaN(Date.parse(f.created)) ? new Date(f.created).toISOString() : "";
  const tell = origin === "swify" ? `Approved ${f.id} (Swify)", and Felix passes it to Swify Manager.` : `Approved ${f.id}".`;
  return {
    id: f.id,
    origin,
    title,
    project: f.project || origin,
    summary: [money, f.drafted_by && `drafted by ${f.drafted_by}`].filter(Boolean).join(" · "),
    details: [f.summary, money && `${money} total`].filter(Boolean).join(" · "),
    amount: amount || undefined,
    currency: amount ? "USD" : undefined,
    draftedBy: f.drafted_by || "felix",
    created,
    status: f.status === "approved" || f.status === "rejected" ? f.status : "pending",
    action: `${(f.summary || title).replace(/[.!?]*$/, ".")}${money ? ` Amount: ${money}.` : ""} Tells Felix "${tell}`,
    detailsPath: f.details_path || undefined,
    ...(options.length ? { options, recommended: options.some((o) => o.key === f.recommended) ? f.recommended : undefined } : {}),
  };
}


/**
 * Manual work: a ```manual block in Felix's memory/blockers.md, written by cloud Felix for work only the Mac can do.
 *   id, title, summary, handoff (outputs/handoffs/<file>.md), created, status (waiting / picked-up / done / blocked)
 * FELIX local sets the status. The dashboard never writes these blocks.
 */
export interface ManualItem { id: string; title: string; summary: string; handoff: string; created: string; status: "waiting" | "picked-up" | "done" | "blocked" }
/** The generated workflow list (scripts/build-workflows.py in Felix's repo). */
export const WORKFLOWS_FILE = "outputs/dashboard/workflows.json";
export const HANDOFF_RE = /^(swify\/)?outputs\/handoffs\/[A-Za-z0-9._-]{1,120}\.md$/;
const MANUAL_STATUS = ["waiting", "picked-up", "done", "blocked"] as const;

/** Valid manual blocks only (id, a handoff file under outputs/handoffs/ or swify/outputs/handoffs/, a known status); `invalid` counts the rest. */
export function toManual(text: string): { items: ManualItem[]; invalid: number } {
  const items: ManualItem[] = [];
  let invalid = 0;
  for (const { fields: f } of parseBlocks(text, "manual")) {
    const status = MANUAL_STATUS.find((x) => x === f.status);
    if (!ID_RE.test(f.id ?? "") || !HANDOFF_RE.test(f.handoff ?? "") || !status) invalid++;
    else items.push({ id: f.id, title: f.title || f.id, summary: f.summary || "", handoff: f.handoff, created: f.created || "", status });
  }
  return { items, invalid };
}

// ---- Calendar ----
/** Next `limit` events that have not ended yet, soonest first. Handles time zones, all-day events, repeats, EXDATE and moved or cancelled repeats. */
export function upcoming(text: string, now = new Date(), limit = 3, horizonDays = 60): CalendarItem[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);
  const horizon = now.getTime() + horizonDays * 86_400_000;
  const vevents = root.getAllSubcomponents("vevent");
  const exceptions = vevents.filter((v) => v.hasProperty("recurrence-id"));
  const out: (CalendarItem & { t: number })[] = [];
  const cancelled = (c: ICAL.Component) => String(c.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";

  for (const v of vevents) {
    if (v.hasProperty("recurrence-id") || cancelled(v)) continue;
    const ev = new ICAL.Event(v);
    if (!ev.startDate) continue;
    for (const x of exceptions) if (x.getFirstPropertyValue("uid") === ev.uid) ev.relateException(x);
    const add = (start: ICAL.Time, end: ICAL.Time | null, item: ICAL.Event) => {
      if (cancelled(item.component)) return;
      const s = start.toJSDate().getTime();
      const e = end ? end.toJSDate().getTime() : s + (start.isDate ? 86_400_000 : 0);
      if (e > now.getTime() && s < horizon) {
        out.push({ id: `${ev.uid}-${s}`, title: item.summary || "Busy", start: new Date(s).toISOString(), isNext: false, allDay: start.isDate || undefined, t: s });
      }
    };
    if (!ev.isRecurring()) {
      add(ev.startDate, ev.endDate, ev);
      continue;
    }
    const it = ev.iterator();
    let found = 0;
    for (let i = 0, occ; i < 2000 && found < limit && (occ = it.next()); i++) {
      if (occ.toJSDate().getTime() > horizon) break;
      const d = ev.getOccurrenceDetails(occ);
      const before = out.length;
      add(d.startDate, d.endDate, d.item);
      found += out.length - before;
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out.slice(0, limit).map(({ t: _t, ...c }, i) => ({ ...c, isNext: i === 0 }));
}


// ---- Knowledge graph ----
/* Shape of outputs/knowledge-graph/graph.json, written by felix/scripts/build-graph.py (single source of truth). */
interface RawNode {
  id: string; title: string; kind: string; group?: string; snippet: string; path: string; updated: string;
  missing?: boolean; virt?: string; dupOf: number;
}
export interface Raw { nodes: RawNode[]; edges: [number, number][]; groups: { label: string; color: string }[] }

const short = (t: string) => (t.length > 30 ? t.slice(0, 29).trimEnd() + "…" : t);

/** graph.json -> the Knowledge page's graph. Virtual hub nodes (buckets, roots), merged copies and link targets with no file are not notes. */
export function toGraph(raw: Raw): KnowledgeGraph {
  const keep = raw.nodes.map((n) => !n.virt && !n.missing && n.dupOf < 0);
  const nodes = raw.nodes.flatMap((n, i) =>
    keep[i]
      ? [{
          id: n.id, label: short(n.title), title: n.title, kind: n.kind, category: categoryOf(n.kind), group: n.group,
          // The snippet starts with the title; drop it.
          summary: n.snippet.startsWith(n.title) ? n.snippet.slice(n.title.length).trim() : n.snippet,
          path: n.path || undefined, updated: n.updated || undefined, isMe: n.id === "me", isProject: n.kind === "project",
        }]
      : [],
  );
  const edges = raw.edges.filter(([a, b]) => keep[a] && keep[b]).map(([a, b]) => [raw.nodes[a].id, raw.nodes[b].id] as [string, string]);
  return { noteCount: nodes.length, connectionCount: edges.length, nodes, edges, groups: raw.groups };
}

// ---- Usage snapshot ----
export interface Snapshot { ts: string; five_hour?: { used_percentage: number; resets_at?: number }; seven_day?: { used_percentage: number; resets_at?: number } }

const STALE_MS = 15 * 60_000;
const WINDOW_S = { five_hour: 5 * 3600, seven_day: 7 * 86400 };

export function fromSnapshot(s: Snapshot, now = Date.now()): Usage {
  let estimated = now - Date.parse(s.ts) > STALE_MS;
  const limit = (key: keyof typeof WINDOW_S, label: string): UsageLimit => {
    const w = s[key];
    if (!w) {
      estimated = true;
      return { label, percent: 0, resetsAt: "" };
    }
    let reset = (w.resets_at ?? 0) * 1000;
    let percent = Math.max(0, Math.min(100, w.used_percentage));
    if (reset && reset <= now) {
      // The window has reset since the snapshot. The weekly reset repeats on a fixed cycle; usage since then is unknown.
      estimated = true;
      percent = 0;
      while (reset <= now) reset += WINDOW_S[key] * 1000;
      if (key === "five_hour") reset = 0;
    }
    return { label, percent, resetsAt: reset ? new Date(reset).toISOString() : "" };
  };
  return { plan: "", fiveHour: limit("five_hour", "5-hour limit"), weekly: limit("seven_day", "Weekly · all models"), estimated, asOf: s.ts };
}


// ---- Hook event log ----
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


// ---- Schedules ----
export const toSchedule = (e: ScheduleEntry) => ({ id: e.id, name: e.name, task: e.prompt, schedule: e.schedule, when: parseSchedule(e.schedule).when });

/** A turn's status file (see Progress), or null when it is missing or not valid: a bad file just shows as "no status yet". */
export function parseProgress(text: string | null): Progress | null {
  try {
    const j = JSON.parse(text ?? "");
    if (!["started", "working", "done", "error"].includes(j.state) || !Number.isFinite(Date.parse(j.at))) return null;
    return { state: j.state, step: typeof j.step === "string" ? j.step.replace(/\s+/g, " ").trim().slice(0, 120) : "", at: j.at };
  } catch {
    return null;
  }
}
