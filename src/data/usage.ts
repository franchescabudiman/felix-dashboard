import { getJson, makeSource } from "./source";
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

// Claude Code's own plan-limit numbers, saved by Felix's status line (no model calls); "est." when stale.
const real: UsageSource = { current: () => getJson<Usage>("/api/usage") };

// A copy of the Mac's last numbers, shared by Felix's backup; always shown as est.
const cloud: UsageSource = {
  async current() {
    const r = await getJson<Usage & { missing?: string }>("/api/cloud/usage");
    if (r.missing) throw new Error(r.missing);
    return r;
  },
};

export const usage = makeSource<UsageSource>("usage", { mock, real, cloud });
