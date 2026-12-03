"use client";
import { ChevronRight, Expand, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { businesses, useSource } from "@/data";
import type { KnowledgeNode } from "@/data";
import type { LoopFeed, LoopNote } from "@/data/businesses";
import { financeRuns, legalRuns, nextRun, pruneSaved, type ReviewAction, type SavedReview } from "@/server/loop-notes";
import { Note } from "@/components/knowledge/Note";
import { useHydrated } from "@/lib/settings";

const Card = ({ title, corner, children }: { title: string; corner?: ReactNode; children: ReactNode }) => (
  <section className="anim-rise rounded-xl border border-line bg-card p-[18px]">
    <header className="mb-3.5 flex items-baseline justify-between gap-3 text-[12.5px] text-ink-3 md:text-[12px]">
      <h3 className="font-normal">{title}</h3>
      <span>{corner}</span>
    </header>
    {children}
  </section>
);
const Quiet = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-ink-3">{children}</p>;

// shortcut: the run times are written here, not read from schedules.json (it lists Felix's own jobs, not these cloud loops); update if a routine moves.
// Legal's and Finance's schedules live in legalRuns and financeRuns (src/server/loop-notes.ts).
const RUNS = [
  { name: "Marketing", at: "11:23 AM", min: 11 * 60 + 23 },
  { name: "Operations", at: "2:17 PM", min: 14 * 60 + 17 },
];

function NextRuns() {
  const hydrated = useHydrated(); // the time differs between the build and the browser
  const legal = hydrated ? legalRuns() : null;
  const finance = hydrated ? financeRuns() : null;
  return (
    <p className="mt-1 text-[13px] text-ink-3">
      Next runs, Los Angeles time:{" "}
      {RUNS.map((r) => (
        <span key={r.name}>
          <span className="text-ink-2">{r.name}</span> <span className="tabular">{r.at}</span>{hydrated && <> {nextRun(r.min)}</>} ·{" "}
        </span>
      ))}
      <span className="text-ink-2">Legal</span> {legal ? <>{legal.when} <span className="tabular">(next {legal.next})</span></> : "every 3 h through 17 Dec, then Mondays 8:41 AM"} ·{" "}
      <span className="text-ink-2">Finance</span> {finance ? <>{finance.when} <span className="tabular">(next {finance.next})</span></> : "daily 6:07 AM through 17 Dec, then Mondays and the 1st of each month"}
    </p>
  );
}

function Flowchart() {
  const { data: html, error } = useSource(() => businesses.flowchart(), "knowledge");
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); openRef.current?.focus(); };
  }, [open]);

  // sandbox="" = no scripts, no same-origin access, no forms or popups: the page is only drawn, never run.
  const frame = (cls: string) => <iframe title="How Swify work flows" sandbox="" srcDoc={html ?? ""} className={`w-full border-0 bg-transparent ${cls}`} />;
  return (
    <>
      <Card
        title="How Swify work flows"
        corner={html && (
          <button ref={openRef} type="button" onClick={() => setOpen(true)} className="-my-2 flex h-9 items-center gap-1.5 px-1 text-[12.5px] text-accent-text transition-colors hover:text-ink md:h-8 md:text-[12px]">
            <Expand width={13} height={13} aria-hidden /> Open full size
          </button>
        )}
      >
        {html ? frame("h-[460px] rounded-lg md:h-[540px]") : error ? <Quiet>{error.message}</Quiet> : html === null ? <Quiet>Flowchart not published yet.</Quiet> : null}
      </Card>
      {/* Outside the Card: the Card's slide-in animation would otherwise pin "fixed" to the card instead of the screen. */}
      {html && open && (
        <div role="dialog" aria-modal="true" aria-label="How Swify work flows, full size" className="anim-fade fixed inset-0 z-50 flex flex-col bg-bg">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4 text-[13px]">
            <span className="text-ink-2">How Swify work flows</span>
            <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="flex h-9 items-center gap-1.5 px-2 text-ink-2 transition-colors hover:text-ink">
              <X width={15} height={15} aria-hidden /> Close
            </button>
          </div>
          {frame("min-h-0 flex-1")}
        </div>
      )}
    </>
  );
}

