"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { conversations, laneOf, useSource } from "@/data";
import { modeOf, useSettings } from "@/lib/settings";
import type { Conversation, Lane } from "@/data";
import { Orb, type OrbState } from "@/components/orb/Orb";
import { ActionNeededCard, SubagentsCard } from "./Cards";
import { ConversationPanel, type Msg } from "./ConversationPanel";
import { Hero } from "./Hero";
import { InputBar } from "./InputBar";
import { LanePicker } from "./lanes";

const STATES: OrbState[] = ["idle", "listening", "thinking", "speaking"];
const ACTIONS_CONVERSATION = "dashboard-actions";
const VOICE_DEMO = "What is on my schedule today?";

export function Home() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [listening, setListening] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [forced, setForced] = useState<OrbState | null>(null);
  /** The lane of the open thread, or where a new thread will go (Felix by default). */
  const [lane, setLane] = useState<Lane>("felix");

  const input = useRef<HTMLInputElement>(null);
  const panelWrap = useRef<HTMLDivElement>(null);
  const formWrap = useRef<HTMLDivElement>(null);
  const level = useRef(0);
  /** The send that is still streaming (owns the input and the orb). */
  const abort = useRef<AbortController | null>(null);
  /** Cloud messages already saved and waiting for their reply: each keeps its own poll until the reply lands. */
  const polls = useRef(new Set<AbortController>());
  const nextKey = useRef(0);
  const micTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const convoId = useRef(`c${Date.now()}`);
  const laneRef = useRef<Lane>("felix");
  const sendRef = useRef<(t: string, voice?: boolean) => void>(() => {});

  // ?orb=thinking pins the orb state (used for design review).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("orb") as OrbState | null;
    if (q && STATES.includes(q)) setForced(q);
  }, []);

  // ⌘K / Ctrl+K focuses the input. Esc collapses the conversation.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Click outside the panel and the input collapses it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelWrap.current?.contains(t) || formWrap.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Mock voice volume while speaking.
  useEffect(() => {
    if (orbState !== "speaking") return;
    let t = 0;
    const id = setInterval(() => {
      t += 0.09;
      level.current = Math.max(0, Math.min(1, 0.45 + 0.35 * Math.sin(t * 7) + 0.2 * Math.sin(t * 17.3) * Math.random()));
    }, 60);
    return () => clearInterval(id);
  }, [orbState]);

  /** Stops every reply this view is waiting for (leaving the conversation; History still gets them). */
  const stopAll = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    polls.current.forEach((c) => c.abort());
    polls.current.clear();
  }, []);

  useEffect(
    () => () => {
      stopAll();
      if (micTimer.current) clearTimeout(micTimer.current);
    },
    [stopAll],
  );

  const send = useCallback(async (text: string, voice = false) => {
    // Only a reply still streaming is stopped; messages already saved keep waiting for their own replies.
    abort.current?.abort();
    // "Approvals and retries" is a record, not a chat: a message typed while it is open starts a new conversation.
    if (convoId.current === ACTIONS_CONVERSATION) {
      stopAll();
      convoId.current = `c${Date.now()}`;
      setMessages([]);
      setLane("felix");
    }
    const ctl = new AbortController();
    abort.current = ctl;
    const key = nextKey.current++;
    setView("chat");
    setOpen(true);
    setStreaming(true);
    setOrbState("thinking");
    let reply = "";
    let failed = false;
    setMessages((m) => [...m, { role: "user", text }, { role: "felix", text: "", key }]);
    // Each send writes only to its own reply slot, however many messages come after it.
    const patch = (p: Partial<Msg>) => setMessages((m) => m.map((x) => (x.key === key ? { ...x, ...p } : x)));
    try {
      for await (const chunk of conversations.ask(text, ctl.signal, convoId.current, laneRef.current)) {
        if (typeof chunk !== "string") {
          patch({ status: chunk.text, href: chunk.href, linkText: chunk.linkText });
          if (chunk.waiting && abort.current === ctl) {
            // Saved: the answer comes later, so the input is free and the orb rests meanwhile.
            abort.current = null;
            polls.current.add(ctl);
            setStreaming(false);
            setOrbState("idle");
          }
          continue;
        }
        if (reply === "" && voice) setOrbState("speaking");
        reply += chunk;
        patch({ text: reply, status: undefined, href: undefined, linkText: undefined });
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      failed = true;
      const e = err as Error & { href?: string; retry?: boolean };
      patch({ text: reply ? `${reply}\n\n${e.message}` : e.message || "Could not reach Felix.", error: true, status: undefined, href: e.href, retry: e.retry ? text : undefined });
    } finally {
      polls.current.delete(ctl);
    }
    // A send that was waiting no longer owns the input; only the current streaming one resets it.
    if (abort.current === ctl) {
      abort.current = null;
      setStreaming(false);
      setOrbState("idle");
    }
    if (!failed) {
      setMessages((all) => {
        const convo: Conversation = {
          id: convoId.current,
          title: all.find((x) => x.role === "user")?.text.slice(0, 48) ?? "Conversation",
          lane: laneRef.current,
          status: "answered",
          updated: new Date().toISOString(),
          messages: all.filter((x) => x.text),
        };
        void conversations.save(convo).catch(() => {});
        return all;
      });
    }
  }, [stopAll]);
  sendRef.current = send;
  laneRef.current = lane;

  const toggleMic = () => {
    if (listening) {
      if (micTimer.current) clearTimeout(micTimer.current);
      setListening(false);
      setOrbState("idle");
      return;
    }
    setListening(true);
    setOrbState("listening");
    // Demo only: Phase 4 replaces this with local speech-to-text.
    micTimer.current = setTimeout(() => {
      setListening(false);
      sendRef.current(VOICE_DEMO, true);
    }, 3200);
  };

  const newConversation = () => {
    stopAll();
    convoId.current = `c${Date.now()}`;
    setMessages([]);
    setLane("felix");
    setStreaming(false);
    setOrbState("idle");
    setView("chat");
    input.current?.focus();
  };

  const pick = (c: Conversation) => {
    stopAll();
    setStreaming(false);
    setOrbState("idle");
    convoId.current = c.id;
    setLane(laneOf(c.lane));
    setMessages(c.messages.map((m) => ({ ...m })));
    setView("chat");
  };

  const hasConvo = messages.length > 0;
  const { data: mainSession } = useSource(() => conversations.sessionLink(), "conversations");
  // Voice is not built yet (Phase 4): its mic demo and "Hey Felix" hint only show with Demo data.
  const voiceDemo = modeOf(useSettings(), "conversations") === "mock";
  const shown = forced ?? orbState;

  return (
    <div className="relative mx-auto flex w-full flex-1 flex-col px-[18px] pb-8 md:h-[calc(100dvh-56px)] md:flex-none md:px-8 md:pb-[59px]">
      <Hero />

      {/* The switchyard: only here while something is running or waiting on her. Top-left on wide screens, above the chat on narrow ones. */}
      <div className="z-10 mt-3 flex flex-col gap-3 empty:hidden lg:absolute lg:left-8 lg:top-1 lg:mt-0 lg:w-[290px]">
        <SubagentsCard />
        <ActionNeededCard />
      </div>

      <div className="relative -mx-[18px] mt-1 h-[250px] shrink-0 md:mx-auto md:h-auto md:min-h-[260px] md:w-full md:max-w-[1000px] md:flex-1">
        <div
          className="absolute inset-0 origin-[50%_30%]"
          style={{
            transform: open ? "translateY(-12%) scale(0.64)" : "none",
            opacity: open ? 0.85 : 1,
            transition: "transform 650ms var(--ease-out-expo), opacity 500ms var(--ease-out-expo)",
          }}
        >
          <Orb state={shown} levelRef={level} className="absolute inset-0" />
        </div>
        <div ref={panelWrap} className="pointer-events-none absolute inset-x-[18px] bottom-2 top-0 md:inset-x-0 md:bottom-3">
          <ConversationPanel open={open} view={view} lane={lane} messages={messages} streaming={streaming} onView={setView} onClose={() => setOpen(false)} onNew={newConversation} onPick={pick} onRetry={(t) => send(t)} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[640px] shrink-0">
        <div ref={formWrap}>
          <LanePicker lane={lane} locked={hasConvo} onChange={setLane} />
          <InputBar
            ref={input}
            busy={streaming}
            listening={listening}
            onSend={(t) => send(t)}
            onMic={voiceDemo ? toggleMic : undefined}
            onHistory={() => {
              setView("history");
              setOpen(true);
            }}
          />
        </div>
        <div className="mt-[9px] flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[12px] text-ink-3">
          <span className="hidden md:inline">
            {voiceDemo ? "Say “Hey Felix” or press" : "Press"} <kbd className="ml-0.5 rounded border border-line-strong px-1.5 py-px font-mono text-[10px] text-ink-2">⌘K</kbd>
          </span>
          {hasConvo && !open && (
            <button type="button" onClick={() => setOpen(true)} className="text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink">
              Show conversation
            </button>
          )}
          {mainSession && (
            // The instant path to Felix: its main session in the Claude app.
            <a href={mainSession} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] text-ink transition-colors hover:bg-hover">
              Open in Claude <ArrowUpRight width={14} height={14} aria-hidden />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
