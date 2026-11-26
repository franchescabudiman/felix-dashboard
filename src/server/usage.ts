import type { Usage, UsageLimit } from "../data/types.ts";
import { httpError, readDash } from "./felix-dir.ts";

/**
 * Plan usage from .dashboard/usage.json, saved by felix/scripts/dashboard-event.js when it runs as Claude Code's
 * status line. Claude Code passes the status line the exact 5-hour and weekly percentages (Pro/Max plans only).
 * Nothing here calls the model. Older than 15 minutes, or past its reset time, the number is shown as "est.".
 */
interface Snapshot { ts: string; five_hour?: { used_percentage: number; resets_at?: number }; seven_day?: { used_percentage: number; resets_at?: number } }

const STALE_MS = 15 * 60_000;
const WINDOW_S = { five_hour: 5 * 3600, seven_day: 7 * 86400 };

export function fromSnapshot(s: Snapshot, now = Date.now()): Usage {
  let estimated = now - Date.parse(s.ts) > STALE_MS;
  const limit = (key: keyof typeof WINDOW_S, label: string): UsageLimit => {
    const w = s[key];
    if (!w) {
      estimated = true;
      return { label, percent: 0, resetsAt: "" };
    }
    let reset = (w.resets_at ?? 0) * 1000;
    let percent = Math.max(0, Math.min(100, w.used_percentage));
    if (reset && reset <= now) {
      // The window has reset since the snapshot. The weekly reset repeats on a fixed cycle; usage since then is unknown.
      estimated = true;
      percent = 0;
      while (reset <= now) reset += WINDOW_S[key] * 1000;
      if (key === "five_hour") reset = 0;
    }
    return { label, percent, resetsAt: reset ? new Date(reset).toISOString() : "" };
  };
  return { plan: "", fiveHour: limit("five_hour", "5-hour limit"), weekly: limit("seven_day", "Weekly · all models"), estimated, asOf: s.ts };
}

export async function currentUsage(): Promise<Usage> {
  const s = await readDash<Snapshot | null>("usage.json", null).catch(() => null);
  if (!s || !s.ts || (!s.five_hour && !s.seven_day)) {
    throw httpError(404, "No usage numbers yet. They appear after Felix's status line runs once (see docs/felix-hooks.md).");
  }
  return fromSnapshot(s);
}
