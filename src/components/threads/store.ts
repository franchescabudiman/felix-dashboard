"use client";
import { useSyncExternalStore } from "react";
import { conversations, laneOf, type Conversation, type Progress } from "@/data";
import type { ChatEvent } from "@/data/conversations";

export interface Msg {
  role: "user" | "felix";
  text: string;
  /** ISO time the message was sent or answered (live messages only; saved ones may not have it). */
  at?: string;
  error?: boolean;
  /** Shown until reply text arrives, e.g. "Felix is working on it." */
  status?: string;
  /** What Felix says it is doing on this message (`null`: nothing yet; absent: no progress to show). */
  progress?: Progress | null;
  /** The cloud session answering this message (or Felix's main session). */
  href?: string;
  /** Label for `href`; default "Open session". */
  linkText?: string;
  /** Set on a failed message that can be sent again (the user's text). */
  retry?: string;
  /** The reply slot of one send, so a late reply lands under its own message. */
  key?: number;
}

/** A thread this page is talking in: a saved conversation plus the replies still arriving. */
export interface LiveThread extends Conversation {
  messages: Msg[];
  /** Reply text is streaming in right now (the reply box waits). */
  streaming: boolean;
  /** Sent by voice: the orb speaks while the reply streams. */
  voice: boolean;
}

/** The server's "Approvals and retries" record: a message typed in it starts a new thread. */
export const ACTIONS_CONVERSATION = "dashboard-actions";
export const newThreadId = () => `c${Date.now()}`;

// Module state, so a send keeps going when she moves between Home and Threads. Each thread is its own slot, keyed by id.
let live: LiveThread[] = [];
const listeners = new Set<() => void>();
const EMPTY: LiveThread[] = [];
let nextKey = 0;

function update(id: string, fn: (t: LiveThread) => LiveThread) {
  live = live.map((t) => (t.id === id ? fn(t) : t));
  listeners.forEach((l) => l());
}

export function useLiveThreads(): LiveThread[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => live,
    () => EMPTY,
  );
}

/**
 * Sends one message in `thread` (a new one or a saved one) and follows its reply. Each send writes only to its own reply
 * slot. Cloud: once the message is saved the reply box is free, and this send keeps its own poll until the reply lands.
 */
export async function send(thread: Conversation, text: string, voice = false) {
  const { id } = thread;
  const key = nextKey++;
  const now = () => new Date().toISOString();
  const cur = live.find((t) => t.id === id);
  // An answered live copy can be older than the thread shown (Felix rewrote a reply, see mergeThreads): start from the shown one.
  if (!cur || (cur !== thread && cur.status === "answered")) {
    live = [{ ...thread, messages: thread.messages.map((m) => ({ ...m })), streaming: false, voice: false }, ...live.filter((t) => t.id !== id)];
  }
  update(id, (t) => ({
    ...t,
    title: t.title || text.slice(0, 48),
    status: "waiting",
    streaming: true,
    voice,
    updated: now(),
    messages: [...t.messages, { role: "user", text, at: now() }, { role: "felix", text: "", key }],
  }));
  await follow(id, key, text, conversations.ask(text, undefined, id, laneOf(thread.lane)));
}

/**
 * A saved thread whose last message is still waiting for Felix (sent from another device, or before a reload) gets its
 * own reply slot and the same progress and reply poll as a send. Does nothing when this page already follows the thread.
 */
export function resume(thread: Conversation) {
  if (thread.waitingTurn === undefined || !conversations.watch || live.some((t) => t.id === thread.id)) return;
  const key = nextKey++;
  const messages: Msg[] = thread.messages.map((m) => ({ ...m }));
  const asked = messages.findLast((m) => m.role === "user")?.text ?? "";
  if (messages.at(-1)?.role === "felix") messages.pop(); // the "Waiting for Felix" line the server wrote; the slot replaces it
  live = [{ ...thread, messages: [...messages, { role: "felix", text: "", key }], streaming: false, voice: false }, ...live];
  listeners.forEach((l) => l());
  void follow(thread.id, key, asked, conversations.watch(thread.id, thread.waitingTurn, Date.parse(thread.updated) || Date.now()));
}

/** Follows one reply slot of one thread until its answer lands or fails. Each follow writes only to its own slot. */
async function follow(id: string, key: number, text: string, stream: AsyncGenerator<ChatEvent>) {
  const now = () => new Date().toISOString();
  const patch = (p: Partial<Msg>, t?: Partial<LiveThread>) =>
    update(id, (x) => ({ ...x, ...t, messages: x.messages.map((m) => (m.key === key ? { ...m, ...p } : m)) }));

  let reply = "";
  try {
    for await (const chunk of stream) {
      if (typeof chunk !== "string") {
        // Saved: the answer comes later, so the reply box is free meanwhile.
        patch({ status: chunk.text, href: chunk.href, linkText: chunk.linkText, progress: chunk.progress }, chunk.waiting ? { streaming: false } : undefined);
        continue;
      }
      reply += chunk;
      patch({ text: reply, status: undefined, href: undefined, linkText: undefined, progress: undefined }, { streaming: true });
    }
  } catch (err) {
    const e = err as Error & { href?: string; retry?: boolean };
    patch(
      { text: reply ? `${reply}\n\n${e.message}` : e.message || "Could not reach Felix.", error: true, status: undefined, progress: undefined, href: e.href, retry: e.retry ? text : undefined, at: now() },
      { streaming: false, status: "answered", updated: now() },
    );
    return;
  }
  patch({ at: now() }, { streaming: false, status: "answered", updated: now() });
  const t = live.find((x) => x.id === id);
  if (t) {
    void conversations
      .save({
        id, title: t.title, lane: t.lane, status: "answered", updated: t.updated,
        messages: t.messages.filter((m) => m.text).map(({ role, text, href, linkText }) => ({ role, text, href, linkText })),
      })
      .catch(() => {});
  }
}
