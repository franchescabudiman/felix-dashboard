"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { conversations, useSource } from "@/data";
import { modeOf, useSettings } from "@/lib/settings";
import type { Lane } from "@/data";
import { Orb, type OrbState } from "@/components/orb/Orb";
import { newThreadId, send, useLiveThreads } from "@/components/threads/store";
import { ActionNeededCard, SubagentsCard } from "./Cards";
import { Hero } from "./Hero";
import { InputBar } from "./InputBar";
import { LanePicker } from "./lanes";

const STATES: OrbState[] = ["idle", "listening", "thinking", "speaking"];
const VOICE_DEMO = "What is on my schedule today?";

/** Home: the orb and one input. Sending starts a thread and opens it in Threads, so chat never covers the orb. */
export function Home() {
  const router = useRouter();
  const [listening, setListening] = useState(false);
  const [forced, setForced] = useState<OrbState | null>(null);
  /** Where a new thread goes (Felix by default). */
  const [lane, setLane] = useState<Lane>("felix");
  const live = useLiveThreads();

  const input = useRef<HTMLInputElement>(null);
  const level = useRef(0);
  const micTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ?orb=thinking pins the orb state (used for design review).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("orb") as OrbState | null;
    if (q && STATES.includes(q)) setForced(q);
  }, []);

  // ⌘K / Ctrl+K focuses the input.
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

  useEffect(() => () => {
    if (micTimer.current) clearTimeout(micTimer.current);
  }, []);

  // The orb shows Felix working: thinking while any reply streams in, speaking while a voice reply does.
  const streaming = live.filter((t) => t.streaming);
  const orbState: OrbState = listening ? "listening"
    : streaming.some((t) => t.voice && t.messages.at(-1)?.text) ? "speaking"
    : streaming.length ? "thinking" : "idle";
  const shown = forced ?? orbState;

  // Mock voice volume while speaking.
  useEffect(() => {
    if (shown !== "speaking") return;
    let t = 0;
    const id = setInterval(() => {
      t += 0.09;
      level.current = Math.max(0, Math.min(1, 0.45 + 0.35 * Math.sin(t * 7) + 0.2 * Math.sin(t * 17.3) * Math.random()));
    }, 60);
    return () => clearInterval(id);
  }, [shown]);

  const start = (text: string, voice = false) => {
    const id = newThreadId();
    void send({ id, title: text.slice(0, 48), lane, status: "waiting", updated: new Date().toISOString(), messages: [] }, text, voice);
    router.push(`/threads?t=${id}`);
  };

  const toggleMic = () => {
    if (listening) {
      if (micTimer.current) clearTimeout(micTimer.current);
      setListening(false);
      return;
    }
    setListening(true);
    // Demo only: Phase 4 replaces this with local speech-to-text.
    micTimer.current = setTimeout(() => {
      setListening(false);
      start(VOICE_DEMO, true);
    }, 3200);
  };

  const { data: mainSession } = useSource(() => conversations.sessionLink(), "conversations");
  // Voice is not built yet (Phase 4): its mic demo and "Hey Felix" hint only show with Demo data.
  const voiceDemo = modeOf(useSettings(), "conversations") === "mock";
  const waiting = live.filter((t) => t.status === "waiting").length;

  return (
    <div className="relative mx-auto flex w-full flex-1 flex-col px-[18px] pb-8 md:h-[calc(100dvh-56px)] md:flex-none md:px-8 md:pb-[59px]">
      <Hero />

      {/* The switchyard: only here while something is running or waiting on her. Top-left on wide screens, above the orb on narrow ones. */}
      <div className="z-10 mt-3 flex flex-col gap-3 empty:hidden xl:absolute xl:left-8 xl:top-1 xl:mt-0 xl:w-[260px]">
        <SubagentsCard />
        <ActionNeededCard />
      </div>

      <div className="relative -mx-[18px] mt-1 h-[250px] shrink-0 md:mx-auto md:h-auto md:min-h-[260px] md:w-full md:max-w-[1000px] md:flex-1">
        <Orb state={shown} levelRef={level} className="absolute inset-0" />
      </div>

      <div className="mx-auto w-full max-w-[640px] shrink-0">
        <LanePicker lane={lane} locked={false} onChange={setLane} />
        <InputBar
          ref={input}
          busy={false}
          listening={listening}
          onSend={(t) => start(t)}
          onMic={voiceDemo ? toggleMic : undefined}
          onHistory={() => router.push("/threads")}
        />
        <div className="mt-[9px] flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[12px] text-ink-3">
          <span className="hidden md:inline">
            {voiceDemo ? "Say “Hey Felix” or press" : "Press"} <kbd className="ml-0.5 rounded border border-line-strong px-1.5 py-px font-mono text-[10px] text-ink-2">⌘K</kbd>
          </span>
          <Link href="/threads" className="text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink">
            {waiting ? `Threads · ${waiting} waiting` : "All threads"}
          </Link>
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
