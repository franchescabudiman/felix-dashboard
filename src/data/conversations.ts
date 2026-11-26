import { emit, makeSource, notWired } from "./source";
import type { Conversation } from "./types";

export interface ConversationsSource {
  history(): Promise<Conversation[]>;
  /** Streams Felix's reply as text chunks. Phase 3: `claude -p` streaming JSON via the local server. */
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
      { role: "felix", text: "Twelve. Drafts and PDFs are done. Waiting on your approval." },
    ],
  },
  {
    id: "h2",
    title: "Saturday dinner",
    updated: ago(26),
    messages: [
      { role: "user", text: "Book dinner for Saturday, 7:30 PM." },
      { role: "felix", text: "Booked for two at 7:30 PM. Confirmation is in your inbox." },
    ],
  },
  {
    id: "h3",
    title: "YUMA hours",
    updated: ago(50),
    messages: [
      { role: "user", text: "Log my YUMA hours for this week." },
      { role: "felix", text: "Logged 21.5 hours to the sheet. Timesheet reminder is set for Friday." },
    ],
  },
];

const replies: [RegExp, string][] = [
  [/invoice|swify|approve/i, "Twelve December invoices are drafted, with PDFs attached. Total $3,480. They send once you approve."],
  [/today|schedule|calendar|next/i, "Design review at 3:30 PM, Pilates at 6:00 PM, then the Swify client call at 8:00 PM."],
  [/usage|limit/i, "You have used 52% of the 5-hour limit and 78% of the weekly one."],
];
const fallback = "Done. I noted it and will keep it short: nothing else needs you right now.";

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

async function* notWiredAsk(): AsyncGenerator<string> {
  throw new Error("conversations.ask: not wired yet");
}

const real: ConversationsSource = {
  history: notWired("conversations.history"),
  ask: notWiredAsk,
  save: notWired("conversations.save"),
};

export const conversations = makeSource<ConversationsSource>({ mock, real });
