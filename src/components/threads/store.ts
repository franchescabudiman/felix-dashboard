"use client";
import { useSyncExternalStore } from "react";
import { conversations, laneOf, type Conversation } from "@/data";

export interface Msg {
  role: "user" | "felix";
  text: string;
  /** ISO time the message was sent or answered (live messages only; saved ones may not have it). */
  at?: string;
  error?: boolean;
  /** Shown until reply text arrives, e.g. "Felix is working on it." */
  status?: string;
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
  if (!live.some((t) => t.id === id)) {
    live = [{ ...thread, messages: thread.messages.map((m) => ({ ...m })), streaming: false, voice: false }, ...live];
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
  const patch = (p: Partial<Msg>, t?: Partial<LiveThread>) =>
    update(id, (x) => ({ ...x, ...t, messages: x.messages.map((m) => (m.key === key ? { ...m, ...p } : m)) }));

  let reply = "";
  try {
    for await (const chunk of conversations.ask(text, undefined, id, laneOf(thread.lane))) {
      if (typeof chunk !== "string") {
        // Saved: the answer comes later, so the reply box is free meanwhile.
        patch({ status: chunk.text, href: chunk.href, linkText: chunk.linkText }, chunk.waiting ? { streaming: false } : undefined);
        continue;
      }
      reply += chunk;
      patch({ text: reply, status: undefined, href: undefined, linkText: undefined }, { streaming: true });
    }
  } catch (err) {
    const e = err as Error & { href?: string; retry?: boolean };
    patch(
      { text: reply ? `${reply}\n\n${e.message}` : e.message || "Could not reach Felix.", error: true, status: undefined, href: e.href, retry: e.retry ? text : undefined, at: now() },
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
