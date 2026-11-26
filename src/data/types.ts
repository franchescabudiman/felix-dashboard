/** Shared shapes for every panel. Mock and real sources both return these. */

export interface CalendarItem {
  id: string;
  title: string;
  /** ISO string. */
  start: string;
  /** True for the soonest upcoming item (shown in plum). */
  isNext: boolean;
}

export interface Approval {
  id: string;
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
}
export type NewSchedule = Omit<Schedule, "id">;

export type NodeKind = "me" | "person" | "project" | "memory" | "file" | "idea";
export interface KnowledgeNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Optional starting position for the layout (mock only). */
  x?: number;
  y?: number;
}
export interface KnowledgeEdge {
  from: string;
  to: string;
}
export interface KnowledgeGraph {
  noteCount: number;
  connectionCount: number;
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
}
export interface KnowledgeNote {
  id: string;
  name: string;
  typeLabel: string;
  summary: string;
  connections: number;
  files: string[];
  people: string[];
  /** ISO string. */
  updated: string;
  path?: string;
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
}

export interface Stats {
  tasksDone: number;
  approvals: number;
  minutesSaved: number;
}

export interface Conversation {
  id: string;
  title: string;
  /** ISO string. */
  updated: string;
  messages: { role: "user" | "felix"; text: string }[];
}
