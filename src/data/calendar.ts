import { getJson, makeSource } from "./source";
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

// Private read-only iCal link, fetched and parsed by the local server (the link never reaches the browser).
const real: CalendarSource = {
  async upNext(limit = 3) {
    const r = await getJson<{ setup: boolean; items: CalendarItem[] }>(`/api/calendar?limit=${limit}`);
    if (r.setup) throw Object.assign(new Error("Add your calendar link in Settings."), { href: "/settings#calendar" });
    return r.items;
  },
};

// Same parser in the cloud worker; the link is a cloud secret (ICAL_URL), fetched there, cached 10 minutes.
const cloud: CalendarSource = {
  async upNext(limit = 3) {
    const r = await getJson<{ setup: boolean; items: CalendarItem[] }>(`/api/cloud/calendar?limit=${limit}`);
    if (r.setup) throw new Error("No calendar link in the cloud yet. Felix can walk you through adding it.");
    return r.items;
  },
};

export const calendar = makeSource<CalendarSource>("calendar", { mock, real, cloud });
