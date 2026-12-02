/**
 * Swify loop results: pure helpers shared by the Mac server (fs) and the cloud worker (GitHub). No node or web APIs here.
 * Only these paths are ever read for the Businesses page (the cloud adapter's allowlist).
 */
export type LoopName = "Marketing" | "Operations" | "Legal";
export const LOOP_DIRS: Record<LoopName, string> = { Marketing: "swify/memory/loops/marketing", Operations: "swify/memory/loops/operations", Legal: "swify/memory/loops/legal" };
export const LOOP_HUBS: Record<LoopName, string> = { Marketing: "swify/memory/projects/marketing-loop.md", Operations: "swify/memory/projects/operations-loop.md", Legal: "swify/memory/projects/legal-loop.md" };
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

/** The newest `max` files across all loops (names start with the date, so the name sorts by date). */
export function pickNewest(files: { loop: LoopName; name: string }[], max = FEED_MAX) {
  return files.filter((f) => NOTE_FILE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)).slice(0, max);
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
  return [...notes].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : rank(a) - rank(b) || (a.path < b.path ? 1 : a.path > b.path ? -1 : 0)));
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

/** Legal runs daily through 17 Dec 2026 (the soft launch counts as a run day), then Mondays only. shortcut: hard-coded like the run times on the page; change both if the routine moves. */
const LEGAL_LAST_DAILY = Date.UTC(2026, 11, 17);

/** When a loop next runs, in Los Angeles time: "today", "tomorrow", or a date like "Mon 21 Dec" (Legal's Mondays). `runMin` is minutes after midnight. */
export function nextRun(name: LoopName, runMin: number, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  const DAY = 86400000;
  const today = Date.UTC(+p.year, +p.month - 1, +p.day); // a calendar date held as UTC midnight, so +DAY is exactly one day
  let day = today + (+p.hour * 60 + +p.minute < runMin ? 0 : DAY);
  if (name === "Legal" && day > LEGAL_LAST_DAILY) while (new Date(day).getUTCDay() !== 1) day += DAY;
  if (day === today) return "today";
  if (day === today + DAY) return "tomorrow";
  return new Date(day).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}
