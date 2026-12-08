import { formatAgo } from "@/lib/time";
import { emit, getJson, makeSource, modelAlias, postJson } from "./source";
import type { Conversation, Lane } from "./types";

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
   * conversation's session. Cloud: see `cloudAsk`. `lane` only matters for the first message of a thread: a follow-up stays
   * in its thread's lane.
   */
  ask(message: string, signal?: AbortSignal, conversationId?: string, lane?: Lane): AsyncGenerator<ChatEvent>;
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
    lane: "swify",
    status: "waiting",
    updated: ago(3),
    messages: [
      { role: "user", text: "How many Swify invoices are ready to go out?" },
      { role: "felix", text: "Twelve. Drafts and PDFs done. Waiting on your approval." },
    ],
  },
  {
    id: "h2",
    title: "Saturday dinner",
    lane: "felix",
    status: "answered",
    updated: ago(26),
    messages: [
      { role: "user", text: "Book dinner for Saturday, 7:30 PM." },
      { role: "felix", text: "Booked. Two people, 7:30 PM. Confirmation in your inbox." },
    ],
  },
  {
    id: "h3",
    title: "YUMA hours",
    lane: "local",
    status: "answered",
    updated: ago(50),
    messages: [
      { role: "user", text: "Log my YUMA hours for this week." },
      { role: "felix", text: "Logged 21.5 hours to the sheet. Friday reminder set." },
    ],
  },
  {
    id: "h5",
    title: "Plan for the week",
    lane: "felix",
    status: "answered",
    updated: ago(1),
    messages: [
      { role: "user", text: "What should I focus on this week? Keep it short but give me the reasons." },
      {
        role: "felix",
        text: "## This week\n- **Swify invoices:** twelve drafts wait on your approval. Approving them first keeps cash on time.\n- **Design review:** Wednesday at 3:30 PM. The deck is ready; one slide needs your numbers.\n- **YUMA hours:** log by Friday, the reminder is set.\n\nEverything else is running on its own. The finance loop drafted a costs model with two assumptions for you to check when you have ten minutes.\n\nNothing here needs a reply today.",
      },
      { role: "user", text: "Thanks. Move the YUMA reminder to Thursday." },
      { role: "felix", text: "Done. The YUMA reminder is now Thursday at 5:00 PM." },
    ],
  },
  {
    id: "h4",
    title: "Swify finance loop: costs model",
    lane: "routine",
    status: "answered",
    updated: ago(30),
    messages: [{ role: "felix", text: "Finance loop finished. Costs model drafted; two assumptions need your review." }],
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
async function* askReal(message: string, signal?: AbortSignal, conversationId = "default", lane?: Lane): AsyncGenerator<string> {
  const res = await fetch("/api/agent/ask", {
    method: "POST", headers: { "content-type": "application/json" }, signal,
    body: JSON.stringify({ message, conversationId, lane, model: modelAlias() }),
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

interface Sent { state: "woke" | "noted"; turn: { id: string; n: number }; why?: string }

const sessionLink = () => getJson<{ mainSessionUrl: string | null }>("/api/cloud/chat/config").then((c) => c.mainSessionUrl);
const OPEN_IN_CLAUDE = "Open in Claude";

/**
 * Cloud transport. The message is saved to Felix's inbox in the repo (memory/inbox/chat.md) for the one main-lane Felix,
 * which answers by writing memory/inbox/replies/<conversation>-<n>.md. If the worker could wake Felix (its routine
 * trigger), it says "Felix is on it"; otherwise Felix answers at its next turn. Either way this page checks for the reply
 * file (GitHub reads, never the model) every 15 s while visible, with no time limit, and shows it when it appears.
 * The input is free meanwhile. Seam: a live streaming transport can replace this function; the interface stays the same.
 */
async function* cloudAsk(message: string, signal?: AbortSignal, conversationId = "default", lane?: Lane): AsyncGenerator<ChatEvent> {
  yield { t: "status", text: "Sending to Felix…" };
  const [r, main] = await Promise.all([postJson<Sent>("/api/cloud/chat/send", { message, conversationId, lane }), sessionLink().catch(() => null)]);
  emit("conversations");
  const sent = Date.now();
  const link = main ? { href: main, linkText: OPEN_IN_CLAUDE } : {};
  const now = main ? " For an answer now, open Felix in Claude." : "";
  const status = (): ChatStatus => {
    const ago = formatAgo(Date.now() - sent);
    if (r.state === "woke") {
      return Date.now() - sent < 10 * 60_000
        ? { t: "status", waiting: true, ...link, text: `Sent · Felix is on it (sent ${ago}). The answer appears here.` }
        : { t: "status", waiting: true, ...link, text: `Waiting for Felix · sent ${ago}. Felix was woken but has not answered yet.${now}` };
    }
    return { t: "status", waiting: true, ...link, text: `Saved for Felix · sent ${ago}. ${r.why ? `${r.why} ` : ""}Felix answers at its next turn, the next time it runs.${now}` };
  };
  yield status();
  for (;;) {
    await sleep(15_000, signal);
    if (document.visibilityState === "hidden") continue;
    const q = `conversation=${encodeURIComponent(conversationId)}&n=${r.turn.n}`;
    const { reply } = await getJson<{ reply: string | null }>(`/api/cloud/chat/reply?${q}`).catch(() => ({ reply: null }));
    if (reply) {
      emit("conversations");
      yield reply;
      return;
    }
    yield status();
  }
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
