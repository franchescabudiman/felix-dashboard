"use client";
import { ArrowUpRight, ChevronDown, ChevronLeft, Clock, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { conversations, useSource } from "@/data";
import { LANE_LABEL, LANES, laneOf } from "@/data";
import type { Conversation, Lane } from "@/data";
import { formatAgo, newestFirst } from "@/lib/time";
import { LaneTag } from "./lanes";

export interface Msg {
  role: "user" | "felix";
  text: string;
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

interface Props {
  open: boolean;
  view: "chat" | "history";
  /** The open thread's lane (or the lane a new message will go to). */
  lane: Lane;
  messages: Msg[];
  streaming: boolean;
  onView: (v: "chat" | "history") => void;
  onClose: () => void;
  onNew: () => void;
  onPick: (c: Conversation) => void;
  onRetry: (text: string) => void;
}

/** A clear button, on its own line: opening Felix in Claude is the instant path while a message waits. */
const SessionLink = ({ href, text = "Open session" }: { href: string; text?: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="mt-2 flex h-8 w-fit items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] text-ink transition-colors hover:bg-hover">
    {text} <ArrowUpRight width={14} height={14} aria-hidden />
  </a>
);

export function ConversationPanel({ open, view, lane, messages, streaming, onView, onClose, onNew, onPick, onRetry }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const { data: past, error } = useSource(() => conversations.history(), "conversations");
  const [only, setOnly] = useState<Lane | "all">("all");

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = view === "chat" ? el.scrollHeight : 0; // chat follows the newest line; history starts at the top
  }, [messages, view, open]);

  return (
    <section
      aria-label="Conversation"
      aria-hidden={!open}
      inert={!open}
      className={`absolute inset-x-0 bottom-0 z-10 mx-auto flex ${view === "history" ? "max-h-[min(300px,100%)] md:max-h-[min(400px,100%)]" : "max-h-[min(200px,100%)] md:max-h-[min(270px,100%)]"} w-full max-w-[640px] flex-col rounded-xl border border-line-strong bg-pop/95 shadow-[0_24px_48px_-16px_rgba(0,0,0,0.8)]`}
      style={{
        opacity: open ? 1 : 0,
        transform: open ? "translateY(0)" : "translateY(28px)",
        pointerEvents: open ? "auto" : "none",
        transition: "opacity 420ms var(--ease-out-expo), transform 520ms var(--ease-out-expo)",
      }}
    >
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3.5">
        {view === "history" ? (
          <button type="button" onClick={() => onView("chat")} className="flex items-center gap-1 text-[12.5px] text-ink-2 transition-colors hover:text-ink">
            <ChevronLeft width={15} height={15} aria-hidden /> Back
          </button>
        ) : (
          <span className="font-mono text-[11.5px] text-ink-3">{streaming ? `${LANE_LABEL[lane]} · replying` : LANE_LABEL[lane]}</span>
        )}
        <div className="flex items-center gap-1">
          <button type="button" onClick={onNew} className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-ink-2 transition-colors hover:bg-hover hover:text-ink">
            <Plus width={13} height={13} aria-hidden /> New
          </button>
          {view === "chat" && (
            <button type="button" onClick={() => onView("history")} className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-ink-2 transition-colors hover:bg-hover hover:text-ink">
              <Clock width={13} height={13} aria-hidden /> History
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Collapse conversation" className="grid h-7 w-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-hover hover:text-ink">
            <ChevronDown width={16} height={16} aria-hidden />
          </button>
        </div>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
        {view === "chat" ? (
          messages.length === 0 ? <p className="text-[13px] text-ink-3">New conversation. Ask below.</p> :
          <ol className="flex flex-col gap-3 text-[14px] leading-relaxed">
            {messages.map((m, i) => (
              <li key={i} className={`whitespace-pre-line ${m.role === "user" ? "text-ink-3" : m.error ? "text-st-fail" : m.status && !m.text ? "text-ink-2" : "text-ink"}`}>
                {m.text || m.status}
                {m.href && <SessionLink href={m.href} text={m.linkText} />}
                {m.retry && (
                  <button type="button" onClick={() => onRetry(m.retry!)} className="ml-1.5 text-accent-text underline decoration-line-strong underline-offset-4 hover:text-ink">
                    Try again
                  </button>
                )}
                {m.role === "felix" && streaming && i === messages.length - 1 && (
                  <span aria-hidden className="ml-0.5 inline-block h-[14px] w-[2px] translate-y-[2px] bg-accent-text" style={{ animation: "caret-blink 1s steps(1) infinite" }} />
                )}
              </li>
            ))}
          </ol>
        ) : past?.length ? (
          <Threads past={past} only={only} onOnly={setOnly} onPick={onPick} />
        ) : (
          <p className="text-[13px] text-ink-3">{error ? error.message : "No past conversations yet."}</p>
        )}
      </div>
    </section>
  );
}

/** Threads newest first, grouped by lane (the lane with the latest activity first); the chips narrow to one lane. */
function Threads({ past, only: picked, onOnly, onPick }: { past: Conversation[]; only: Lane | "all"; onOnly: (l: Lane | "all") => void; onPick: (c: Conversation) => void }) {
  const at = (c: Conversation) => Date.parse(c.updated) || 0;
  // Only lanes that have threads get a tab; a picked lane that has emptied falls back to All.
  const present = LANES.filter((l) => past.some((c) => laneOf(c.lane) === l));
  const only = picked === "all" || present.includes(picked) ? picked : "all";
  // Same-time threads keep the order they came in.
  const keep = () => 0;
  const shown = newestFirst(
    present.filter((l) => only === "all" || l === only).map((l) => ({ lane: l, threads: newestFirst(past.filter((c) => laneOf(c.lane) === l), (c) => c.updated, keep) })),
    (g) => g.threads[0].updated, keep);
  const chip = (id: Lane | "all", label: string) => (
    <button key={id} type="button" aria-pressed={only === id} onClick={() => onOnly(id)}
      className={`h-7 shrink-0 rounded-full border px-3 text-[12px] transition-colors ${only === id ? "border-accent-line/60 bg-hover text-ink" : "border-line-strong text-ink-3 hover:text-ink"}`}>
      {label}
    </button>
  );
  return (
    <>
      <div className="-mt-1 mb-2 flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter by lane">
        {chip("all", "All")}
        {present.map((l) => chip(l, LANE_LABEL[l]))}
      </div>
      {shown.map(({ lane, threads }) => (
        <section key={lane} aria-label={`${LANE_LABEL[lane]} threads`} className="mb-2 last:mb-0">
          {only === "all" && present.length > 1 && <h3 className="mb-0.5 mt-1 text-[11.5px] font-normal text-ink-3">{LANE_LABEL[lane]} · {threads.length}</h3>}
          <ul className="-mx-2 flex flex-col">
            {threads.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onPick(c)} className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-[13.5px] transition-colors hover:bg-hover">
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  <LaneTag lane={laneOf(c.lane)} />
                  <span className={`flex w-[68px] shrink-0 items-center gap-1.5 text-[11.5px] ${c.status === "waiting" ? "text-accent-text" : "text-ink-3"}`}>
                    <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${c.status === "waiting" ? "bg-st-wait" : "bg-st-done"}`} />
                    {c.status === "waiting" ? "waiting" : "answered"}
                  </span>
                  <span className="w-[62px] shrink-0 text-right font-mono text-[11px] text-ink-3">{formatAgo(Date.now() - at(c))}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
