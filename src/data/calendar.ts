import { makeSource, notWired } from "./source";
import type { CalendarItem } from "./types";
import { todayAt } from "@/lib/time";

export interface CalendarSource {
  /** The next calendar items, soonest first. */
  upNext(limit?: number): Promise<CalendarItem[]>;
}

const mock: CalendarSource = {
  async upNext(limit = 3) {
    const items: CalendarItem[] = [
      { id: "c1", title: "Design review", start: todayAt(15, 30).toISOString(), isNext: true },
      { id: "c2", title: "Pilates", start: todayAt(18, 0).toISOString(), isNext: false },
      { id: "c3", title: "Swify client call", start: todayAt(20, 0).toISOString(), isNext: false },
    ];
    return items.slice(0, limit);
  },
};

// Phase 3: private read-only iCal link, parsed by the local server.
const real: CalendarSource = { upNext: notWired("calendar.upNext") };

export const calendar = makeSource<CalendarSource>("calendar", { mock, real });
