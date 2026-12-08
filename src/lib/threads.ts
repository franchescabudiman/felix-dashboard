import { LANES, laneOf, type Conversation, type Lane } from "../data/types.ts";
import { newestFirst } from "./time.ts";

/** Same-time threads keep the order they came in. */
const keep = () => 0;

/** Saved threads plus the ones live on this page, newest first. A live copy replaces its saved one: it has the in-flight reply. */
export function mergeThreads<T extends Conversation>(past: readonly Conversation[], live: readonly T[]): (T | Conversation)[] {
  const ids = new Set(live.map((c) => c.id));
  return newestFirst<T | Conversation>([...live, ...past.filter((c) => !ids.has(c.id))], (c) => c.updated, keep);
}

/** Lanes that have threads, in the fixed lane order: only these get a filter tab. */
export const lanesIn = (threads: readonly Conversation[]): Lane[] => LANES.filter((l) => threads.some((c) => laneOf(c.lane) === l));

/**
 * Threads grouped by lane, the lane with the latest activity first, each group newest first. `only` narrows to one lane;
 * a picked lane that has no threads any more falls back to all.
 */
export function groupByLane<T extends Conversation>(threads: readonly T[], only: Lane | "all"): { lane: Lane; threads: T[] }[] {
  const present = lanesIn(threads);
  const pick = only !== "all" && present.includes(only) ? only : "all";
  const groups = present
    .filter((l) => pick === "all" || l === pick)
    .map((lane) => ({ lane, threads: newestFirst(threads.filter((c) => laneOf(c.lane) === lane), (c) => c.updated, keep) }));
  return newestFirst(groups, (g) => g.threads[0].updated, keep);
}

export type ThreadState = "waiting" | "answered" | "failed";

/** What a thread row says: failed when its last message is an error, waiting while Felix has not answered, else answered. */
export function stateOf(c: { status?: string; messages: readonly { error?: boolean }[] }): ThreadState {
  if (c.messages.at(-1)?.error) return "failed";
  return c.status === "waiting" ? "waiting" : "answered";
}

/** When she last looked at each thread. `since`: first visit; older activity never counts as unread. */
export interface Seen {
  since: string;
  at: Record<string, string>;
}

/** Unread: Felix spoke last, after she last opened the thread (or after her first visit, for a thread never opened). */
export function isUnread(c: Conversation, seen: Seen): boolean {
  if (c.messages.at(-1)?.role !== "felix" || c.status === "waiting") return false;
  return Date.parse(c.updated) > Date.parse(seen.at[c.id] ?? seen.since);
}

/** Marks a thread read up to its last activity. Returns the same object when nothing changed (no render loop). */
export function markSeen(seen: Seen, c: Conversation): Seen {
  if (seen.at[c.id] === c.updated) return seen;
  return { ...seen, at: { ...seen.at, [c.id]: c.updated } };
}

/** One plain line from the last message, for the thread list. */
export function preview(c: Conversation): string {
  const last = [...c.messages].reverse().find((m) => m.text.trim());
  if (!last) return "";
  const line = last.text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => label ?? id).replace(/[#*`>]/g, "").replace(/\s+/g, " ").trim();
  return last.role === "user" ? `You: ${line}` : line;
}
