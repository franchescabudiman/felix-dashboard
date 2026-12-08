"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { approvals, subagents, useSource } from "@/data";
import type { Approval } from "@/data";
import { formatElapsed } from "@/lib/time";

/** The two switchyard cards: small, top-left of Home, and absent (no empty state) when there is nothing to show. */
function Card({ title, corner, children }: { title: string; corner?: ReactNode; children: ReactNode }) {
  return (
    <section className="anim-rise flex flex-col rounded-xl border border-line bg-card p-3.5">
      <header className="mb-2.5 flex min-h-6 items-center justify-between text-[12px] text-ink-3">
        <h2 className="font-normal">{title}</h2>
        <span className="flex items-center gap-1">{corner}</span>
      </header>
      {children}
    </section>
  );
}

/** What a decision will do, shown on the confirm tap. With options it names the chosen one and what Felix is told. */
export function willDo(a: Approval, choice?: string) {
  const o = choice && a.options?.find((x) => x.key === choice);
  if (!o) return a.action;
  const money = a.amount ? ` Amount: $${a.amount.toLocaleString("en-US")}.` : "";
  const tags = [a.origin === "swify" && "Swify", `choice ${o.key}`].filter(Boolean).join(", ");
  return `Option ${o.key} · ${o.label.replace(/[.!?]*$/, ".")}${money} Tells Felix "Approved ${a.id} (${tags})".`;
}

