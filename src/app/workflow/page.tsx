"use client";
import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { toHtml } from "@/components/knowledge/note-html";
import { OptionList, SavedText, willDo } from "@/components/home/Cards";
import { activity, approvals, schedules, stats, tasks, useSource, workflows } from "@/data";
import type { Approval, ManualWork, Task, Workflow } from "@/data";
import { emit } from "@/data/source";
import { modeOf, onMac as servedByMac, useHydrated, useSettings } from "@/lib/settings";
import { formatAgo, formatClock, formatElapsed } from "@/lib/time";

const DOT: Record<Task["status"], string> = {
  running: "bg-st-run shadow-[0_0_0_3px_rgba(154,103,240,0.22)]", queued: "bg-st-wait", waiting: "bg-st-wait", done: "bg-st-done", failed: "bg-st-fail",
};
const sameDay = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
const doneText = (t: Task) =>
  `${t.status} · ${t.finishedAt ? (sameDay(t.finishedAt) ? formatClock(new Date(t.finishedAt)) : new Date(t.finishedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })) : ""}`;

const Card = ({ title, corner, children }: { title: string; corner?: React.ReactNode; children: React.ReactNode }) => (
  <section className="rounded-xl border border-line bg-card p-[18px]">
    <header className="mb-3 flex items-baseline justify-between text-[12px] text-ink-3">
      <h2 className="font-normal">{title}</h2>
      {corner}
    </header>
    {children}
  </section>
);

/** Review: the mock's structured review, or the real approval's details_path note. */
function Review({ a }: { a: Approval }) {
  const [md, setMd] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (a.review) return;
    approvals.details(a).then(setMd, (e: Error) => setErr(e.message));
  }, [a]);
  if (a.review) {
    return (
      <dl className="anim-pop mt-4 grid gap-3 border-t border-[#2c2142] pt-4 text-[13px] md:grid-cols-[110px_1fr]">
        <dt className="text-ink-3">Recipients</dt><dd>{a.review.recipients.join(", ")}</dd>
        <dt className="text-ink-3">Drafts</dt><dd>{a.review.drafts.join(" · ")}</dd>
        <dt className="text-ink-3">Attachments</dt><dd>{a.review.attachments.join(" · ")}</dd>
        <dt className="text-ink-3">Felix recommends</dt><dd>{a.review.recommendation}</dd>
      </dl>
    );
  }
  return (
    <div className="anim-pop mt-4 border-t border-[#2c2142] pt-4 text-[13px]">
      <p className="text-ink-3">
        Drafted by <span className="font-mono text-[12px] text-ink-2">{a.draftedBy}</span> · {a.project}
        {a.detailsPath && <> · <span className="font-mono text-[12px]">{a.detailsPath}</span></>}
      </p>
      {md === null && !err && <p className="mt-2 text-ink-2">No details file. The summary above is all Felix wrote.</p>}
      {err && <p className="mt-2 text-ink-3">{err}</p>}
      {md && <div className="mt-2 max-h-[320px] overflow-y-auto pr-1 leading-relaxed text-ink-2" dangerouslySetInnerHTML={{ __html: toHtml(md) }} />}
    </div>
  );
}

/** A page-level message; `id` ties it to the approval or task it is about. */
interface Notice { id: string; text: string }

