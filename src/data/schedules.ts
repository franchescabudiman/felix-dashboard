import { emit, makeSource, notWired } from "./source";
import type { NewSchedule, Schedule } from "./types";

export interface SchedulesSource {
  list(): Promise<Schedule[]>;
  /** Phase 3: edits schedules.json in the Felix folder and reloads launchd. */
  create(s: NewSchedule): Promise<Schedule>;
}

let live: Schedule[] = [
  { id: "sc1", name: "Morning briefing", when: "Daily · 7:00 AM", task: "Brief me on today" },
  { id: "sc2", name: "YUMA timesheet reminder", when: "Fri · 5:00 PM", task: "Remind me to log YUMA hours" },
  { id: "sc3", name: "Swify weekly P&L", when: "Mon · 8:00 AM", task: "Prepare the Swify weekly P&L" },
  { id: "sc4", name: "Memory cleanup", when: "Sun · 11:00 PM", task: "Tidy memory notes" },
];

const mock: SchedulesSource = {
  async list() {
    return live;
  },
  async create(s) {
    const created = { ...s, id: `sc${Date.now()}` };
    live = [...live, created];
    emit("schedules");
    return created;
  },
};

const real: SchedulesSource = { list: notWired("schedules.list"), create: notWired("schedules.create") };

export const schedules = makeSource<SchedulesSource>("schedules", { mock, real });
