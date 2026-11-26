import { emit, getJson, makeSource, modelAlias } from "./source";
import type { Conversation } from "./types";

export interface ConversationsSource {
  history(): Promise<Conversation[]>;
  /**
   * Streams Felix's reply as text chunks. The real source posts to /api/agent/ask, where the local server runs
   * `claude -p --output-format stream-json` in FELIX_DIR, continuing this conversation's own session.
   */
  ask(message: string, signal?: AbortSignal, conversationId?: string): AsyncGenerator<string>;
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
  ask: askReal,
  // The server saves each exchange itself; just refresh History.
  async save() {
    emit("conversations");
  },
};

export const conversations = makeSource<ConversationsSource>("conversations", { mock, real });
