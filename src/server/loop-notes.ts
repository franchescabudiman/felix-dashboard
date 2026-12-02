/**
 * Swify loop results: pure helpers shared by the Mac server (fs) and the cloud worker (GitHub). No node or web APIs here.
 * Only these paths are ever read for the Businesses page (the cloud adapter's allowlist). The only write is a loop note's review line (isLoopNotePath, setReview).
 */
import { newestFirst } from "../lib/time.ts";

export type LoopName = "Marketing" | "Operations" | "Legal" | "Finance";
export const LOOP_DIRS: Record<LoopName, string> = { Marketing: "swify/memory/loops/marketing", Operations: "swify/memory/loops/operations", Legal: "swify/memory/loops/legal", Finance: "swify/memory/loops/finance" };
export const LOOP_HUBS: Record<LoopName, string> = { Marketing: "swify/memory/projects/marketing-loop.md", Operations: "swify/memory/projects/operations-loop.md", Legal: "swify/memory/projects/legal-loop.md", Finance: "swify/memory/projects/finance-loop.md" };
export const FLOWCHART = "outputs/felix/swify-workflows-flowchart.html";
/** A note file name the feed will read: plain .md, no dots first, no slashes. */
export const NOTE_FILE = /^[A-Za-z0-9][\w.-]*\.md$/;
/** shortcut: the feed shows the newest 40 notes only (the cloud worker is limited to 50 GitHub reads per request); upgrade to a generated index file when the loops pass that. */
export const FEED_MAX = 40;

export interface LoopNote {
  /** Repo path, e.g. swify/memory/loops/marketing/2026-11-30-seo-audit.md */
  path: string;
  /** YYYY-MM-DD from the file name, "" if the name has none. */
  date: string;
  title: string;
  loop: LoopName;
  /** The one-line "what it is". "" if missing. */
  what: string;
  /** The QA line as written ("PASS (2026-11-30, after 1 fix round)"). "" if missing. */
  qa: string;
  review: "pending" | "reviewed" | "";
  /** File path or branch the note points to. "" if missing. */
  where: string;
}
export interface LoopHub { loop: LoopName; path: string; title: string }
/** `total` counts every note file in the loop folders; `notes` holds the newest FEED_MAX of them. */
export interface LoopFeed { notes: LoopNote[]; hubs: LoopHub[]; total: number }

/** Only these files may ever be written: a note file directly inside one of the three loop folders (never the hubs, never a subfolder). */
export const isLoopNotePath = (p: unknown): p is string => {
  if (typeof p !== "string") return false;
  const i = p.lastIndexOf("/");
  return i > 0 && (Object.values(LOOP_DIRS) as string[]).includes(p.slice(0, i)) && NOTE_FILE.test(p.slice(i + 1));
};

export type ReviewAction = "reviewed" | "pending";
/** Today in Los Angeles time, YYYY-MM-DD (the review date written into a note). */
export const laToday = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);

/**
 * Flips the note's one review line: `- review: pending` to `- review: reviewed (YYYY-MM-DD)`, or back. Every other byte stays.
 * The line must exist exactly once in exactly that form; otherwise a 409 and nothing is written.
 */
export function setReview(text: string, action: ReviewAction, today = laToday()): string {
  const from = action === "reviewed" ? /^- review: pending(?=\r?$)/gm : /^- review: reviewed(?: \(\d{4}-\d{2}-\d{2}\))?(?=\r?$)/gm;
  if ((text.match(from)?.length ?? 0) !== 1) {
    throw Object.assign(new Error(`This note does not have exactly one "- review: ${action === "reviewed" ? "pending" : "reviewed"}" line, so nothing was changed.`), { status: 409 }); // not httpError: parse.ts pulls ical.js into the page bundle
  }
  return text.replace(from, action === "reviewed" ? `- review: reviewed (${today})` : "- review: pending");
}

/** A review state the server confirmed (`to`, at ms `at`), shown over the feed until it catches up. `was` = the feed's value at the save. */
export interface SavedReview { to: ReviewAction; was: LoopNote["review"]; at: number }
/** The cloud serves a cached feed for up to 30 s; past this, a feed that still shows the old value is the truth (Felix changed it back). */
export const SAVED_MAX_MS = 120_000;
/**
 * Keeps a saved review only while the feed still shows the old value: it goes once the feed agrees, the note leaves the
 * feed (deleted or past FEED_MAX), its value changed another way (Felix edited it), or it is older than SAVED_MAX_MS.
 * Returns `saved` itself when nothing goes, so the page's effect settles instead of re-rendering forever.
 */
