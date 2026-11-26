import { emit, makeSource, notWired } from "./source";
import type { Conversation } from "./types";

export interface ConversationsSource {
  history(): Promise<Conversation[]>;
  /**
   * Streams Felix's reply as text chunks.
   * Seam for Phase 3: the local server runs `claude -p --output-format stream-json` in FELIX_DIR, so this is literally Felix,
   * continuing the current conversation. The real source posts to /api/agent/ask (stub returns 501 for now).
   */
  ask(message: string, signal?: AbortSignal): AsyncGenerator<string>;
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

async function* askReal(message: string, signal?: AbortSignal): AsyncGenerator<string> {
  const res = await fetch("/api/agent/ask", { method: "POST", body: JSON.stringify({ message }), signal });
  if (!res.ok || !res.body) throw new Error("conversations.ask: not wired yet");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

const real: ConversationsSource = {
  history: notWired("conversations.history"),
  ask: askReal,
  save: notWired("conversations.save"),
};

export const conversations = makeSource<ConversationsSource>("conversations", { mock, real });
