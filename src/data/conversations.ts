import { formatAgo } from "@/lib/time";
import { emit, getJson, makeSource, modelAlias, postJson } from "./source";
import type { Conversation } from "./types";

/** A status line shown in place of the reply until text arrives (e.g. "Felix is working on it" + its session link). */
export interface ChatStatus {
  t: "status";
  text: string;
  href?: string;
  /** Label for `href`; default "Open session". */
  linkText?: string;
  /** The message is safely saved and the answer comes later: the input is free again meanwhile. */
  waiting?: boolean;
}
/** What a chat transport yields: reply text chunks, or status lines. Errors may carry `href` (session) and `retry`. */
export type ChatEvent = string | ChatStatus;

export interface ConversationsSource {
  history(): Promise<Conversation[]>;
  /**
   * The chat transport (pluggable): send one message, get an async stream of reply text and status events; abort with
   * `signal`. Mac: /api/agent/ask runs `claude -p --output-format stream-json` in FELIX_DIR, continuing this
   * conversation's session. Cloud: see `cloudAsk`.
   */
  ask(message: string, signal?: AbortSignal, conversationId?: string): AsyncGenerator<ChatEvent>;
  /** Cloud only: Felix's main session in the Claude app (MAIN_SESSION_URL), or null. */
  sessionLink(): Promise<string | null>;
  /** Saves a finished exchange to History. */
  save(c: Conversation): Promise<void>;
}

const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

let past: Conversation[] = [
  {
    id: "h1",
    title: "Invoice run for December",
    updated: ago(3),
    messages: [
      { role: "user", text: "How many Swify invoices are ready to go out?" },
      { role: "felix", text: "Twelve. Drafts and PDFs done. Waiting on your approval." },
    ],
  },
  {
    id: "h2",
    title: "Saturday dinner",
    updated: ago(26),
    messages: [
      { role: "user", text: "Book dinner for Saturday, 7:30 PM." },
      { role: "felix", text: "Booked. Two people, 7:30 PM. Confirmation in your inbox." },
    ],
  },
  {
    id: "h3",
    title: "YUMA hours",
    updated: ago(50),
    messages: [
      { role: "user", text: "Log my YUMA hours for this week." },
      { role: "felix", text: "Logged 21.5 hours to the sheet. Friday reminder set." },
    ],
  },
];

const replies: [RegExp, string][] = [
  [/invoice|swify|approve/i, "Twelve December invoices drafted. PDFs attached. Total $3,480. Swify Manager ready to send once you approve."],
  [/today|schedule|calendar|next/i, "Today: Design review 3:30 PM. Pilates 6:00 PM. Swify client call 8:00 PM."],
  [/usage|limit/i, "5-hour limit 52% used. Weekly 78% used."],
  [/team|agent|who/i, "Team: researcher, analyst, writer, ops, builder, reviewer, grok-runner, swify-manager. I route work and run QA."],
];
const fallback = "Noted. Nothing else needs you right now.";

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

const mock: ConversationsSource = {
  async history() {
    return past;
  },
  sessionLink: async () => null,
  async *ask(message, signal) {
    await sleep(900, signal);
    const text = replies.find(([re]) => re.test(message))?.[1] ?? fallback;
    for (const word of text.split(/(\s+)/)) {
      yield word;
      await sleep(word.trim() ? 38 : 0, signal);
    }
  },
  async save(c) {
    past = [c, ...past.filter((p) => p.id !== c.id)];
    emit("conversations");
  },
};

/** Reads the server's NDJSON stream: {"t":"text","v"} chunks, then {"t":"done"}, or {"t":"error","v"}. */
async function* askReal(message: string, signal?: AbortSignal, conversationId = "default"): AsyncGenerator<string> {
  const res = await fetch("/api/agent/ask", {
    method: "POST", headers: { "content-type": "application/json" }, signal,
    body: JSON.stringify({ message, conversationId, model: modelAlias() }),
  });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not reach Felix.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const c = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (c.t === "text") yield c.v;
      else if (c.t === "error") throw new Error(c.v);
      else if (c.t === "done") return;
    }
  }
  throw new Error("The connection to Felix closed early.");
}

const real: ConversationsSource = {
  history: () => getJson<Conversation[]>("/api/agent/history"),
  sessionLink: async () => null,
  ask: askReal,
  // The server saves each exchange itself; just refresh History.
  async save() {
    emit("conversations");
  },
};

interface Sent { state: "working" | "noted"; turn: { id: string; n: number; sessionUrl?: string }; warning?: string }

const sessionLink = () => getJson<{ mainSessionUrl: string | null }>("/api/cloud/chat/config").then((c) => c.mainSessionUrl);
const OPEN_IN_CLAUDE = "Open in Claude";

/**
 * Cloud transport. The message is saved to Felix's inbox in the repo (memory/inbox/chat.md). By default it goes to the
 * one main-lane Felix, which answers at its next turn by writing memory/inbox/replies/<conversation>-<n>.md; this page
 * checks for that file (GitHub reads, never the model) and shows it when it appears. There is no time limit: until the
 * reply exists it says "Waiting for Felix" and how long ago it was sent, and the input is free for more messages.
 * If ROUTINE_ID and ROUTINE_FIRE_TOKEN are set on the worker, each message instead starts its own routine session.
 * Seam: a transport that streams from a live cloud session can replace this function; the interface stays the same.
 */
async function* cloudAsk(message: string, signal?: AbortSignal, conversationId = "default"): AsyncGenerator<ChatEvent> {
  yield { t: "status", text: "Sending to Felix…" };
  const [r, main] = await Promise.all([postJson<Sent>("/api/cloud/chat/send", { message, conversationId }), sessionLink().catch(() => null)]);
  emit("conversations");
  const routine = r.state === "working";
  const sent = Date.now();
  const link = routine ? { href: r.turn.sessionUrl } : main ? { href: main, linkText: OPEN_IN_CLAUDE } : {};
  yield {
    t: "status", waiting: true, ...link,
    text: routine ? `Felix is working on it.${r.warning ? ` ${r.warning}` : ""}` : "Saved for Felix · Felix answers at its next turn.",
  };
  const until = routine ? sent + 20 * 60_000 : Infinity;
  while (Date.now() < until) {
    await sleep(15_000, signal);
    if (document.visibilityState === "hidden") continue;
    const q = `conversation=${encodeURIComponent(conversationId)}&n=${r.turn.n}`;
    const { reply } = await getJson<{ reply: string | null }>(`/api/cloud/chat/reply?${q}`).catch(() => ({ reply: null }));
    if (reply) {
      emit("conversations");
      yield reply;
      return;
    }
    if (!routine) yield { t: "status", waiting: true, ...link, text: `Waiting for Felix · sent ${formatAgo(Date.now() - sent)}. Felix answers at its next turn.` };
  }
  throw Object.assign(new Error("No reply yet. Felix may still be working; the answer will show in History."), { href: r.turn.sessionUrl, retry: true });
}

const cloud: ConversationsSource = {
  history: () => getJson<Conversation[]>("/api/cloud/chat/history"),
  sessionLink,
  ask: cloudAsk,
  async save() {
    emit("conversations");
  },
};

export const conversations = makeSource<ConversationsSource>("conversations", { mock, real, cloud });
