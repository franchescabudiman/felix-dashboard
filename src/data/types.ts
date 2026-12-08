/** Shared shapes for every panel. Mock and real sources both return these. */

export interface CalendarItem {
  id: string;
  title: string;
  /** ISO string. */
  start: string;
  /** True for the soonest upcoming item (shown in plum). */
  isNext: boolean;
  allDay?: boolean;
}

export interface Approval {
  id: string;
  /** Whose blockers file it is in (live data): Swify's file is never written. */
  origin?: "felix" | "swify";
  title: string;
  project: string;
  /** One line shown on the Home card, e.g. "$3,480 total". */
  summary: string;
  /** Fuller line for the Agent page banner. */
  details: string;
  amount?: number;
  currency?: string;
  draftedBy: string;
  /** ISO string. */
  created: string;
  status: "pending" | "approved" | "rejected";
  /** What exactly will happen when approved (shown before confirm). */
  action: string;
  detailsPath?: string;
  /** The answers to pick from (approving means picking one); `recommended` is Felix's pick. */
  options?: { key: string; label: string }[];
  recommended?: string;
  /** What the Review view shows. */
  review?: { recipients: string[]; drafts: string[]; attachments: string[]; recommendation: string };
  /** Live only: Felix was told and is still working on it. */
  sending?: boolean;
  /** Live only: telling Felix failed; "Tell Felix again" resends `decision`. */
  unsent?: { decision: "approved" | "rejected"; error: string };
  /** Cloud only: the decision is saved in Felix's repo; `pickedUp` once Felix has acted on it. */
  saved?: { decision: "approved" | "rejected"; at: string; pickedUp: boolean };
}

/** Manual work plus, on the Mac, when GitHub was last checked for new items (and why it failed, if it did). */
export interface ManualList { items: ManualWork[]; checked?: { at: string; error?: string } }

/** Work only the Mac can do: a ```manual block in Felix's blockers.md (see src/server/parse.ts, toManual). */
export interface ManualWork {
  id: string;
  title: string;
  summary: string;
  /** outputs/handoffs/<file>.md (or swify/outputs/handoffs/ for Swify work): the steps for FELIX local. */
  handoff: string;
  created: string;
  status: "waiting" | "picked-up" | "done" | "blocked";
  /** Mac only, what this Mac told Felix: sending, sent (run ended with no error), or why it failed. */
  sending?: boolean;
  sent?: boolean;
  unsent?: string;
}

export type SubagentStatus = "running" | "waiting" | "done" | "failed";
export interface Subagent {
  id: string;
  name: string;
  task: string;
  status: SubagentStatus;
  /** ISO string. */
  startedAt: string;
  /** ISO string, set when finished. */
  endedAt?: string;
}

export type TaskStatus = "running" | "queued" | "waiting" | "done" | "failed";
export interface Task {
  id: string;
  name: string;
  agent: string;
  status: TaskStatus;
  step?: { current: number; total: number };
  /** 0..1 bar fill when there is no step count. */
  progress?: number;
  /** Short subject shown in the Activity title. */
  topic?: string;
  elapsedSec?: number;
  /** ISO string for done/failed. */
  finishedAt?: string;
}

export interface ActivityEntry {
  id: string;
  taskId: string;
  /** ISO string. */
  time: string;
  text: string;
}

export interface Schedule {
  id: string;
  name: string;
  /** Human text, e.g. "Daily · 7:00 AM". */
  when: string;
  task: string;
  /** Spec from schedules.json, e.g. "weekly mon 08:00" (see schedule-spec.ts). */
  schedule?: string;
}
export interface NewSchedule { name: string; task: string; schedule: string }

