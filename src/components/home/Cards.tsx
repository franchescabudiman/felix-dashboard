"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { approvals, calendar, subagents, useSource } from "@/data";
import type { Subagent } from "@/data";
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

export function ApprovalCard() {
  const { data, error } = useSource(() => approvals.pending(), "approvals");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [resend, setResend] = useState<(() => void) | null>(null);
  const top = data?.[0];

  const decide = async () => {
    if (!top) return;
    setBusy(true);
    const send = async (id: string, again: boolean) => {
      try {
        setNote(`Sent Felix “${await approvals.decide(id, "approved", again)}”.`);
        setResend(null);
      } catch (e) {
        setNote((e as Error).message);
        setResend((e as { resend?: boolean }).resend ? () => () => void send(id, true) : null);
      }
    };
    try {
      await send(top.id, false);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <Card title="Needs approval" corner={data?.length ? <span className="text-plum-bar">{data.length}</span> : undefined}>
      {top ? (
        confirming ? (
          <div role="group" aria-label="Confirm approval">
            <p className="text-[14px] leading-snug">{top.action}</p>
            <div className="mt-3.5 flex gap-2">
              <button type="button" onClick={decide} disabled={busy} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white disabled:opacity-60">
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
            {note && (
              <p role="status" className="mt-1 text-[12.5px] text-accent-text">
                {note}
                {resend && <> <button type="button" onClick={resend} className="underline underline-offset-4">Tell Felix again</button></>}
              </p>
            )}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => setConfirming(true)} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] transition-colors hover:bg-white">
                Approve
              </button>
              <Link href="/agent" className="grid h-[30px] place-items-center rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">
                Review
              </Link>
            </div>
          </>
        )
      ) : data ? (
        <Quiet>
          {note || "Nothing waiting on you."}
          {resend && <> <button type="button" onClick={resend} className="text-accent-text underline underline-offset-4">Tell Felix again</button></>}
        </Quiet>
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
