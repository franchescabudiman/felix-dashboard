import type { Usage } from "../data/types.ts";
import { fromSnapshot, type Snapshot } from "./parse.ts";
import { httpError, readDash } from "./felix-dir.ts";

/**
 * Plan usage from .dashboard/usage.json, saved by felix/scripts/dashboard-event.js when it runs as Claude Code's
 * status line. Claude Code passes the status line the exact 5-hour and weekly percentages (Pro/Max plans only).
 * Nothing here calls the model. Older than 15 minutes, or past its reset time, the number is shown as "est.".
 */
export { fromSnapshot } from "./parse.ts";

export async function currentUsage(): Promise<Usage> {
  const s = await readDash<Snapshot | null>("usage.json", null).catch(() => null);
  if (!s || !s.ts || (!s.five_hour && !s.seven_day)) {
    throw httpError(404, "No usage numbers yet. They appear after Felix's status line runs once (see docs/felix-hooks.md).");
  }
  return fromSnapshot(s);
}