export const CATEGORIES = ["People", "Projects & businesses", "Memory", "Files & sources", "Ideas & research"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface KnowledgeNode {
  id: string;
  /** Short name drawn on the graph. */
  label: string;
  /** Full note title. */
  title: string;
  /** Note type from the frontmatter, e.g. "decision". */
  kind: string;
  category: Category;
  /** Project the note belongs to, in the KG's own naming. */
  group?: string;
  summary: string;
  /** Markdown file inside the Felix folder. Missing for mock notes. */
  path?: string;
  /** ISO date or datetime. */
  updated?: string;
  isMe?: boolean;
  isProject?: boolean;
}
export interface KnowledgeGraph {
  noteCount: number;
  connectionCount: number;
  nodes: KnowledgeNode[];
  edges: [string, string][];
  /** Project colours, as the felix-kg viewer shows them. */
  groups: { label: string; color: string }[];
}
export interface NoteView {
  markdown: string;
  /** Absolute path, for the Obsidian link on a Mac. */
  absPath?: string;
}

export interface UsageLimit {
  label: string;
  /** 0..100 */
  percent: number;
  /** ISO string. */
  resetsAt: string;
}
export interface Usage {
  plan: string;
  fiveHour: UsageLimit;
  weekly: UsageLimit;
  /** True when numbers are estimates rather than read from Claude Code. */
  estimated: boolean;
  /** ISO time the numbers were read, for the real source. */
  asOf?: string;
}

export interface Stats {
  tasksDone: number;
  approvals: number;
  minutesSaved: number;
}

/**
 * A lane is a Claude session working one area. Every thread belongs to one: "felix" (the main cloud lane, the default),
 * "swify" (Swify Manager), "local" (FELIX local, on the Mac) or "routine" (loop and routine reports).
 */
export const LANES = ["felix", "swify", "local", "routine"] as const;
export type Lane = (typeof LANES)[number];
export const LANE_LABEL: Record<Lane, string> = { felix: "Felix", swify: "Swify", local: "FELIX local", routine: "Routines" };
/** Lanes you can start a new thread in. */
export const NEW_LANES: Lane[] = ["felix", "swify", "local"];
/** Anything unknown or missing (older turns) is the main lane. */
export const laneOf = (v: unknown): Lane => (LANES as readonly unknown[]).includes(v) ? (v as Lane) : "felix";

/** What Felix says it is doing on one turn: memory/inbox/status/<turn id>.json, written by scripts/inbox_status.py in Felix's repo. */
export interface Progress {
  state: "started" | "working" | "done" | "error";
  /** One short line, e.g. "Reading memory". May be empty. */
  step: string;
  /** ISO time of this update. */
  at: string;
}

export interface Conversation {
  id: string;
  title: string;
  /** Older saved conversations have none: they are Felix's. */
  lane?: Lane;
  /** "waiting": the last message has no answer yet. */
  status?: "waiting" | "answered";
  /** ISO string. */
  updated: string;
  /** Cloud: the number of the last turn when it has no reply yet, so the page can follow its progress. */
  waitingTurn?: number;
  /** `href`: the cloud Felix session that is answering this message (cloud mode). */
  messages: { role: "user" | "felix"; text: string; href?: string; linkText?: string }[];
}

/** What a workflow is made of: a plain script, a Claude agent, or a script that hands over to the model when it finds something. */
export type WorkflowKind = "script" | "agent" | "script-then-model";
/** What starts it: a Claude Code hook, a schedule, a loop, by hand, or (a library) another script. */
export type WorkflowTrigger = "hook" | "cron" | "loop" | "manual" | "library";
export interface Workflow {
  id: string;
  name: string;
  /** Path in Felix's repo. */
  path: string;
  source: "felix" | "swify" | "rhino" | "routine" | "schedule";
  kind: WorkflowKind;
  trigger: WorkflowTrigger;
  /** The hook events, the cadence or the schedule. */
  detail: string;
  /** First line of the script's docstring, or the routine's purpose. */
  does: string;
  /** null: nothing says (a script run by hand). */
  enabled: boolean | null;
  /** ISO date or date-time, only when a file shows it. */
  lastRun?: string | null;
  nextRun?: string | null;
}
/** `errors` names each source that could not be read; `items` still holds all the others. */
export interface WorkflowList { items: Workflow[]; errors: { source: string; message: string }[]; generated?: string }
