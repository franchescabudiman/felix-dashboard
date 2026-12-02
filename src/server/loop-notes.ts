/**
 * Swify loop results: pure helpers shared by the Mac server (fs) and the cloud worker (GitHub). No node or web APIs here.
 * Only these paths are ever read for the Businesses page (the cloud adapter's allowlist).
 */
export type LoopName = "Marketing" | "Operations";
export const LOOP_DIRS: Record<LoopName, string> = { Marketing: "swify/memory/loops/marketing", Operations: "swify/memory/loops/operations" };
export const LOOP_HUBS: Record<LoopName, string> = { Marketing: "swify/memory/projects/marketing-loop.md", Operations: "swify/memory/projects/operations-loop.md" };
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
export interface LoopFeed { notes: LoopNote[]; hubs: LoopHub[] }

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

/** The newest `max` files across both loops (names start with the date, so the name sorts by date). */
export function pickNewest(files: { loop: LoopName; name: string }[], max = FEED_MAX) {
  return files.filter((f) => NOTE_FILE.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)).slice(0, max);
}

/** Newest first; notes without a date go last. */
export const sortFeed = (notes: LoopNote[]) => [...notes].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.path < b.path ? 1 : -1));

/** The flowchart for a sandboxed iframe with no scripts: its dark theme is a class on <html>, which its own script cannot set here. */
export const darkHtml = (html: string) => html.replace(/<html(?![^>]*\bclass=)/i, '<html class="dark"');