function ApprovalBanner({ a, onSent }: { a: Approval; onSent: (n: Notice) => void }) {
  const [step, setStep] = useState<"idle" | "review" | "confirm" | "reject">("idle");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [choice, setChoice] = useState<string>();
  const money = a.amount ? `$${a.amount.toLocaleString("en-US")}` : "";
  const open = !a.sending && !a.unsent && !a.saved;
  const decide = async (d: "approved" | "rejected", resend = false) => {
    setBusy(true);
    setErr("");
    try {
      onSent({ id: a.id, text: await approvals.decide(a.id, d, resend, d === "approved" && !resend ? choice : undefined) });
    } catch (e) {
      setErr((e as Error).message); // a failed send also comes back on the refreshed item as unsent
    } finally {
      setBusy(false);
      setStep("idle");
    }
  };
  const problem = a.unsent?.error ?? (a.sending ? "" : err);
  return (
    <section className="rounded-xl border border-[#2c2142] bg-[#100c18] p-[18px]">
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-accent-text">{a.saved ? (a.saved.pickedUp ? "Picked up" : "Saved") : "Needs approval"}</span>
        <span className="text-ink-3">{formatAgo(Date.now() - new Date(a.created).getTime())}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-medium">{a.title}</h3>
          <p className="mt-0.5 text-[13px] text-ink-3">
            {step === "confirm" ? `Will do: ${willDo(a, choice)}` : step === "reject" ? `Will do: reject all options. Tells Felix "Rejected ${a.id}${a.origin === "swify" ? " (Swify)" : ""}".` : a.details}
          </p>
          {a.sending && <p role="status" className="mt-1 text-[12.5px] text-accent-text">Sending to Felix. The reply goes to History.</p>}
          {a.saved && <p role="status" className="mt-1 text-[12.5px] text-accent-text"><SavedText a={a} /></p>}
          {problem && <p role="alert" className="mt-1 text-[12.5px] text-st-fail">{problem}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {a.sending || a.unsent || a.saved ? (
            <>
              <button type="button" aria-expanded={step === "review"} onClick={() => setStep(step === "review" ? "idle" : "review")} className="h-[30px] px-2 text-[13px] text-ink-2 transition-colors hover:text-ink">Review</button>
              {a.unsent && <button type="button" disabled={busy} onClick={() => decide(a.unsent!.decision, true)} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] hover:bg-white disabled:opacity-60">Tell Felix again</button>}
            </>
          ) : step === "confirm" ? (
            <>
              <button type="button" onClick={() => setStep("idle")} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">Cancel</button>
              <button type="button" disabled={busy} onClick={() => decide("approved")} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] hover:bg-white disabled:opacity-60">{money ? `Confirm · ${money}` : "Confirm"}</button>
            </>
          ) : step === "reject" ? (
            <>
              <button type="button" onClick={() => setStep("idle")} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">Cancel</button>
              <button type="button" disabled={busy} onClick={() => decide("rejected")} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover disabled:opacity-60">Confirm reject</button>
            </>
          ) : a.options?.length ? (
            <>
              <button type="button" aria-expanded={step === "review"} onClick={() => setStep(step === "review" ? "idle" : "review")} className="h-[30px] px-2 text-[13px] text-ink-2 transition-colors hover:text-ink">Review</button>
              <button type="button" disabled={busy} onClick={() => setStep("reject")} className="h-[30px] px-2 text-[13px] text-ink-3 transition-colors hover:text-ink disabled:opacity-60">Reject</button>
            </>
          ) : (
            <>
              <button type="button" aria-expanded={step === "review"} onClick={() => setStep(step === "review" ? "idle" : "review")} className="h-[30px] px-2 text-[13px] text-ink-2 transition-colors hover:text-ink">Review</button>
              <button type="button" disabled={busy} onClick={() => decide("rejected")} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover disabled:opacity-60">Reject</button>
              <button type="button" onClick={() => setStep("confirm")} className="h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] hover:bg-white">Approve</button>
            </>
          )}
        </div>
      </div>
      {open && step !== "confirm" && step !== "reject" && !!a.options?.length && (
        <div className="mt-3">
          <OptionList a={a} disabled={busy} onPick={(k) => { setChoice(k); setStep("confirm"); }} />
        </div>
      )}
      {step === "review" && <Review a={a} />}
    </section>
  );
}

/** The dashboard on the Mac, where "Run on this Mac" works. */
const MAC_DASHBOARD = "http://localhost:3000/workflow";

