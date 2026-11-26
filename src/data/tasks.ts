import { emit, makeSource, modelAlias, postJson } from "./source";
import { fetchLog } from "./log";
import type { Task } from "./types";
import { todayAt } from "@/lib/time";

export interface TasksSource {
  list(): Promise<Task[]>;
  /** Tells Felix to run the failed task again. */
  retry(id: string): Promise<void>;
}

// Agents are Felix's real team (see felix/CLAUDE.md): researcher, analyst, writer, ops, builder, reviewer, grok-runner, swify-manager.
const day = (d: number, h: number, m: number) => {
  const x = todayAt(h, m);
  x.setDate(x.getDate() - d);
  return x.toISOString();
};
const mockTasks = (): Task[] => [
  { id: "t1", name: "Draft Swify December invoices", agent: "swify-manager", status: "running", step: { current: 4, total: 6 }, topic: "invoices", elapsedSec: 540 },
  { id: "t2", name: "Compare AI chip roadmaps", agent: "researcher", status: "running", progress: 0.4, elapsedSec: 240 },
  { id: "t3", name: "Fix booking form validation", agent: "builder", status: "running", progress: 0.75, elapsedSec: 720 },
  { id: "t4", name: "Reply to 2 client emails", agent: "writer", status: "waiting" },
  { id: "t5", name: "Log YUMA hours to sheet", agent: "ops", status: "done", finishedAt: day(0, 14, 58) },
  { id: "t6", name: "Book dinner for Saturday, 7:30 PM", agent: "ops", status: "done", finishedAt: day(0, 13, 40) },
  { id: "t7", name: "Scrape supplier prices", agent: "researcher", status: "failed", finishedAt: day(0, 12, 5) },
  { id: "t8", name: "Review December invoice drafts", agent: "reviewer", status: "queued" },
  { id: "t9", name: "Reformat meeting notes", agent: "grok-runner", status: "queued" },
  { id: "t10", name: "Weekly P&L summary", agent: "analyst", status: "done", finishedAt: day(1, 9, 12) },
  { id: "t11", name: "Tidy memory notes", agent: "ops", status: "done", finishedAt: day(2, 23, 4) },
];

let live = mockTasks();

const mock: TasksSource = {
  async list() {
    return live;
  },
  async retry(id) {
    live = live.map((t) => (t.id === id ? { ...t, status: "queued" } : t));
    emit("tasks");
  },
};

const real: TasksSource = {
  async list() {
    return (await fetchLog()).tasks;
  },
  async retry(id) {
    await postJson("/api/tasks/retry", { id, model: modelAlias() });
    emit("conversations");
  },
};

// The event log as of Felix's last backup. Retry starts Claude Code, which only the Mac's server can do.
const cloud: TasksSource = {
  async list() {
    return (await fetchLog("/api/cloud")).tasks;
  },
  async retry() {
    throw new Error("Retry works when Felix runs on this Mac. In the cloud, ask Felix in a message.");
  },
};

export const tasks = makeSource<TasksSource>("tasks", { mock, real, cloud });