/** One button per option ("A · Research another route"); Felix's recommended one is marked. */
export function OptionList({ a, onPick, disabled }: { a: Approval; onPick: (key: string) => void; disabled?: boolean }) {
  return (
    <ul className="flex flex-col gap-2" aria-label="Options">
      {a.options!.map((o) => (
        <li key={o.key}>
          <button type="button" disabled={disabled} onClick={() => onPick(o.key)}
            className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-[13px] transition-colors hover:bg-hover disabled:opacity-60 ${a.recommended === o.key ? "border-accent-line/60" : "border-line-strong"}`}>
            <span className="min-w-0">{o.key} · {o.label}</span>
            {a.recommended === o.key && <span className="shrink-0 text-[11.5px] text-accent-text">Recommended</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Cloud: what is true about a decision saved in Felix's repo, and no more. */
export const SavedText = ({ a }: { a: Approval }) => {
  const word = a.saved?.decision === "approved" ? "Approved" : "Rejected";
  return a.saved?.pickedUp ? <>{word}. Felix picked it up.</> : <>{word} and saved. Felix sees it at its next turn.</>;
};

const NAV_BTN = "grid h-6 w-6 place-items-center rounded-md text-ink-2 transition-colors hover:bg-hover hover:text-ink";
const PRIMARY = "h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white disabled:opacity-60";

/** One approval at a time, with ‹ › to move through the rest. Renders nothing when nothing needs her. */
export function ActionNeededCard() {
  const { data } = useSource(() => approvals.pending(), "approvals");
  const [selected, setSelected] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [choice, setChoice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ id: string; title: string; text: string } | null>(null);
  // Cloud decisions stay listed as "saved" until Felix picks them up; items that still need her come first.
  const items = [...(data?.filter((a) => !a.saved) ?? []), ...(data?.filter((a) => a.saved) ?? [])];
  const top = items.find((a) => a.id === selected) ?? items[0];
  const at = top ? items.indexOf(top) : 0;
  const go = (to: number) => {
    setSelected(items[(to + items.length) % items.length].id);
    setConfirming(false);
    setChoice(undefined);
  };

  const decide = async (a: Approval, decision: "approved" | "rejected", resend = false) => {
    setBusy(true);
    try {
      setNote({ id: a.id, title: a.title, text: await approvals.decide(a.id, decision, resend, decision === "approved" && !resend ? choice : undefined) });
    } catch (e) {
      setNote({ id: a.id, title: a.title, text: (e as Error).message });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };
  // An item's own sending or failed state replaces its note; a note about another item names that item.
  const own = note && data?.find((a) => a.id === note.id);
  const noteText = !note || own?.sending || own?.unsent || own?.saved ? "" : note.id === top?.id ? note.text : `${note.title}: ${note.text}`;

  if (!top) return null;
  return (
    <Card
      title="Action needed"
      corner={
        items.length > 1 && (
          <>
            <span className="tabular mr-1 text-ink-2" aria-live="polite">{at + 1} of {items.length}</span>
            <button type="button" aria-label="Previous item" onClick={() => go(at - 1)} className={NAV_BTN}><ChevronLeft width={15} height={15} aria-hidden /></button>
            <button type="button" aria-label="Next item" onClick={() => go(at + 1)} className={NAV_BTN}><ChevronRight width={15} height={15} aria-hidden /></button>
          </>
        )
      }
    >
      {confirming ? (
        <div role="group" aria-label="Confirm approval">
          <p className="text-[14px] leading-snug">{willDo(top, choice)}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => decide(top, "approved")} disabled={busy} className={PRIMARY}>
              {top.amount ? `Confirm · $${top.amount.toLocaleString("en-US")}` : "Confirm"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <h3 className="text-[13.5px] font-normal leading-snug">{top.title}</h3>
          <p className="mt-1 text-[12.5px] text-ink-3">{top.summary}</p>
          {top.sending && <p role="status" className="mt-1 text-[12.5px] text-accent-text">Sending to Felix. The reply goes to History.</p>}
          {top.unsent && <p role="alert" className="mt-1 text-[12.5px] text-st-fail">{top.unsent.error}</p>}
          {top.saved && <p role="status" className="mt-1 text-[12.5px] text-accent-text"><SavedText a={top} /></p>}
          {noteText && <p role="status" className="mt-1 text-[12.5px] text-accent-text">{noteText}</p>}
          <div className="mt-3 flex gap-2">
            {!top.unsent && !top.sending && !top.saved && top.options?.length ? null : top.unsent ? (
              <button type="button" disabled={busy} onClick={() => decide(top, top.unsent!.decision, true)} className={PRIMARY}>Tell Felix again</button>
            ) : !top.sending && !top.saved && (
              <button type="button" onClick={() => setConfirming(true)} className={PRIMARY}>Approve</button>
            )}
            <Link href="/workflow#approvals" className="grid h-[30px] place-items-center rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">
              Review
            </Link>
          </div>
          {!top.unsent && !top.sending && !top.saved && !!top.options?.length && (
            <div className="mt-3">
              <OptionList a={top} disabled={busy} onPick={(k) => { setChoice(k); setConfirming(true); }} />
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** Re-renders now and then so elapsed times keep moving. */
function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Subagents running right now (agent, task, elapsed). Renders nothing when none is running. */
export function SubagentsCard() {
  const { data } = useSource(() => subagents.list(), "subagents");
  const now = useNow();
  const running = data?.filter((s) => s.status === "running") ?? [];
  if (!running.length) return null;
  return (
    <Card title="Subagents" corner={<span className="text-plum-bar">{running.length} running</span>}>
      <ul className="flex flex-col gap-2">
        {running.map((s) => (
          <li key={s.id} className="grid grid-cols-[8px_1fr_auto] items-start gap-x-2.5 text-[12.5px]">
            <span role="img" aria-label="running" className="mt-[5px] h-2 w-2 rounded-full bg-st-run shadow-[0_0_0_3px_rgba(154,103,240,0.22)]" />
            <span className="min-w-0">
              <span className="block truncate font-mono text-[11.5px]" title={s.name}>{s.name}</span>
              <span className="block truncate text-ink-2" title={s.task}>{s.task}</span>
            </span>
            <span className="tabular pt-px text-[12px] text-ink-3">{formatElapsed((now - new Date(s.startedAt).getTime()) / 1000)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
