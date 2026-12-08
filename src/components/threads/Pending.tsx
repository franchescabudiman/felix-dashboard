"use client";
import { useEffect, useState } from "react";
import { felixNow, progressLine, type Phase } from "@/lib/threads";
import type { Msg } from "./store";

const DOT: Record<Phase | "idle", string> = { waiting: "bg-st-wait", working: "bg-st-run motion-safe:animate-pulse", done: "bg-st-done", error: "bg-st-fail", idle: "bg-st-done" };

/** The time, redrawn every second while `on`. */
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** Under a message Felix has not answered: waiting to start, working on a step, done, or error, with the time waited. */
export function Pending({ m, since }: { m: Msg; since: string }) {
  const now = useNow(m.progress !== undefined);
  if (m.progress === undefined) {
    // No progress channel (demo data): the plain line.
    return (
      <p className="flex items-start gap-2 text-[13.5px] leading-relaxed text-ink-2" role="status">
        <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-st-run" />
        {m.status ?? "Felix is on it…"}
      </p>
    );
  }
  const l = progressLine(m.progress, since, now);
  return (
    <div>
      <p className={`flex items-start gap-2 text-[13.5px] leading-relaxed ${l.phase === "error" ? "text-st-fail" : "text-ink-2"}`}>
        <span aria-hidden className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${DOT[l.phase]}`} />
        <span>
          <span role="status">{l.label}</span>
          {l.detail.map((d) => <span key={d} className="font-mono text-[12px] text-ink-3"> · {d}</span>)}
        </span>
      </p>
      {/* Until Felix reports anything, the older line says how it was sent (woken, or saved for its next turn). */}
      {!m.progress && m.status && <p className="mt-1 max-w-[56ch] pl-3.5 text-[12px] leading-relaxed text-ink-3">{m.status}</p>}
    </div>
  );
}

/** Felix as a whole: idle, or what the busiest waiting thread says. */
export function FelixNow({ threads }: { threads: Parameters<typeof felixNow>[0] }) {
  const f = felixNow(threads, useNow(threads.some((c) => c.status === "waiting" || c.streaming)));
  return (
    <p className="mb-2.5 flex h-7 items-center gap-2 rounded-full border border-line px-3 text-[12px] text-ink-2" role="status" title={f.phase === "idle" ? "No message from this dashboard is waiting for Felix" : undefined}>
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[f.phase]}`} />
      <span className="min-w-0 truncate">{f.phase === "idle" ? "No messages waiting" : f.label}</span>
      {f.count > 1 && <span className="ml-auto shrink-0 font-mono text-[11px] text-ink-3">{f.count} threads</span>}
    </p>
  );
}
