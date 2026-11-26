import { emit, getJson, makeSource, postJson } from "./source";
import { parseSchedule } from "./schedule-spec";
import type { NewSchedule, Schedule } from "./types";

export interface SchedulesSource {
  list(): Promise<Schedule[]>;
  /** Adds a job to schedules.json (Mac: and reloads launchd; cloud: Felix creates the cloud task at its next turn). */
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
    const created = { ...s, id: `sc${Date.now()}`, when: parseSchedule(s.schedule).when };
    live = [...live, created];
    emit("schedules");
    return created;
  },
};

const real: SchedulesSource = {
  list: () => getJson<Schedule[]>("/api/schedules"),
  async create(s) {
    const r = await postJson<{ schedule: Schedule }>("/api/schedules", { name: s.name, prompt: s.task, schedule: s.schedule });
    emit("schedules");
    return r.schedule;
  },
};

// schedules.json in Felix's repo. Felix creates the matching cloud scheduled task at its next turn.
const cloud: SchedulesSource = {
  list: () => getJson<Schedule[]>("/api/cloud/schedules"),
  async create(s) {
    const r = await postJson<{ schedule: Schedule }>("/api/cloud/schedules", { name: s.name, prompt: s.task, schedule: s.schedule });
    emit("schedules");
    return r.schedule;
  },
};

export const schedules = makeSource<SchedulesSource>("schedules", { mock, real, cloud });
