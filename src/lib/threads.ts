import { LANES, laneOf, type Conversation, type Lane, type Progress } from "../data/types.ts";
import { newestFirst } from "./time.ts";

/** Same-time threads keep the order they came in. */
const keep = () => 0;

/**
 * Saved threads plus the ones live on this page, newest first. A live copy replaces its saved one (it has the in-flight
 * reply), unless the live copy is answered and the saved one has a different answer to the same last message: Felix
 * rewrote that reply (an "on it", then the answer).
 */
export function mergeThreads<T extends Conversation>(past: readonly Conversation[], live: readonly T[]): (T | Conversation)[] {
  const saved = new Map(past.map((c) => [c.id, c]));
  const pick = (l: T): T | Conversation => {
    const p = saved.get(l.id);
    const [ask, said] = l.messages.slice(-2);
    const rewritten = p?.status === "answered" && l.status === "answered" && !(said as { error?: boolean } | undefined)?.error && ask?.role === "user"
      && p.messages.at(-2)?.text === ask.text && p.messages.at(-1)?.role === "felix" && p.messages.at(-1)?.text !== said.text;
    return rewritten ? p : l;
  };
  const ids = new Set(live.map((c) => c.id));
  return newestFirst<T | Conversation>([...live.map(pick), ...past.filter((c) => !ids.has(c.id))], (c) => c.updated, keep);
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

/** "42s", "2m 05s", "1h 05m": how long a message has waited. */
export function waited(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export type Phase = "waiting" | "working" | "done" | "error";
/** A working line with no update for this long also says so: Felix may have stopped. */
const QUIET_MS = 5 * 60_000;

/**
 * The line under a message Felix has not answered. `p`: its latest status (`null`: none yet). `since`: when the message
 * was sent. `label` is the words; `detail` the changing parts (time waited, how long it has been quiet).
 */
export function progressLine(p: Progress | null, since: string, now: number): { phase: Phase; label: string; detail: string[] } {
  const took = waited(now - (Date.parse(since) || now));
  if (!p) return { phase: "waiting", label: "Waiting for Felix to start", detail: [took] };
  if (p.state === "done") return { phase: "done", label: "Done", detail: ["getting the reply"] };
  if (p.state === "error") return { phase: "error", label: p.step ? `Error: ${p.step}` : "Error", detail: [] };
  const quiet = now - Date.parse(p.at);
  return { phase: "working", label: `Working: ${p.step || "starting"}`, detail: [took, ...(quiet > QUIET_MS ? [`no update for ${waited(quiet)}`] : [])] };
}

/** The reply slot of a thread still waiting for Felix: its last message, Felix's, with no text yet. */
export function pendingReply<M extends { role: string; text: string; error?: boolean }>(c: { status?: string; messages: readonly M[] }): M | undefined {
  const last = c.messages.at(-1);
  return c.status === "waiting" && last?.role === "felix" && !last.text && !last.error ? last : undefined;
}

/** Felix as a whole, for the Threads header: idle, or what the busiest waiting thread says (working beats waiting; newest first). */
export function felixNow(
  threads: readonly { updated: string; status?: string; streaming?: boolean; messages: readonly { role: string; text: string; error?: boolean; progress?: Progress | null }[] }[],
  now: number,
): { phase: "idle" | Phase; label: string; count: number } {
  const lines = threads
    .flatMap((c) => {
      const m = pendingReply(c);
      if (m) return [{ at: c.updated, ...progressLine(m.progress ?? null, c.updated, now) }];
      // Felix's text is arriving right now (this device, on the Mac).
      return c.streaming ? [{ at: c.updated, phase: "working" as const, label: "Working: writing the reply", detail: [] as string[] }] : [];
    })
    .sort((a, b) => Number(b.phase === "working") - Number(a.phase === "working") || Date.parse(b.at) - Date.parse(a.at));
  return lines.length ? { phase: lines[0].phase, label: lines[0].label, count: lines.length } : { phase: "idle", label: "Idle", count: 0 };
}

/** Reply reads at every poll after Felix says done; then the normal pace, so a done with no reply file does not read forever. */
export const DONE_READS = 3;

/**
 * After a status read: read the reply file too? Every 3rd poll (15 s) while fast, every 4th poll (60 s) when slow, and at
 * once when Felix says done (the first `DONE_READS` polls after it; `doneReads` = how many were made) or error, so a pushed
 * reply still shows within seconds (see watchTurn for the cost).
 */
export const readReplyNow = (p: Progress | null, tick: number, fast: boolean, doneReads = 0) =>
  (p?.state === "done" && doneReads < DONE_READS) || p?.state === "error" || tick % (fast ? 3 : 4) === (fast ? 2 : 3);

/** Saved threads still waiting that are older than this are not followed: they would poll for nothing. */
export const RESUME_MS = 3 * 3_600_000;
/** At most this many saved waiting threads are followed per open page, to cap GitHub calls (see watchTurn). */
export const MAX_FOLLOWED = 3;

/**
 * The saved threads this page should follow: still waiting for Felix, sent in the last 3 hours, newest 3. The others show
 * "Waiting for Felix" without polling; when a followed one is answered the list reloads and the next one is followed.
 */
export const toFollow = <T extends Conversation>(threads: readonly T[], now: number): T[] =>
  newestFirst(threads.filter((c) => c.waitingTurn !== undefined && now - Date.parse(c.updated) < RESUME_MS), (c) => c.updated, keep).slice(0, MAX_FOLLOWED);
