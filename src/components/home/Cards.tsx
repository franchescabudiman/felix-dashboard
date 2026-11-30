"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { approvals, calendar, subagents, useSource } from "@/data";
import type { Approval, Subagent } from "@/data";
import { formatClock, formatElapsed } from "@/lib/time";

function Card({ title, corner, children, className = "" }: { title: string; corner?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`anim-rise flex flex-col md:min-h-[180px] rounded-xl border border-line bg-card p-[18px] ${className}`}>
      <header className="mb-3.5 flex items-baseline justify-between text-[12.5px] text-ink-3 md:text-[12px]">
        <h2 className="font-normal">{title}</h2>
        <span>{corner}</span>
      </header>
      {children}
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-ink-3">{children}</p>;
/** A real source's plain-English error, linked when it says where to fix it. */
const Problem = ({ error }: { error: Error & { href?: string } }) =>
  error.href ? <Quiet><Link href={error.href} className="underline decoration-line-strong underline-offset-4 hover:text-ink">{error.message}</Link></Quiet> : <Quiet>{error.message}</Quiet>;

export function UpNextCard() {
  const { data, error } = useSource(() => calendar.upNext(3), "calendar");
  return (
    <Card title="Up next" corner="Calendar" className="hidden md:flex" >
      {data?.length ? (
        <ul className="flex flex-col gap-[7px]">
          {data.map((c) => (
            <li key={c.id} className="grid grid-cols-[72px_1fr] items-baseline text-[13.5px]">
              <time dateTime={c.start} className={`tabular ${c.isNext ? "text-plum-bar" : "text-ink-3"}`}>
                {c.allDay ? "All day" : formatClock(new Date(c.start))}
              </time>
              <span className={c.isNext ? "text-ink" : "text-ink-2"}>{c.title}</span>
            </li>
          ))}
        </ul>
      ) : data ? (
        <Quiet>Nothing coming up.</Quiet>
      ) : error ? (
        <Problem error={error} />
      ) : null}
    </Card>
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

export function ApprovalCard() {
  const { data, error } = useSource(() => approvals.pending(), "approvals");
  const [confirming, setConfirming] = useState(false);
  const [choice, setChoice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ id: string; title: string; text: string } | null>(null);
  // Cloud decisions stay listed as "saved" until Felix picks them up; items that still need her come first.
  const open = data?.filter((a) => !a.saved) ?? [];
  const top = open[0] ?? data?.[0];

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

  return (
    <Card title="Needs approval" corner={open.length ? <span className="text-plum-bar">{open.length}</span> : undefined}>
      {top ? (
        confirming ? (
          <div role="group" aria-label="Confirm approval">
            <p className="text-[14px] leading-snug">{willDo(top, choice)}</p>
            <div className="mt-3.5 flex gap-2">
              <button type="button" onClick={() => decide(top, "approved")} disabled={busy} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white disabled:opacity-60">
                {top.amount ? `Confirm · $${top.amount.toLocaleString("en-US")}` : "Confirm"}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <h3 className="-mt-1 text-[13.5px] font-normal leading-snug">{top.title}</h3>
            <p className="mt-1 text-[12.5px] text-ink-3">{top.summary}</p>
            {top.sending && <p role="status" className="mt-1 text-[12.5px] text-accent-text">Sending to Felix. The reply goes to History.</p>}
            {top.unsent && <p role="alert" className="mt-1 text-[12.5px] text-st-fail">{top.unsent.error}</p>}
            {top.saved && <p role="status" className="mt-1 text-[12.5px] text-accent-text"><SavedText a={top} /></p>}
            {noteText && <p role="status" className="mt-1 text-[12.5px] text-accent-text">{noteText}</p>}
            <div className="mt-3 flex gap-2">
              {!top.unsent && !top.sending && !top.saved && top.options?.length ? null : top.unsent ? (
                <button type="button" disabled={busy} onClick={() => decide(top, top.unsent!.decision, true)} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white disabled:opacity-60">
                  Tell Felix again
                </button>
              ) : !top.sending && !top.saved && (
                <button type="button" onClick={() => setConfirming(true)} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white">
                  Approve
                </button>
              )}
              <Link href="/agent" className="grid h-[30px] place-items-center rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">
                Review
              </Link>
            </div>
            {!top.unsent && !top.sending && !top.saved && !!top.options?.length && (
              <div className="mt-3">
                <OptionList a={top} disabled={busy} onPick={(k) => { setChoice(k); setConfirming(true); }} />
              </div>
            )}
          </>
        )
      ) : data ? (
        <Quiet>{noteText || "Nothing waiting on you."}</Quiet>
      ) : error ? (
        <Problem error={error} />
      ) : null}
    </Card>
  );
}

const DOT: Record<Subagent["status"], string> = {
  running: "bg-st-run shadow-[0_0_0_3px_rgba(154,103,240,0.22)]",
  waiting: "bg-st-wait",
  done: "bg-st-done",
  failed: "bg-st-fail",
};
const STATUS_LABEL: Record<Subagent["status"], string> = { running: "running", waiting: "waiting", done: "done", failed: "failed" };

export function SubagentsCard() {
  const { data, error } = useSource(() => subagents.list(), "subagents");
  const active = data?.filter((s) => s.status === "running" || s.status === "waiting").length ?? 0;
  return (
    <Card title="Subagents" corner={data ? `${active} active` : undefined} className="md:col-span-1">
      {data?.length ? (
        <ul className="flex flex-col gap-[9px]">
          {data.map((s) => (
            <li key={s.id} className="grid grid-cols-[8px_76px_1fr_auto] items-center gap-x-2.5 text-[12.5px] md:grid-cols-[8px_88px_1fr_auto] md:gap-x-3 md:text-[13px]">
              <span role="img" aria-label={STATUS_LABEL[s.status]} className={`h-2 w-2 rounded-full ${DOT[s.status]}`} />
              <span className="truncate font-mono text-[11px] md:text-[11.5px]" title={s.name}>{s.name}</span>
              <span className="truncate text-ink-2">{s.task}</span>
              <span className="tabular text-[12px] text-ink-3">
                {s.status === "done" || s.status === "failed" ? STATUS_LABEL[s.status] : formatElapsed((Date.now() - new Date(s.startedAt).getTime()) / 1000)}
              </span>
            </li>
          ))}
        </ul>
      ) : data ? (
        <Quiet>No agents running.</Quiet>
      ) : error ? (
        <Problem error={error} />
      ) : null}
    </Card>
  );
}