export function pruneSaved(saved: Record<string, SavedReview>, notes: LoopNote[], now = Date.now()): Record<string, SavedReview> {
  const keep = Object.entries(saved).filter(([p, s]) => {
    const feed = notes.find((n) => n.path === p)?.review;
    return feed === s.was && feed !== s.to && now - s.at < SAVED_MAX_MS;
  });
  return keep.length === Object.keys(saved).length ? saved : Object.fromEntries(keep);
}

const clip = (s: string) => (s.length > 300 ? s.slice(0, 299) + "…" : s);
const strip = (s: string) => s.replace(/`/g, "").trim();

export const titleOf = (md: string, fallback = "") => md.match(/^# +(.+)$/m)?.[1].trim() ?? fallback;

/** Reads one loop note ("- QA: …", "- review: …", "- Where: …", a one-line summary under the title). Any missing field comes back "". */
export function parseLoopNote(loop: LoopName, path: string, md: string): LoopNote {
  const name = path.split("/").pop() ?? path;
  const body = md.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const field = (key: string) => strip(body.match(new RegExp(`^[-*]\\s*(?:${key})\\s*:\\s*(.+)$`, "im"))?.[1] ?? "");
  const lines = body.split("\n");
  const what = lines.slice(lines.findIndex((l) => /^# /.test(l)) + 1).map((l) => l.trim()).find((l) => l && !/^([-*#>]|---)/.test(l)) ?? "";
  const review = field("review").toLowerCase();
  return {
    path, loop,
    date: name.match(/^(\d{4}-\d{2}-\d{2})-/)?.[1] ?? "",
    title: clip(titleOf(body, name.replace(/\.md$/, ""))),
    what: clip(strip(what)),
    qa: clip(field("QA")),
    review: review.startsWith("reviewed") ? "reviewed" : review.startsWith("pending") ? "pending" : "",
    where: clip(field("Where|Path|Branch|File")),
  };
}

/**
 * The newest `max` files across all loops, by the date their names start with.
 * shortcut: on the day where the FEED_MAX cut falls, notes are kept by reverse file name (sortFeed then orders what is kept); fine while a day has far fewer than 40 notes.
 */
export function pickNewest(files: { loop: LoopName; name: string }[], max = FEED_MAX) {
  const day = (f: { name: string }) => f.name.match(/^(\d{4}-\d{2}-\d{2})-/)?.[1] ?? "";
  return newestFirst(files.filter((f) => NOTE_FILE.test(f.name)), day, (a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)).slice(0, max);
}

/** Note ids ([[2026-11-30-seo-audit]]) in a hub's "## Shipped" list, in the order written (newest first). */
export const shippedIds = (md: string) => {
  const section = md.split(/^## +Shipped\s*$/m)[1]?.split(/^#{1,2} /m)[0] ?? "";
  return [...section.matchAll(/^[-*].*?\[\[([^\]|]+)/gm)].map((m) => m[1].trim());
};

/** Newest first; notes without a date go last. Same-day notes follow the hubs' Shipped order, then the file name (reverse). */
export function sortFeed(notes: LoopNote[], shipped: string[] = []) {
  const rank = (n: LoopNote) => {
    const i = shipped.indexOf(n.path.split("/").pop()!.replace(/\.md$/, ""));
    return i < 0 ? shipped.length : i;
  };
  return newestFirst(notes, (n) => n.date, (a, b) => rank(a) - rank(b) || (a.path < b.path ? 1 : a.path > b.path ? -1 : 0));
}

/** The feed, for both the Mac server (fs) and the cloud worker (GitHub). `list` gives file names in a folder; `read` gives a file's text or null. */
export async function buildFeed(list: (dir: string) => Promise<string[]>, read: (path: string) => Promise<string | null>): Promise<LoopFeed> {
  const loops = Object.keys(LOOP_DIRS) as LoopName[];
  const files = (await Promise.all(loops.map(async (loop) => (await list(LOOP_DIRS[loop])).map((name) => ({ loop, name }))))).flat();
  const [notes, hubText] = await Promise.all([
    Promise.all(pickNewest(files).map(async ({ loop, name }) => {
      const path = `${LOOP_DIRS[loop]}/${name}`;
      const md = await read(path);
      return md === null ? null : parseLoopNote(loop, path, md);
    })),
    Promise.all(loops.map((loop) => read(LOOP_HUBS[loop]))),
  ]);
  const hubs: LoopHub[] = loops.flatMap((loop, i) => (hubText[i] === null ? [] : [{ loop, path: LOOP_HUBS[loop], title: titleOf(hubText[i]!, `${loop} loop`) }]));
  const shipped = hubText.flatMap((md) => (md === null ? [] : shippedIds(md)));
  return { notes: sortFeed(notes.flatMap((n) => (n ? [n] : [])), shipped), hubs, total: files.filter((f) => NOTE_FILE.test(f.name)).length };
}

/** The flowchart for a sandboxed iframe with no scripts: its dark theme is a class on <html>, which its own script cannot set here. */
export const darkHtml = (html: string) => html.replace(/<html(?![^>]*\bclass=)/i, '<html class="dark"');

/** Los Angeles "now" as a calendar date held as UTC midnight (so +DAY is exactly one day) and minutes after midnight. */
function laNow(now: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  return { today: Date.UTC(+p.year, +p.month - 1, +p.day), min: +p.hour * 60 + +p.minute };
}
const DAY = 86400000;
/** "today", "tomorrow", or a date like "Mon 21 Dec". */
const dayLabel = (day: number, today: number) =>
  day === today ? "today" : day === today + DAY ? "tomorrow" : new Date(day).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");
const clock = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, "0")} ${min < 720 ? "AM" : "PM"}`;

/** When a once-a-day loop next runs, in Los Angeles time: "today", "tomorrow" or a date. `runMin` is minutes after midnight. */
export function nextRun(runMin: number, now = new Date()) {
  const { today, min } = laNow(now);
  return dayLabel(min < runMin ? today : today + DAY, today);
}

/**
 * Legal runs every 3 hours from 7:41 AM to 10:41 PM LA through 17 Dec 2026 (the launch day counts as a run day), then Mondays at 8:41 AM.
 * shortcut: hard-coded like the run times on the page; change both if the routine moves.
 */
const LEGAL_LAST_DAILY = Date.UTC(2026, 11, 17);
const LEGAL_DAILY = [7, 10, 13, 16, 19, 22].map((h) => h * 60 + 41);
const LEGAL_WEEKLY = 8 * 60 + 41;

/** Legal's schedule as of `now`: how it runs now (`when`) and the next run (`next`: "1:41 PM", "7:41 AM tomorrow", "8:41 AM Mon 21 Dec"). */
export function legalRuns(now = new Date()) {
  const { today, min } = laNow(now);
  const at = (day: number, m: number) => `${clock(m)}${day === today ? "" : ` ${dayLabel(day, today)}`}`;
  if (today <= LEGAL_LAST_DAILY) {
    const t = LEGAL_DAILY.find((m) => m > min);
    const day = t === undefined ? today + DAY : today;
    if (day <= LEGAL_LAST_DAILY) return { when: "every 3 h, 7:41 AM to 10:41 PM, through 17 Dec", next: at(day, t ?? LEGAL_DAILY[0]) };
  }
  let day = today + (today > LEGAL_LAST_DAILY && new Date(today).getUTCDay() === 1 && min < LEGAL_WEEKLY ? 0 : DAY);
  while (day <= LEGAL_LAST_DAILY || new Date(day).getUTCDay() !== 1) day += DAY;
  return { when: "Mondays 8:41 AM", next: at(day, LEGAL_WEEKLY) };
}

/**
 * Finance runs daily at 6:07 AM LA through 17 Dec 2026, then on Mondays and the 1st of each month at 6:07 AM.
 * shortcut: hard-coded like the run times on the page; change both if the routine moves.
 */
const FINANCE_MIN = 6 * 60 + 7;
const financeDay = (day: number) => day <= LEGAL_LAST_DAILY || new Date(day).getUTCDay() === 1 || new Date(day).getUTCDate() === 1;

/** Finance's schedule as of `now`: how it runs now (`when`) and the next run (`next`: "6:07 AM", "6:07 AM tomorrow", "6:07 AM Fri 1 Jan"). */
export function financeRuns(now = new Date()) {
  const { today, min } = laNow(now);
  let day = min < FINANCE_MIN ? today : today + DAY;
  while (!financeDay(day)) day += DAY;
  return {
    when: today <= LEGAL_LAST_DAILY ? "daily 6:07 AM through 17 Dec" : "Mondays and the 1st of each month, 6:07 AM",
    next: `${clock(FINANCE_MIN)}${day === today ? "" : ` ${dayLabel(day, today)}`}`,
  };
}
