import { getJson } from "./source";
import type { ActivityEntry, Stats, Subagent, Task } from "./types";

/** Everything derived from Felix's hook event log (.dashboard/events.jsonl), served by /api/log. */
export interface EventLog { tasks: Task[]; subagents: Subagent[]; activity: Record<string, ActivityEntry[]>; stats: Stats }
/** `base`: "/api" on the Mac, "/api/cloud" in the cloud (the log copied by Felix's backup). */
export const fetchLog = (base = "/api") => getJson<EventLog>(`${base}/log`);
