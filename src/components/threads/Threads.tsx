"use client";
import { ArrowUpRight, ChevronLeft, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { conversations, LANE_LABEL, laneOf, useSource, type Conversation, type Lane } from "@/data";
import { toHtml } from "@/components/knowledge/note-html";
import { InputBar } from "@/components/home/InputBar";
import { LanePicker, LaneTag } from "@/components/home/lanes";
import { formatAgo } from "@/lib/time";
import { groupByLane, isUnread, lanesIn, markSeen, mergeThreads, preview, stateOf, type Seen } from "@/lib/threads";
import { FelixNow, Pending } from "./Pending";
import { ACTIONS_CONVERSATION, newThreadId, resume, send, useLiveThreads, type Msg } from "./store";

type Thread = Omit<Conversation, "messages"> & { messages: Msg[]; streaming?: boolean };

const SEEN_KEY = "felix.threads.seen.v1";
const ago = (iso: string) => formatAgo(Date.now() - (Date.parse(iso) || 0));
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** When she last opened each thread, kept on this device. First visit: everything already there counts as read. */
function useSeen(): [Seen | null, (c: Conversation) => void] {
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    let s: Seen | null = null;
    try {
      s = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "null");
    } catch {
      /* corrupt: start again */
    }
    setSeen(s?.since && s.at ? s : { since: new Date().toISOString(), at: {} });
  }, []);
  useEffect(() => {
    if (seen) try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* storage blocked */ }
  }, [seen]);
  return [seen, (c) => setSeen((s) => (s ? markSeen(s, c) : s))];
}

