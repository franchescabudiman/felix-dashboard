import { formatAgo } from "@/lib/time";
import { readReplyNow } from "@/lib/threads";
import { emit, getJson, makeSource, modelAlias, postJson } from "./source";
import type { Conversation, Lane, Progress } from "./types";

/** A status line shown in place of the reply until text arrives (e.g. "Felix is working on it" + its session link). */
export interface ChatStatus {
  t: "status";
  text: string;
  href?: string;
  /** Label for `href`; default "Open session". */
  linkText?: string;
  /** What Felix says it is doing (`null`: nothing yet). Absent: this transport has no progress, so `text` is all there is. */
  progress?: Progress | null;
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
  /** Cloud only: follows a message sent earlier (another device, or before a reload) until its reply lands. */
  watch?(conversationId: string, n: number, sent: number, signal?: AbortSignal): AsyncGenerator<ChatEvent>;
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

/** Reads the server's NDJSON stream: {"t":"text","v"} chunks, {"t":"step","v"} (the tool Felix is using), then {"t":"done"}, or {"t":"error","v"}. */
async function* askReal(message: string, signal?: AbortSignal, conversationId = "default", lane?: Lane): AsyncGenerator<ChatEvent> {
  const res = await fetch("/api/agent/ask", {
    method: "POST", headers: { "content-type": "application/json" }, signal,
    body: JSON.stringify({ message, conversationId, lane, model: modelAlias() }),
  });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not reach Felix.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const working = (step: string): ChatStatus => ({ t: "status", text: "Felix is working…", progress: { state: "working", step, at: new Date().toISOString() } });
  yield working("");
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
      else if (c.t === "step") yield working(c.v);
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

const FAST_MS = 15 * 60_000;

/**
 * Follows one turn until Felix's reply file exists (GitHub reads through the worker, never the model; only while the
 * page is visible, no time limit). Every 5 s it reads the turn's status file (scripts/inbox_status.py writes it): one
 * GitHub call. The reply is read every 15 s, or at once when the status says done or error, so a pushed reply shows
 * within seconds (after done, at the next 3 polls only; then the normal pace, so a done with no reply cannot read every 5 s). That is about 960 GitHub calls an hour per waiting message per open page (limit 5000 an hour for the
 * token); after 15 minutes it slows to a status read every 15 s and a reply read every 60 s (300 an hour). A page
 * follows at most 3 saved waiting threads (`toFollow`) plus its own sends. `how.woke`: true = Felix was woken,
 * false = only saved (`how.why` says why), undefined = sent earlier, so unknown.
 */
async function* watchTurn(conversationId: string, n: number, sent: number, how: { woke?: boolean; why?: string }, main: string | null, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
  const link = main ? { href: main, linkText: OPEN_IN_CLAUDE } : {};
  const now = main ? " For an answer now, open Felix in Claude." : "";
  const status = (progress: Progress | null): ChatStatus => {
    const ago = formatAgo(Date.now() - sent);
    const text = how.woke === undefined ? `Waiting for Felix · sent ${ago}. The answer appears here.`
      : how.woke ? (Date.now() - sent < 10 * 60_000
        ? `Sent · Felix is on it (sent ${ago}). The answer appears here.`
        : `Waiting for Felix · sent ${ago}. Felix was woken but has not answered yet.${now}`)
      : `Saved for Felix · sent ${ago}. ${how.why ? `${how.why} ` : ""}Felix answers at its next turn, the next time it runs.${now}`;
    return { t: "status", waiting: true, ...link, text, progress };
  };
  const q = `conversation=${encodeURIComponent(conversationId)}&n=${n}`;
  let progress: Progress | null = null;
  let doneReads = 0;
  yield status(progress);
  for (let tick = 0; ; tick++) {
    const fast = Date.now() - sent < FAST_MS;
    // A message sent earlier (reload, other device) shows its status at once; a fresh send has none yet.
    if (tick || how.woke !== undefined) await sleep(fast ? 5_000 : 15_000, signal);
    if (document.visibilityState === "hidden") continue;
    progress = await getJson<{ status: Progress | null }>(`/api/cloud/chat/status?${q}`).then((r) => r.status, () => progress);
    if (readReplyNow(progress, tick, fast, doneReads)) {
      if (progress?.state === "done") doneReads++;
      const { reply } = await getJson<{ reply: string | null }>(`/api/cloud/chat/reply?${q}`).catch(() => ({ reply: null }));
      if (reply) {
        emit("conversations");
        yield reply;
        return;
      }
      if (progress?.state === "error") throw Object.assign(new Error(`Felix hit an error${progress.step ? `: ${progress.step}` : ""}.`), { href: main ?? undefined, retry: true });
    }
    yield status(progress);
  }
}

/**
 * Cloud transport. The message is saved to Felix's inbox in the repo (memory/inbox/chat.md) for the one main-lane Felix,
 * which answers by writing memory/inbox/replies/<conversation>-<n>.md. If the worker could wake Felix (its routine
 * trigger), it says "Felix is on it"; otherwise Felix answers at its next turn. Either way `watchTurn` follows the reply
 * and Felix's progress. The input is free meanwhile.
 * Seam: a live streaming transport can replace this function; the interface stays the same.
 */
async function* cloudAsk(message: string, signal?: AbortSignal, conversationId = "default", lane?: Lane): AsyncGenerator<ChatEvent> {
  yield { t: "status", text: "Sending to Felix…" };
  const [r, main] = await Promise.all([postJson<Sent>("/api/cloud/chat/send", { message, conversationId, lane }), sessionLink().catch(() => null)]);
  emit("conversations");
  yield* watchTurn(conversationId, r.turn.n, Date.now(), { woke: r.state === "woke", why: r.why }, main, signal);
}

const cloud: ConversationsSource = {
  history: () => getJson<Conversation[]>("/api/cloud/chat/history"),
  sessionLink,
  ask: cloudAsk,
  async *watch(conversationId, n, sent, signal) {
    yield* watchTurn(conversationId, n, sent, {}, await sessionLink().catch(() => null), signal);
  },
  async save() {
    emit("conversations");
  },
};

export const conversations = makeSource<ConversationsSource>("conversations", { mock, real, cloud });
