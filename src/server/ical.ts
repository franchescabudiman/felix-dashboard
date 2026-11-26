import { upcoming } from "./parse.ts";
import { httpError, readDash, writeDash } from "./felix-dir.ts";

/** Up next from a private iCal link. The link is a secret: it stays on this machine and is never sent to the browser. */

const CACHE_MS = 10 * 60_000;
const MAX_BYTES = 5_000_000;
const CONFIG = "calendar.json";

export { upcoming } from "./parse.ts";

/** The link: FELIX_ICAL_URL, else .dashboard/calendar.json (written by Settings). */
export async function icalUrl(): Promise<string | null> {
  const fromEnv = process.env.FELIX_ICAL_URL;
  const url = fromEnv || (await readDash<{ url?: string }>(CONFIG, {}).catch(() => ({ url: undefined }))).url;
  return url ? url.replace(/^webcal:\/\//i, "https://") : null;
}

export function checkUrl(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim().replace(/^webcal:\/\//i, "https://") : "";
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw httpError(400, "That does not look like a link. Paste the full private address, starting with https://.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw httpError(400, "The calendar link must start with https:// or webcal://.");
  return u.toString();
}

export async function saveUrl(raw: unknown) {
  await writeDash(CONFIG, { url: checkUrl(raw) }, 0o600);
  cache = null;
}

let cache: { url: string; at: number; text: string } | null = null;
let lastError = "";

async function fetchText(url: string): Promise<string> {
  if (cache && cache.url === url && Date.now() - cache.at < CACHE_MS) return cache.text;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "follow", headers: { accept: "text/calendar" } });
    if (!res.ok) throw new Error(`The calendar server answered ${res.status}.`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("The calendar is too large to read.");
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("The link did not return a calendar. Check it is the private iCal address.");
    cache = { url, at: Date.now(), text };
    lastError = "";
    return text;
  } catch (e) {
    lastError = (e as Error).name === "TimeoutError" ? "The calendar did not answer in time." : (e as Error).message || "Could not reach the calendar.";
    if (cache && cache.url === url) return cache.text; // stale beats nothing
    throw httpError(502, lastError);
  }
}

export async function upNext(limit = 3) {
  const url = await icalUrl();
  if (!url) return { setup: true as const, items: [] };
  const text = await fetchText(url);
  try {
    return { setup: false as const, items: upcoming(text, new Date(), limit) };
  } catch {
    throw httpError(502, "The calendar file could not be read.");
  }
}

/** For Settings: never returns the link itself, only its host. */
export async function calendarHealth() {
  const url = await icalUrl();
  if (!url) return { ok: false, reason: "Add your private calendar link below." };
  const host = new URL(url).host;
  try {
    await fetchText(url);
    return { ok: !lastError, reason: lastError ? `${host}: ${lastError} Showing the last copy.` : `Linked to ${host}${process.env.FELIX_ICAL_URL ? " (FELIX_ICAL_URL)" : ""}.` };
  } catch (e) {
    return { ok: false, reason: `${host}: ${(e as Error).message}` };
  }
}
