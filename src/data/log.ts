import { getJson } from "./source";
import type { ActivityEntry, Stats, Subagent, Task } from "./types";

/** Everything derived from Felix's hook event log (.dashboard/events.jsonl), served by /api/log. */
export interface EventLog { tasks: Task[]; subagents: Subagent[]; activity: Record<string, ActivityEntry[]>; stats: Stats }
/** `base`: "/api" on the Mac, "/api/cloud" in the cloud (the log copied by Felix's backup). */
export async function fetchLog(base = "/api") {
  const r = await getJson<EventLog & { missing?: string }>(`${base}/log`);
  if (r.missing) throw new Error(r.missing); // the cloud has no shared event log yet: shown as a calm one-line empty state
  return r;
}
