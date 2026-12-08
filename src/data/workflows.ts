import { getJson, makeSource } from "./source";
import { nextRun, parseSchedule } from "./schedule-spec";
import type { Schedule, Workflow, WorkflowList } from "./types";

export interface WorkflowsSource {
  /** Scripts and routines (outputs/dashboard/workflows.json, written by scripts/build-workflows.py) plus the live schedules. */
  list(): Promise<WorkflowList>;
}

const asWorkflow = (s: Schedule): Workflow => {
  let next: string | null = null;
  try {
    next = s.schedule ? nextRun(parseSchedule(s.schedule).intervals)?.toISOString() ?? null : null;
  } catch {
    /* a bad spec just has no next run */
  }
  return { id: `schedule:${s.id}`, name: s.name, path: "schedules.json", source: "schedule", kind: "agent", trigger: "cron", detail: s.when, does: s.task, enabled: true, nextRun: next };
};

/** Each source is read on its own, so one failing is named and the rest still shows. */
async function merge(file: () => Promise<WorkflowList>, scheds: () => Promise<Schedule[]>): Promise<WorkflowList> {
  const [f, s] = await Promise.allSettled([file(), scheds()]);
  const errors: WorkflowList["errors"] = [];
  const items: Workflow[] = [];
  if (f.status === "fulfilled") {
    errors.push(...f.value.errors);
    items.push(...f.value.items.filter((w) => w.source !== "schedule")); // the live schedules below replace the file's copy
  } else errors.push({ source: "workflows.json", message: f.reason.message });
  if (s.status === "fulfilled") items.push(...s.value.map(asWorkflow));
  else errors.push({ source: "schedules.json", message: s.reason.message });
  return { items, errors, generated: f.status === "fulfilled" ? f.value.generated : undefined };
}

const iso = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const demo: Workflow[] = [
  { id: "d1", name: "backup.sh", path: "scripts/backup.sh", source: "felix", kind: "script", trigger: "hook", detail: "Stop, SessionEnd", does: "Commit all changes and push to the private GitHub repo.", enabled: true, lastRun: iso(12) },
  { id: "d2", name: "digest.py", path: "scripts/digest.py", source: "felix", kind: "script-then-model", trigger: "cron", detail: "every morning", does: "Daily digest from memory, no model.", enabled: true, lastRun: iso(60 * 20) },
  { id: "d3", name: "finance-loop", path: "swify/routines/finance-loop.md", source: "swify", kind: "script-then-model", trigger: "loop", detail: "daily at 6:07 AM", does: "Know what Swify costs and when it breaks even.", enabled: true, lastRun: iso(60 * 30) },
  { id: "d4", name: "recall.py", path: "scripts/recall.py", source: "felix", kind: "script", trigger: "manual", detail: "", does: "Retrieve the most relevant memory notes for a query.", enabled: null },
  { id: "d5", name: "auto-continue", path: "routines/auto-continue.md", source: "routine", kind: "agent", trigger: "manual", detail: "on demand, after a usage limit", does: "Resume paused work after a usage limit.", enabled: false },
];

const mock: WorkflowsSource = { list: async () => ({ items: demo, errors: [] }) };
const real: WorkflowsSource = { list: () => merge(() => getJson<WorkflowList>("/api/workflows"), () => getJson<Schedule[]>("/api/schedules")) };
const cloud: WorkflowsSource = { list: () => merge(() => getJson<WorkflowList>("/api/cloud/workflows"), () => getJson<Schedule[]>("/api/cloud/schedules")) };

// Shares the Scheduled panel's switch (Demo data / where Felix runs): the schedules are the live part of this list.
export const workflows = makeSource<WorkflowsSource>("schedules", { mock, real, cloud });