/** A clear button, on its own line: opening Felix in Claude is the instant path while a message waits. */
const SessionLink = ({ href, text = "Open session" }: { href: string; text?: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="mt-2.5 flex h-8 w-fit items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] text-ink transition-colors hover:bg-hover">
    {text} <ArrowUpRight width={14} height={14} aria-hidden />
  </a>
);

const RESUME_MS = 3 * 3_600_000;
const STATE_STYLE = { waiting: "bg-st-wait", answered: "bg-st-done", failed: "bg-st-fail" } as const;

export function ThreadsPage() {
  const router = useRouter();
  const openId = useSearchParams().get("t");
  const { data: past, error, loading } = useSource(() => conversations.history(), "conversations");
  const { data: mainSession } = useSource(() => conversations.sessionLink(), "conversations");
  const live = useLiveThreads();
  const all = mergeThreads(past ?? [], live) as Thread[];
  const [only, setOnly] = useState<Lane | "all">("all");
  const [seen, markRead] = useSeen();
  const [lane, setLane] = useState<Lane>("felix");
  const input = useRef<HTMLInputElement>(null);

  // A message still waiting for Felix (sent on another device, or before a reload) is followed like a fresh send, unless it is old: those would poll for nothing.
  useEffect(() => {
    for (const c of past ?? []) if (Date.now() - Date.parse(c.updated) < RESUME_MS) resume(c);
  }, [past]);

  const open = openId && openId !== "new" ? all.find((c) => c.id === openId) : undefined;
  const go = (id: string | null) => router.push(id ? `/threads?t=${encodeURIComponent(id)}` : "/threads");

  // Opening a thread, or a reply landing while it is open, marks it read.
  useEffect(() => {
    if (open) markRead(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the open thread or its last activity changes
  }, [open?.id, open?.updated]);

  // ⌘K / Ctrl+K focuses the reply box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const startThread = (text: string, to: Lane) => {
    const id = newThreadId();
    void send({ id, title: text.slice(0, 48), lane: to, status: "waiting", updated: new Date().toISOString(), messages: [] }, text);
    router.push(`/threads?t=${id}`);
  };
  const reply = (text: string) => {
    if (!open) return startThread(text, lane);
    // The approvals record is not a chat: a message typed there starts a new Felix thread.
    if (open.id === ACTIONS_CONVERSATION) return startThread(text, "felix");
    void send(open, text);
  };

  const showThread = openId !== null;
  const groups = groupByLane(all, only);
  const present = lanesIn(all);
  const waiting = all.filter((c) => stateOf(c) === "waiting").length;
  const chip = (id: Lane | "all", label: string) => (
    <button key={id} type="button" aria-pressed={only === id} onClick={() => setOnly(id)}
      className={`h-7 shrink-0 rounded-full border px-3 text-[12px] transition-colors ${only === id ? "border-accent-line/60 bg-hover text-ink" : "border-line-strong text-ink-3 hover:text-ink"}`}>
      {label}
    </button>
  );

  return (
    <div className="mx-auto flex h-[calc(100dvh-56px-78px-env(safe-area-inset-bottom))] w-full max-w-[1400px] gap-5 px-[18px] pb-3 md:h-[calc(100dvh-56px)] md:px-7 md:pb-6">
      {/* Thread list. On a phone it is the whole page until a thread opens. */}
      <aside aria-label="Threads" className={`${showThread ? "hidden md:flex" : "flex"} min-h-0 w-full flex-col md:w-[300px] md:shrink-0 lg:w-[340px]`}>
        <FelixNow threads={all} />
        <div className="flex items-center justify-between gap-2 pb-2.5">
          <span className="text-[12px] text-ink-3">
            {all.length ? `${all.length} ${all.length === 1 ? "thread" : "threads"}${waiting ? ` · ${waiting} waiting` : ""}` : ""}
          </span>
          <button type="button" onClick={() => go("new")} className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white">
            <Plus width={14} height={14} strokeWidth={2} aria-hidden /> New thread
          </button>
        </div>
        {present.length > 1 && (
          <div className="flex flex-wrap gap-1.5 pb-3" role="group" aria-label="Filter by lane">
            {chip("all", "All")}
            {present.map((l) => chip(l, LANE_LABEL[l]))}
          </div>
        )}
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2">
          {groups.length === 0 ? (
            <p className="px-2 py-6 text-[13px] leading-relaxed text-ink-3">
              {error ? error.message : loading ? "Loading threads…" : "No threads yet. Every message you send starts one, filed under its lane."}
            </p>
          ) : groups.map(({ lane: l, threads }) => (
            <section key={l} aria-label={`${LANE_LABEL[l]} threads`} className="mb-4 last:mb-0">
              <h2 className="px-2.5 pb-1 text-[11.5px] font-normal text-ink-3">{LANE_LABEL[l]} · {threads.length}</h2>
              <ul className="flex flex-col gap-px">
                {threads.map((c) => {
                  const state = stateOf(c);
                  const unread = !!seen && c.id !== openId && isUnread(c, seen);
                  const active = c.id === openId;
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => go(c.id)} aria-current={active ? "true" : undefined}
                        className={`grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-2 text-left transition-colors ${active ? "bg-hover" : "hover:bg-hover/60"}`}>
                        <span className={`flex min-w-0 items-center gap-2 text-[13.5px] text-ink ${unread ? "font-medium" : ""}`}>
                          {unread && <span role="img" aria-label="Unread" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-text" />}
                          <span className="truncate">{c.title || "Untitled thread"}</span>
                        </span>
                        <span className="text-right font-mono text-[11px] leading-[20px] text-ink-3">{ago(c.updated)}</span>
                        <span className="truncate text-[12.5px] text-ink-3">{preview(c) || "No messages yet"}</span>
                        <span className={`flex items-center justify-end gap-1.5 text-[11.5px] ${state === "waiting" ? "text-accent-text" : state === "failed" ? "text-st-fail" : "text-ink-3"}`}>
                          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${STATE_STYLE[state]}`} />
                          {state}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </aside>

      {/* The open thread, or a new one. */}
      <section aria-label={open ? `Thread: ${open.title}` : "New thread"} className={`${showThread ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-card`}>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line pl-2 pr-3 md:pl-4">
          <Link href="/threads" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-2 transition-colors hover:bg-hover hover:text-ink md:hidden" aria-label="All threads">
            <ChevronLeft width={18} height={18} aria-hidden />
          </Link>
          <h1 className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{open ? open.title || "Untitled thread" : "New thread"}</h1>
          {open && <LaneTag lane={laneOf(open.lane)} />}
          {mainSession && (
            <a href={mainSession} target="_blank" rel="noopener noreferrer" className="hidden h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[12.5px] text-ink transition-colors hover:bg-hover sm:inline-flex">
              Open in Claude <ArrowUpRight width={13} height={13} aria-hidden />
            </a>
          )}
        </header>

        {open ? (
          <Stream thread={open} onRetry={(t) => send(open, t)} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
            {openId && openId !== "new" && !loading ? (
              <p className="max-w-[36ch] text-[13.5px] leading-relaxed text-ink-2">This thread is not in History any more. <Link href="/threads" className="text-accent-text underline decoration-line-strong underline-offset-4">See all threads</Link></p>
            ) : (
              <>
                <p className="text-[15px] text-ink">Start a thread</p>
                <p className="mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-ink-3">Pick a lane and ask. Felix answers here, and your replies stay in this thread.</p>
              </>
            )}
          </div>
        )}

        <div className="shrink-0 border-t border-line px-3 pb-3 pt-2.5 md:px-4 md:pb-4">
          <div className="mx-auto w-full max-w-[720px]">
            {open?.id === ACTIONS_CONVERSATION ? (
              <p className="mb-2 text-center text-[12px] text-ink-3">This is the record of approvals. A message here starts a new Felix thread.</p>
            ) : (
              <LanePicker lane={open ? laneOf(open.lane) : lane} locked={!!open} onChange={setLane} />
            )}
            <InputBar ref={input} busy={!!open?.streaming} listening={false} onSend={reply} placeholder={open ? "Reply…" : "Ask anything…"} />
          </div>
        </div>
      </section>
    </div>
  );
}

/** The messages of one thread: hers on the right, Felix's as readable text with markdown. */
function Stream({ thread, onRetry }: { thread: Thread; onRetry: (text: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const last = thread.messages.at(-1);
  // Follows the newest line as replies arrive.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.id, thread.messages.length, last?.text, last?.status]);
  // A saved thread still waiting (sent from another device or before a reload) has no reply slot here, so say so.
  const waitingSaved = thread.status === "waiting" && last?.role === "user" && !thread.streaming;

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-6">
      <ol className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
        {thread.messages.map((m, i) =>
          m.role === "user" ? (
            <li key={i} className="flex flex-col items-end">
              <p className="max-w-[85%] whitespace-pre-line break-words rounded-2xl rounded-br-md border border-line-strong bg-hover px-3.5 py-2 text-[14px] leading-relaxed text-ink">{m.text}</p>
              {m.at && <span className="mt-1 pr-1 font-mono text-[10.5px] text-ink-3">{timeOf(m.at)}</span>}
            </li>
          ) : (
            <li key={i} className="flex flex-col items-start">
              <span className="mb-1 flex items-center gap-2 text-[11.5px]">
                <span className="font-medium text-accent-text">Felix</span>
                {m.at && m.text && <span className="font-mono text-[10.5px] text-ink-3">{timeOf(m.at)}</span>}
              </span>
              {m.text ? (
                <div className={`max-w-[68ch] break-words text-[14.5px] leading-relaxed [&>*+p]:mt-2 [&>h3:first-child]:mt-0 ${m.error ? "text-st-fail" : "text-ink"}`}
                  dangerouslySetInnerHTML={{ __html: toHtml(m.text, "", () => false) }} />
              ) : (
                <Pending m={m} since={thread.updated} />
              )}
              {thread.streaming && i === thread.messages.length - 1 && m.text && (
                <span aria-hidden className="mt-1 inline-block h-[14px] w-[2px] bg-accent-text" style={{ animation: "caret-blink 1s steps(1) infinite" }} />
              )}
              {m.href && <SessionLink href={m.href} text={m.linkText} />}
              {m.retry && (
                <button type="button" onClick={() => onRetry(m.retry!)} className="mt-2 text-[13px] text-accent-text underline decoration-line-strong underline-offset-4 hover:text-ink">
                  Try again
                </button>
              )}
            </li>
          ),
        )}
        {waitingSaved && (
          <li className="flex items-start gap-2 text-[13.5px] text-ink-2">
            <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-st-wait" />
            Waiting for Felix · sent {ago(thread.updated)}. The answer appears here.
          </li>
        )}
      </ol>
    </div>
  );
}