/** Work only the Mac can do. On the Mac it can be handed to Felix there; in the cloud it waits for the Mac. */
function ManualBanner({ m, onMac, onSent }: { m: ManualWork; onMac: boolean; onSent: (n: Notice) => void }) {
  const local = useHydrated() && servedByMac(); // cloud mode on the Mac's own dashboard: the switch is one tap away
  const [step, setStep] = useState<"idle" | "review" | "confirm">("idle");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [md, setMd] = useState("");
  const run = async (resend = false) => {
    setBusy(true);
    setErr("");
    try {
      onSent({ id: m.id, text: await approvals.runManual(m.id, resend) });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      setStep("idle");
    }
  };
  const review = () => {
    setStep(step === "review" ? "idle" : "review");
    if (!md) approvals.handoff(m).then(setMd, (e: Error) => setMd(e.message));
  };
  const state =
    m.status === "picked-up" ? "Your Mac is on it."
    : m.status === "blocked" ? "Blocked on your Mac. The reason is in Felix's log."
    : m.sending ? "Sending to Felix on this Mac."
    : m.sent ? "Sent to Felix on this Mac. It marks the item picked up when it starts."
    : "Waiting for your Mac.";
  const canRun = onMac && m.status === "waiting" && !m.sending && !m.sent;
  const btn = "h-[30px] rounded-[7px] bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] hover:bg-white disabled:opacity-60";
  return (
    <section className="rounded-xl border border-line-strong bg-card p-[18px]">
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-ink-2">Manual work · needs your Mac</span>
        {m.created && <span className="text-ink-3">{formatAgo(Date.now() - new Date(m.created).getTime())}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-medium">{m.title}</h3>
          <p className="mt-0.5 text-[13px] text-ink-3">{step === "confirm" ? `Will tell Felix on this Mac: follow ${m.handoff}.` : m.summary}</p>
          {m.unsent ? <p role="alert" className="mt-1 text-[12.5px] text-st-fail">{m.unsent}</p> : <p role="status" className="mt-1 text-[12.5px] text-accent-text">{state}</p>}
          {err && !m.unsent && <p role="alert" className="mt-1 text-[12.5px] text-st-fail">{err}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" aria-expanded={step === "review"} onClick={review} className="h-[30px] px-2 text-[13px] text-ink-2 transition-colors hover:text-ink">Review</button>
          {m.unsent && onMac ? (
            <button type="button" disabled={busy} onClick={() => run(true)} className={btn}>Tell Felix again</button>
          ) : step === "confirm" ? (
            <>
              <button type="button" onClick={() => setStep("idle")} className="h-[30px] rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">Cancel</button>
              <button type="button" disabled={busy} onClick={() => run()} className={btn}>Confirm</button>
            </>
          ) : canRun ? (
            <button type="button" onClick={() => setStep("confirm")} className={btn}>Run on this Mac</button>
          ) : !onMac && m.status === "waiting" && local ? (
            <a href="/settings" className="grid h-[30px] place-items-center rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover">Switch to This Mac</a>
          ) : !onMac && m.status === "waiting" ? (
            // Hidden on phones: the link only works on the Mac itself.
            <a href={MAC_DASHBOARD} className="hidden h-[30px] place-items-center rounded-[7px] border border-line-strong px-3 text-[13px] transition-colors hover:bg-hover md:grid">Open on my Mac</a>
          ) : null}
        </div>
      </div>
      {step === "review" && <div className="anim-pop mt-4 max-h-[320px] overflow-y-auto border-t border-line pt-4 pr-1 text-[13px] leading-relaxed text-ink-2" dangerouslySetInnerHTML={{ __html: md ? toHtml(md) : "Loading…" }} />}
    </section>
  );
}

function TaskRow({ t, active, onPick, onSent }: { t: Task; active: boolean; onPick: () => void; onSent: (n: Notice) => void }) {
  const [asked, setAsked] = useState(false);
  const fill = t.step ? t.step.current / t.step.total : t.progress;
  const right =
    t.status === "running" ? (t.step ? `step ${t.step.current} of ${t.step.total}` : formatElapsed(t.elapsedSec ?? 0))
    : t.status === "failed" ? null : t.status === "done" ? doneText(t) : t.status;
  return (
    <li className={`flex items-center gap-3 border-t border-line px-1 py-[11px] ${t.status === "done" || t.status === "failed" ? "text-ink-2" : ""}`}>
      <span role="img" aria-label={t.status} className={`h-2 w-2 shrink-0 rounded-full ${DOT[t.status]}`} />
      <button type="button" onClick={onPick} aria-pressed={active} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-left">
        <span className="min-w-0">
          <span className={`block truncate text-[13.5px] ${active ? "text-ink" : ""}`}>{t.name}</span>
          {t.status === "running" && fill !== undefined && (
            <span className="mt-1.5 block h-[3px] w-[180px] max-w-full overflow-hidden rounded-full bg-track"><span className="block h-full rounded-full bg-plum-bar" style={{ width: `${fill * 100}%` }} /></span>
          )}
        </span>
        <span className="rounded border border-line-strong px-1.5 font-mono text-[11px] leading-[18px] text-ink-2">{t.agent}</span>
      </button>
      <span className="shrink-0 text-[12.5px] text-ink-3 tabular">
        {right}
        {t.status === "failed" && <>failed · <button type="button" disabled={asked}
          onClick={() => { setAsked(true); tasks.retry(t.id).then(() => onSent({ id: t.id, text: `Asked Felix to retry “${t.name}”.` }), (e: Error) => { setAsked(false); onSent({ id: t.id, text: e.message }); }); }}
          className="text-accent-text hover:underline disabled:text-ink-3 disabled:no-underline">{asked ? "Sent" : "Retry"}</button></>}
      </span>
    </li>
  );
}

const KIND: Record<Workflow["kind"], string> = { script: "script", agent: "agent", "script-then-model": "script → model" };
const SOURCE: Record<Workflow["source"], string> = { felix: "Felix", swify: "Swify", rhino: "Rhino", routine: "Routine", schedule: "Scheduled" };
const COLS = "md:grid-cols-[minmax(0,1.15fr)_104px_minmax(0,1fr)_minmax(0,2fr)_128px_52px]";

/** A date-only value (a loop's last note) shows as a day; a date-time shows its clock when it is today. */
function when(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return iso.length <= 10 ? day : sameDay(iso) ? formatClock(d) : `${day}, ${formatClock(d)}`;
}

/** The "New job" form: adds a scheduled job (schedules.json). */
function NewJob({ onDone }: { onDone: () => void }) {
  const cloud = modeOf(useSettings(), "schedules") === "cloud";
  const [err, setErr] = useState("");
  const [what, setWhat] = useState("");
  const [freq, setFreq] = useState("Daily");
  const [time, setTime] = useState("07:00");
  const add = async () => {
    if (!what.trim()) return;
    const schedule = freq === "Daily" ? `daily ${time}` : freq === "Weekdays" ? `weekdays ${time}` : `weekly ${freq.toLowerCase()} ${time}`;
    setErr("");
    try {
      await schedules.create({ name: what.trim().slice(0, 80), task: what.trim(), schedule });
      emit("schedules");
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const field = "h-8 rounded-lg border border-line-strong bg-input px-2.5 text-[13px] outline-none focus:border-accent-line/70";
  return (
    <form onSubmit={(e) => { e.preventDefault(); add(); }} className="anim-pop mb-3 flex flex-col gap-2 border-b border-line pb-3">
      <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What should Felix do?" aria-label="What" className={field} />
      <div className="flex flex-wrap gap-2">
        <select value={freq} onChange={(e) => setFreq(e.target.value)} aria-label="How often" className={`${field} flex-1`}>
          {["Daily", "Weekdays", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((f) => <option key={f}>{f}</option>)}
        </select>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" className={field} />
        <button type="submit" disabled={!what.trim()} className="h-8 rounded-lg bg-[#ededed] px-3 text-[13px] font-medium text-[#0a0a0b] disabled:opacity-50">Add</button>
      </div>
      {cloud && <p className="text-[12px] text-ink-3">Saved to schedules.json. Felix creates the cloud task at its next turn.</p>}
      {err && <p role="alert" className="text-[12.5px] text-st-fail">{err}</p>}
    </form>
  );
}

/** Every script, routine and scheduled job in one table. A source that cannot be read is named; the rest still shows. */
function Workflows() {
  const { data, error } = useSource(() => workflows.list(), "schedules");
  const [adding, setAdding] = useState(false);
  const head = "text-[11.5px] text-ink-3";
  return (
    <section aria-label="Workflows" className="rounded-xl border border-line bg-card p-[18px]">
      <header className="mb-3 flex items-baseline justify-between text-[12px] text-ink-3">
        <h2 className="font-normal">Scripts and scheduled workflows{data ? ` · ${data.items.length}` : ""}</h2>
        <button type="button" onClick={() => setAdding((o) => !o)} aria-expanded={adding} className="text-ink-2 transition-colors hover:text-ink">New scheduled job</button>
      </header>
      {adding && <NewJob onDone={() => setAdding(false)} />}
      {error && <p role="alert" className="text-[13px] text-st-fail">Could not read the workflow list: {error.message}</p>}
      {data?.errors.map((e) => <p key={e.source} role="alert" className="mb-2 text-[13px] text-st-fail">Could not read {e.source}: {e.message}</p>)}
      {data && (
        <div role="table" aria-label="Workflows">
          <div role="row" className={`hidden gap-x-4 border-b border-line pb-2 md:grid ${COLS}`}>
            {["Name", "Kind", "Trigger", "What it does", "Last and next run", "On"].map((h) => <span key={h} role="columnheader" className={head}>{h}</span>)}
          </div>
          {data.items.map((w) => (
            <div key={w.id} role="row" className={`grid gap-x-4 gap-y-1 border-b border-line py-2.5 text-[13px] last:border-b-0 md:items-baseline ${COLS}`}>
              <span role="cell" className="min-w-0">
                <span className="block truncate font-mono text-[12.5px]" title={w.path}>{w.name}</span>
                <span className="block text-[11.5px] text-ink-3">{SOURCE[w.source]}</span>
              </span>
              <span role="cell" className="text-ink-2">{KIND[w.kind]}</span>
              <span role="cell" className="min-w-0 text-ink-2">
                <span>{w.trigger}</span>
                {w.detail && <span className="block truncate text-[11.5px] text-ink-3" title={w.detail}>{w.detail}</span>}
              </span>
              <span role="cell" className="min-w-0 text-ink-2 md:truncate" title={w.does}>{w.does}</span>
              <span role="cell" className={`tabular text-[12px] text-ink-3 ${w.lastRun || w.nextRun ? "" : "hidden md:block"}`}>
                {w.lastRun || w.nextRun ? (
                  <>
                    {w.lastRun && <span className="block">last {when(w.lastRun)}</span>}
                    {w.nextRun && <span className="block">next {when(w.nextRun)}</span>}
                  </>
                ) : "—"}
              </span>
              <span role="cell" className="flex items-center gap-1.5 text-[12px] text-ink-3">
                <span role="img" aria-label={w.enabled === null ? "no on/off switch" : w.enabled ? "on" : "off"} className={`h-2 w-2 rounded-full ${w.enabled ? "bg-st-ok" : "bg-st-done"} ${w.enabled === null ? "opacity-30" : ""}`} />
                {w.enabled === null ? "—" : w.enabled ? "on" : "off"}
              </span>
            </div>
          ))}
          {!data.items.length && <p className="text-[13px] text-ink-3">No workflows found.</p>}
        </div>
      )}
    </section>
  );
}

export default function WorkflowPage() {
  const { data: pending } = useSource(() => approvals.pending(), "approvals");
  const { data: manualList } = useSource(() => approvals.manual(), "approvals");
  const manual = manualList?.items;
  const [checking, setChecking] = useState(false);
  const check = () => {
    setChecking(true);
    approvals.manual(true).catch(() => {}).finally(() => {
      setChecking(false);
      emit("approvals");
    });
  };
  const onMac = modeOf(useSettings(), "approvals") !== "cloud";
  const { data: all, error } = useSource(() => tasks.list(), "tasks");
  const { data: st, error: stErr } = useSource(() => stats.today(), "stats");
  const [tab, setTab] = useState<"Running" | "Queued" | "History">("Running");
  const [picked, setPicked] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // A sent note waits while its item still shows as sending, and gives way if it comes back unsent.
  const own = notice && pending?.find((a) => a.id === notice.id);
  const noticeText = own?.sending || own?.unsent || own?.saved ? "" : notice?.text;

  const list = all ?? [];
  const shown = list.filter((t) =>
    tab === "Queued" ? t.status === "queued"
    : tab === "History" ? t.status === "done" || t.status === "failed"
    : t.status !== "queued" && (!t.finishedAt || sameDay(t.finishedAt)));
  const current = list.find((t) => t.id === (picked ?? shown[0]?.id)) ?? shown[0];
  const { data: log } = useSource(() => (current ? activity.forTask(current.id) : Promise.resolve([])), "activity", current?.id);
  const running = list.filter((t) => t.status === "running").length;
  const queued = list.filter((t) => t.status === "queued").length;
  const waiting = (pending?.filter((a) => !a.saved).length ?? 0) + (manual?.filter((m) => m.status === "waiting").length ?? 0);

  return (
    <div className="mx-auto w-full max-w-[1143px] flex-1 px-[18px] pb-8 pt-3 md:px-10">
      <h1 className="text-[22px] font-semibold tracking-tight">Workflow</h1>
      <p className="mt-0.5 text-[14px] text-ink-2">{all ? `${running} running · ${pending?.filter((a) => !a.saved).length ?? 0} waiting on you` : pending ? `${pending.filter((a) => !a.saved).length} waiting on you` : " "}</p>
      {noticeText && <p role="status" className="mt-3 text-[13px] text-accent-text">{noticeText}</p>}

      <div className="mt-5 flex flex-col gap-[17px]">
        <Workflows />
        {(!!pending?.length || !!manual?.length || !!manualList?.checked) && (
          // Collapsed so the table comes first; the count says if anything waits. Links to #approvals (Home's Review,
          // the bell) open it once and scroll to it.
          <details id="approvals" className="group" ref={(el) => {
            if (el && location.hash === "#approvals" && !el.dataset.opened) { el.dataset.opened = "1"; el.open = true; el.scrollIntoView(); }
          }}>
            <summary className="flex h-11 cursor-pointer list-none items-center justify-between rounded-xl border border-line bg-card px-[18px] text-[13px] transition-colors hover:bg-hover [&::-webkit-details-marker]:hidden">
              <span>Approvals and manual work <span className="text-ink-3">· {waiting ? `${waiting} waiting on you` : "nothing waiting"}</span></span>
              <ChevronDown width={15} height={15} aria-hidden className="text-ink-3 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3 flex flex-col gap-[17px]">
              {pending?.map((a) => <ApprovalBanner key={a.id} a={a} onSent={setNotice} />)}
              {manual?.map((m) => <ManualBanner key={m.id} m={m} onMac={onMac} onSent={setNotice} />)}
              {manualList?.checked && (
                <p className="-mt-2 flex flex-wrap items-baseline gap-x-3 text-[12px] text-ink-3">
                  <span role={manualList.checked.error ? "alert" : undefined}>
                    {manualList.checked.error
                      ? `Couldn't check GitHub for new work: ${manualList.checked.error} Showing the copy on this Mac.`
                      : `Manual work checked on GitHub at ${formatClock(new Date(manualList.checked.at))}.`}
                  </span>
                  <button type="button" disabled={checking} onClick={check} className="text-accent-text hover:underline disabled:text-ink-3 disabled:no-underline">
                    {checking ? "Checking…" : "Check for new work"}
                  </button>
                </p>
              )}
            </div>
          </details>
        )}
        <div className="grid gap-[17px] md:grid-cols-[minmax(0,1fr)_450px]">
        <div className="flex min-w-0 flex-col gap-[17px]">
          <section className="rounded-xl border border-line bg-card p-[18px]">
            <div role="tablist" className="mb-2 flex gap-1 text-[13px]">
              {(["Running", "Queued", "History"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={`h-8 rounded-lg px-3 transition-colors ${tab === t ? "bg-hover text-ink" : "text-ink-3 hover:text-ink"}`}>
                  {t}{t === "Queued" && queued > 0 ? ` ${queued}` : ""}
                </button>
              ))}
            </div>
            <ul>
              {shown.map((t) => <TaskRow key={t.id} t={t} active={t.id === current?.id} onPick={() => setPicked(t.id)} onSent={setNotice} />)}
            </ul>
            {all && shown.length === 0 && <p className="border-t border-line pt-3 text-[13px] text-ink-3">Nothing here.</p>}
            {error && <p className="border-t border-line pt-3 text-[13px] text-ink-3">{error.message}</p>}
          </section>
        </div>

        <div className="flex flex-col gap-[17px]">
          <Card title={current ? `Activity · ${current.topic ?? current.name}` : "Activity"}>
            {log?.length === 0 && <p className="text-[13px] text-ink-3">{current ? "No steps yet." : "No tasks yet."}</p>}
            <ol className="flex flex-col gap-2.5">
              {log?.map((e, i) => {
                const newest = i === log.length - 1;
                return (
                  <li key={e.id} className="flex gap-4 text-[13px]">
                    <time className={`shrink-0 font-mono text-[11.5px] leading-[20px] ${newest ? "text-accent-text" : "text-ink-4"}`}>
                      {new Date(e.time).toLocaleTimeString("en-GB", { hour12: false })}
                    </time>
                    <span className={newest ? "text-ink" : "text-ink-2"}>{e.text}</span>
                  </li>
                );
              })}
            </ol>
          </Card>
          <Card title="Today">
            {stErr && <p className="text-[13px] text-ink-3">{stErr.message}</p>}
            <div className="grid grid-cols-3 gap-2">
              {st && ([[String(st.tasksDone), "Tasks done"], [String(st.approvals), "Approvals"], [`${Math.floor(st.minutesSaved / 60)}h ${st.minutesSaved % 60}m`, "Saved, est."]] as const).map(([v, l]) => (
                <div key={l}>
                  <div className="text-[22px] font-semibold tabular">{v}</div>
                  <div className="text-[12px] text-ink-3">{l}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
        </div>
      </div>
    </div>
  );
}
