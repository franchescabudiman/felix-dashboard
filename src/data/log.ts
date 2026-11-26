import { getJson } from "./source";
import type { ActivityEntry, Stats, Subagent, Task } from "./types";

/** Everything derived from Felix's hook event log (.dashboard/events.jsonl), served by /api/log. */
export interface EventLog { tasks: Task[]; subagents: Subagent[]; activity: Record<string, ActivityEntry[]>; stats: Stats }
export const fetchLog = () => getJson<EventLog>("/api/log");
