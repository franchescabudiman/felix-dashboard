import ICAL from "ical.js";
import type { CalendarItem } from "../data/types.ts";
import { httpError, readDash, writeDash } from "./felix-dir.ts";

/** Up next from a private iCal link. The link is a secret: it stays on this machine and is never sent to the browser. */

const CACHE_MS = 10 * 60_000;
const MAX_BYTES = 5_000_000;
const CONFIG = "calendar.json";

/** Next `limit` events that have not ended yet, soonest first. Handles time zones, all-day events, repeats, EXDATE and moved or cancelled repeats. */
export function upcoming(text: string, now = new Date(), limit = 3, horizonDays = 60): CalendarItem[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);
  const horizon = now.getTime() + horizonDays * 86_400_000;
  const vevents = root.getAllSubcomponents("vevent");
  const exceptions = vevents.filter((v) => v.hasProperty("recurrence-id"));
  const out: (CalendarItem & { t: number })[] = [];
  const cancelled = (c: ICAL.Component) => String(c.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";

  for (const v of vevents) {
    if (v.hasProperty("recurrence-id") || cancelled(v)) continue;
    const ev = new ICAL.Event(v);
    if (!ev.startDate) continue;
    for (const x of exceptions) if (x.getFirstPropertyValue("uid") === ev.uid) ev.relateException(x);
    const add = (start: ICAL.Time, end: ICAL.Time | null, item: ICAL.Event) => {
      if (cancelled(item.component)) return;
      const s = start.toJSDate().getTime();
      const e = end ? end.toJSDate().getTime() : s + (start.isDate ? 86_400_000 : 0);
      if (e > now.getTime() && s < horizon) {
        out.push({ id: `${ev.uid}-${s}`, title: item.summary || "Busy", start: new Date(s).toISOString(), isNext: false, allDay: start.isDate || undefined, t: s });
      }
    };
    if (!ev.isRecurring()) {
      add(ev.startDate, ev.endDate, ev);
      continue;
    }
    const it = ev.iterator();
    let found = 0;
    for (let i = 0, occ; i < 2000 && found < limit && (occ = it.next()); i++) {
      if (occ.toJSDate().getTime() > horizon) break;
      const d = ev.getOccurrenceDetails(occ);
      const before = out.length;
      add(d.startDate, d.endDate, d.item);
      found += out.length - before;
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out.slice(0, limit).map(({ t: _t, ...c }, i) => ({ ...c, isNext: i === 0 }));
}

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
