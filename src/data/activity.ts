import { makeSource, notWired } from "./source";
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

const mock: ActivitySource = {
  async forTask(taskId) {
    const rows: [number, number, number, string][] = [
      [15, 12, 4, "Read bookings.csv — 38 rows"],
      [15, 12, 9, "Matched 12 clients to rates"],
      [15, 12, 31, "Generated 12 PDF invoices"],
      [15, 12, 44, "Attached PDFs to drafts"],
      [15, 13, 2, "Paused for approval"],
    ];
    return rows.map(([h, m, s, text], i) => ({ id: `${taskId}-${i}`, taskId, time: at(h, m, s), text }));
  },
};

// Phase 3: from the hook event log.
const real: ActivitySource = { forTask: notWired("activity.forTask") };

export const activity = makeSource<ActivitySource>("activity", { mock, real });
