import { emit, makeSource, notWired } from "./source";
import type { Task } from "./types";
import { todayAt } from "@/lib/time";

export interface TasksSource {
  list(): Promise<Task[]>;
  /** Phase 3: sends Felix "Retry {id}". */
  retry(id: string): Promise<void>;
}

const mockTasks = (): Task[] => [
  { id: "t1", name: "Draft Swify December invoices", agent: "bookkeeper", status: "running", step: { current: 4, total: 6 }, elapsedSec: 540 },
  { id: "t2", name: "Compare AI chip roadmaps", agent: "researcher", status: "running", step: { current: 2, total: 5 }, elapsedSec: 240 },
  { id: "t3", name: "Fix booking form validation", agent: "coder", status: "running", step: { current: 3, total: 4 }, elapsedSec: 720 },
  { id: "t4", name: "Reply to 2 client emails", agent: "inbox-triage", status: "waiting" },
  { id: "t5", name: "Log YUMA hours to sheet", agent: "bookkeeper", status: "done", finishedAt: todayAt(14, 58).toISOString() },
  { id: "t6", name: "Book dinner for Saturday, 7:30 PM", agent: "concierge", status: "done", finishedAt: todayAt(13, 40).toISOString() },
  { id: "t7", name: "Scrape supplier prices", agent: "researcher", status: "failed" },
  { id: "t8", name: "Summarise weekly inbox", agent: "inbox-triage", status: "queued" },
  { id: "t9", name: "Refresh Swify analytics", agent: "analyst", status: "queued" },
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

const real: TasksSource = { list: notWired("tasks.list"), retry: notWired("tasks.retry") };

export const tasks = makeSource<TasksSource>({ mock, real });
