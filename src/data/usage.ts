import { makeSource, notWired } from "./source";
import type { Usage } from "./types";

export interface UsageSource {
  current(): Promise<Usage>;
}

function nextWeekday(day: number, h: number, m: number) {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() !== day);
  return d;
}

const mock: UsageSource = {
  async current() {
    const fiveHour = new Date();
    fiveHour.setHours(19, 50, 0, 0);
    if (fiveHour.getTime() < Date.now()) fiveHour.setDate(fiveHour.getDate() + 1);
    return {
      plan: "Pro",
      estimated: false,
      fiveHour: { label: "5-hour limit", percent: 52, resetsAt: fiveHour.toISOString() },
      weekly: { label: "Weekly · all models", percent: 78, resetsAt: nextWeekday(1, 16, 0).toISOString() },
    };
  },
};

// Phase 3: local Claude Code usage info (no model calls); "est." when not exact.
const real: UsageSource = { current: notWired("usage.current") };

export const usage = makeSource<UsageSource>("usage", { mock, real });