const FILTERS = ["All", "Marketing", "Operations", "Legal", "Finance", "Needs review"] as const;
type Filter = (typeof FILTERS)[number];

const fmtDate = (d: string) => (d ? new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");
const qaDot = (qa: string) => (/^pass/i.test(qa) ? "bg-st-ok" : /^fail/i.test(qa) ? "bg-st-fail" : "bg-st-done");

/** Slot per note path: "saving" while the write runs, or the plain-English reason it failed. A note with no slot is idle. */
type Slot = "saving" | { error: string };

/** The Mark reviewed / Mark pending button with its own Saving… and error text; shown only when the action applies. */
function ReviewButton({ action, slot, onRun, className = "" }: { action: ReviewAction; slot?: Slot; onRun: () => void; className?: string }) {
  const saving = slot === "saving";
  return (
    <div className={className}>
      <button type="button" disabled={saving} onClick={onRun}
        className="flex h-9 items-center rounded-full border border-line px-3.5 text-[12.5px] text-accent-text transition-colors hover:border-line-strong hover:text-ink disabled:text-ink-3 md:h-8 md:text-[12px]">
        {saving ? "Saving…" : action === "reviewed" ? "Mark reviewed" : "Mark pending"}
      </button>
      {slot && slot !== "saving" && <p role="alert" className="mt-1.5 text-[12.5px] text-st-fail">Not saved. {slot.error}</p>}
    </div>
  );
}

function Row({ n, onOpen, slot, onReview }: { n: LoopNote; onOpen: () => void; slot?: Slot; onReview: () => void }) {
  return (
    <li className="border-b border-line transition-colors hover:bg-hover/60">
      <button type="button" onClick={onOpen} className="group flex w-full items-start gap-3 px-1 py-3.5 text-left md:gap-4 md:px-2">
        <time dateTime={n.date} className="tabular hidden w-[46px] shrink-0 pt-px font-mono text-[12px] text-ink-3 md:block">{fmtDate(n.date)}</time>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[14px] text-ink">{n.title || "—"}</span>
            <span className="hidden text-[12px] text-ink-3 md:inline">{n.loop}</span>
          </span>
          <span className="tabular mt-0.5 block font-mono text-[11.5px] text-ink-3 md:hidden">{fmtDate(n.date)} · {n.loop}</span>
          <span className="mt-0.5 block text-[13px] text-ink-2">{n.what || "—"}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
            <span>
              <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${qaDot(n.qa)}`} aria-hidden />
              QA {n.qa || "—"}
            </span>
            <span className={n.review === "pending" ? "text-accent-text" : ""}>
              {n.review === "pending" ? "Review pending" : n.review === "reviewed" ? "Reviewed" : "Review —"}
            </span>
          </span>
          <span className="mt-1 block break-words font-mono text-[11.5px] text-ink-4">{n.where || "—"}</span>
        </span>
        <ChevronRight width={15} height={15} aria-hidden className="mt-1 shrink-0 text-ink-4 transition-colors group-hover:text-ink-2" />
      </button>
      {/* A sibling of the open button, not inside it: a button cannot hold a button. Lines up under the text column. */}
      {n.review === "pending" && <ReviewButton action="reviewed" slot={slot} onRun={onReview} className="-mt-1.5 px-1 pb-3.5 md:pl-[70px] md:pr-2" />}
    </li>
  );
}

/** "Reviewed: <title> · Undo" after a save. Undo shows Saving… while it runs and the reason if it fails. */
function Notice({ notice, slot, onUndo }: { notice: { text: string; undo?: LoopNote } | null; slot?: Slot; onUndo: () => void }) {
  const saving = slot === "saving";
  return (
    <div role="status" className="mt-2 text-[12.5px] text-ink-3 empty:hidden">
      {notice && (
        <p>
          {notice.text}
          {notice.undo && <> · <button type="button" disabled={saving} onClick={onUndo} className="text-accent-text underline underline-offset-4 hover:text-ink disabled:text-ink-3 disabled:no-underline">{saving ? "Saving…" : "Undo"}</button></>}
        </p>
      )}
      {slot && slot !== "saving" && <p role="alert" className="mt-1 text-st-fail">Not saved. {slot.error}</p>}
    </div>
  );
}

function Results() {
  const [tries, setTries] = useState(0); // Try again: a new key refetches this feed only
  const { data, error } = useSource(() => businesses.loops(), "knowledge", String(tries));
  const [filter, setFilter] = useState<Filter>("All");
  const [reading, setReading] = useState<{ path: string; title: string; what: string } | null>(null);
  const [slots, setSlots] = useState<Record<string, Slot>>({});
  // Review states the server has confirmed, shown until a fresh feed agrees (the cloud may serve a cached feed for up to 30 s).
  const [saved, setSaved] = useState<Record<string, SavedReview>>({});
  // After a save: what happened, plus the note to put back to pending when it was a "Reviewed".
  const [notice, setNotice] = useState<{ text: string; undo?: LoopNote } | null>(null);
  const [rev, setRev] = useState(0); // bumped after each save so the open note is read again

  const patched = useMemo(() => data && { ...data, notes: data.notes.map((n) => (saved[n.path] ? { ...n, review: saved[n.path].to } : n)) }, [data, saved]);
  // A failed refresh clears `data`; the list and the open note stay, using the last feed that loaded.
  const last = useRef<LoopFeed | undefined>(undefined);
  if (patched) last.current = patched;
  const feed = patched ?? last.current;
  useEffect(() => {
    if (data) setSaved((s) => pruneSaved(s, data.notes)); // same object when nothing goes, so this does not loop
  }, [data, saved]);
  // A new object on every render would make the note reload (and flash) on every refresh.
  const node = useMemo<KnowledgeNode | null>(() => reading && { id: reading.path, label: reading.title, title: reading.title, kind: "project", category: "Projects & businesses", summary: reading.what, isMe: false, isProject: false, path: reading.path }, [reading]);

  const open = (path: string, title: string, what = "") => { setNotice(null); setReading({ path, title, what }); };
  // The click saves to Felix's note; the page says Reviewed only after the server confirms (never before).
  // The notice stays while saving, so its Undo can show Saving… and any error.
  const mark = async (n: LoopNote, action: ReviewAction) => {
    setSlots((s) => ({ ...s, [n.path]: "saving" }));
    try {
      await businesses.review(n.path, action);
      // `was` = the feed's own value: a kept entry means the feed still shows it; otherwise n.review is the feed's.
      setSaved((s) => ({ ...s, [n.path]: { to: action, was: s[n.path]?.was ?? n.review, at: Date.now() } }));
      setRev((r) => r + 1);
      setSlots(({ [n.path]: _, ...rest }) => rest);
      setNotice(action === "reviewed" ? { text: `Reviewed: ${n.title}`, undo: n } : { text: `Back to pending: ${n.title}` });
    } catch (e) {
      setSlots((s) => ({ ...s, [n.path]: { error: (e as Error).message } }));
    }
  };
  // Wikilinks inside a note (e.g. [[marketing-loop]]) open when they match a note or hub in this feed; others show as plain text.
  const find = (f: LoopFeed, id: string) => [...f.notes, ...f.hubs].find((x) => x.path.split("/").pop() === `${id}.md`);
  const link = (f: LoopFeed, id: string) => {
    const hit = find(f, id);
    if (hit) open(hit.path, hit.title, f.notes.find((x) => x === hit)?.what);
  };

  if (node && feed) {
    const cur = feed.notes.find((n) => n.path === node.id);
    const aside = cur && cur.review && (
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
        <span className={`text-[12.5px] ${cur.review === "pending" ? "text-accent-text" : "text-ink-3"}`}>{cur.review === "pending" ? "Review pending" : "Reviewed"}</span>
        <ReviewButton action={cur.review === "pending" ? "reviewed" : "pending"} slot={slots[cur.path]} onRun={() => mark(cur, cur.review === "pending" ? "reviewed" : "pending")} />
      </div>
    );
    return (
      <Card title="Loop results">
        <div className="min-h-[320px] md:min-h-[420px]">
          <Note key={`${node.id}:${rev}`} node={node} onBack={() => setReading(null)} onOpenLink={(id) => link(feed, id)} canOpen={(id) => !!find(feed, id)} aside={aside} />
        </div>
      </Card>
    );
  }

  const count = (f: Filter) => feed?.notes.filter((n) => (f === "Needs review" ? n.review === "pending" : f === "All" || n.loop === f)).length ?? 0;
  const shown = feed?.notes.filter((n) => (filter === "Needs review" ? n.review === "pending" : filter === "All" || n.loop === filter)) ?? [];
  // The error and a way to retry, shown above the last list that loaded (or alone if none did).
  const failed = error && (
    <p role="alert" className="pt-3 text-[13px] text-ink-3">
      {feed ? "Could not refresh. " : ""}{error.message}{" "}
      <button type="button" onClick={() => setTries((t) => t + 1)} className="text-accent-text underline underline-offset-4 hover:text-ink">Try again</button>
    </p>
  );

  return (
    <Card
      title="Loop results"
      corner={feed && feed.hubs.map((h, i) => (
        <span key={h.path}>
          {i > 0 && " · "}
          <button type="button" onClick={() => open(h.path, h.title)} className="text-accent-text underline-offset-4 hover:underline">{h.loop} hub</button>
        </span>
      ))}
    >
      <div className="-mx-[18px] flex gap-2 overflow-x-auto px-[18px] pb-1 md:mx-0 md:px-0" role="group" aria-label="Filter loop results">
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors md:h-[26px] md:text-[12px] ${filter === f ? "border-line-strong bg-hover text-ink" : "border-line text-ink-2 hover:border-line-strong hover:text-ink"}`}>
            {f}
            {feed && <span className="tabular text-ink-3">{count(f)}</span>}
          </button>
        ))}
      </div>
      <Notice notice={notice} slot={notice?.undo && slots[notice.undo.path]} onUndo={() => notice?.undo && mark(notice.undo, "pending")} />
      {failed}
      {shown.length ? (
        <>
          <ul className="mt-2">{shown.map((n) => <Row key={n.path} n={n} slot={slots[n.path]} onOpen={() => open(n.path, n.title, n.what)} onReview={() => mark(n, "reviewed")} />)}</ul>
          {feed && feed.total > feed.notes.length && <p className="tabular mt-3 text-[12px] text-ink-3">Showing the newest {feed.notes.length} of {feed.total} notes.</p>}
        </>
      ) : feed ? (
        <div className="pt-4"><Quiet>{filter === "Needs review" ? "Nothing waiting for your review." : filter === "All" ? "Nothing shipped yet." : `The ${filter.toLowerCase()} loop has not shipped anything yet.`}</Quiet></div>
      ) : error ? null : (
        <div className="pt-4"><Quiet>Loading loop results…</Quiet></div>
      )}
    </Card>
  );
}

/** One section per business. Only Swify exists; add another business as another section here when there is one. */
export function BusinessesPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1060px] flex-col px-[18px] pb-10 pt-4 md:px-10">
      <h1 className="text-[22px] font-semibold tracking-tight">Businesses</h1>
      <section aria-labelledby="swify" className="mt-6">
        <h2 id="swify" className="text-[16px] font-medium">Swify</h2>
        <NextRuns />
        <div className="mt-4 flex flex-col gap-3.5">
          <Flowchart />
          <Results />
        </div>
      </section>
    </div>
  );
}
