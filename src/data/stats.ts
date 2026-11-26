import { makeSource, notWired } from "./source";
import type { Stats } from "./types";

export interface StatsSource {
  today(): Promise<Stats>;
}

const mock: StatsSource = {
  async today() {
    return { tasksDone: 14, approvals: 3, minutesSaved: 112 };
  },
};

// Phase 3: computed from the event log and daily logs.
const real: StatsSource = { today: notWired("stats.today") };

export const stats = makeSource<StatsSource>("stats", { mock, real });
