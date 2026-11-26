import { makeSource } from "./source";
import { fetchLog } from "./log";
import type { Stats } from "./types";

export interface StatsSource {
  today(): Promise<Stats>;
}

const mock: StatsSource = {
  async today() {
    return { tasksDone: 14, approvals: 3, minutesSaved: 112 };
  },
};

// Computed from the event log: tasks finished today, approvals decided today, minutes of agent work today (est.).
const real: StatsSource = {
  async today() {
    return (await fetchLog()).stats;
  },
};

// Same numbers from the event log Felix's backup copies to the repo, plus approvals decided in the cloud today.
const cloud: StatsSource = {
  async today() {
    return (await fetchLog("/api/cloud")).stats;
  },
};

export const stats = makeSource<StatsSource>("stats", { mock, real, cloud });
