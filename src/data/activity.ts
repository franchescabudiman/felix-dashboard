import { makeSource } from "./source";
import { fetchLog } from "./log";
import type { ActivityEntry } from "./types";
import { todayAt } from "@/lib/time";

export interface ActivitySource {
  forTask(taskId: string): Promise<ActivityEntry[]>;
}

const at = (h: number, m: number, s: number) => {
  const d = todayAt(h, m);
  d.setSeconds(s);
  return d.toISOString();
};

// Steps per mock task, as [hour, minute, second, text]. A task with no entry shows "No steps yet".
const STEPS: Record<string, [number, number, number, string][]> = {
  t1: [[15, 12, 4, "Read bookings.csv — 38 rows"], [15, 12, 9, "Matched 12 clients to rates"], [15, 12, 31, "Generated 12 PDF invoices"], [15, 12, 44, "Attached PDFs to drafts"], [15, 13, 2, "Paused for approval"]],
  t2: [[15, 8, 10, "Searched 14 sources"], [15, 9, 42, "Read 6 roadmap decks"], [15, 11, 20, "Built comparison table"]],
  t3: [[15, 1, 15, "Reproduced the form bug"], [15, 4, 3, "Found missing date check"], [15, 7, 38, "Patched validation"], [15, 10, 55, "Running tests"]],
  t4: [[14, 40, 12, "Drafted 2 replies"], [14, 41, 3, "Waiting on you to confirm tone"]],
  t5: [[14, 56, 20, "Read YUMA hours from calendar"], [14, 57, 41, "Wrote 6 rows to the sheet"], [14, 58, 2, "Done"]],
  t6: [[13, 35, 8, "Checked 3 restaurants"], [13, 38, 50, "Booked 7:30 PM for two"], [13, 40, 1, "Sent confirmation to your inbox"]],
  t7: [[12, 3, 5, "Opened supplier site"], [12, 4, 30, "Blocked: site needs a login"], [12, 5, 0, "Failed. Retry or give access"]],
  t10: [[9, 10, 4, "Pulled last week's bookings"], [9, 11, 20, "Summed income and fees"], [9, 12, 7, "Wrote the P&L summary"]],
  t11: [[23, 2, 10, "Scanned memory notes"], [23, 3, 31, "Fixed 2 broken links"], [23, 4, 0, "Done"]],
};

const mock: ActivitySource = {
  async forTask(taskId) {
    return (STEPS[taskId] ?? []).map(([h, m, s, text], i) => ({ id: `${taskId}-${i}`, taskId, time: at(h, m, s), text }));
  },
};

const real: ActivitySource = {
  async forTask(taskId) {
    return (await fetchLog()).activity[taskId] ?? [];
  },
};

const cloud: ActivitySource = {
  async forTask(taskId) {
    return (await fetchLog("/api/cloud")).activity[taskId] ?? [];
  },
};

export const activity = makeSource<ActivitySource>("activity", { mock, real, cloud });
