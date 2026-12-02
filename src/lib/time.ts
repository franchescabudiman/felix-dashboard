const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" });

/** "3:30 PM" */
export const formatClock = (d: Date) => clock.format(d);

/** "7:50 PM" if it is today, otherwise "Mon 4:00 PM". */
export function formatReset(d: Date, now = new Date()): string {
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `at ${formatClock(d)}` : `${weekday.format(d)} ${formatClock(d)}`;
}

/** "4m", "1h 12m", "just now" */
export function formatElapsed(sec: number): string {
  if (sec < 60) return "just now";
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatAgo(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 90) return "just now";
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}

export function todayAt(h: number, m = 0): Date {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

/**
 * Newest day first. `day(x)` is a sortable date string (YYYY-MM-DD or YYYYMMDD); "" sorts last. Within one day the
 * order is `sameDay`, which is required: the rest of a file name (a random session id, a slug) says nothing about
 * which came first. QA failed on whole-name sorts twice (2026-11-30 event files, 2026-12-02 loop notes).
 */
export function newestFirst<T>(items: readonly T[], day: (x: T) => string, sameDay: (a: T, b: T) => number): T[] {
  return [...items].sort((a, b) => (day(a) !== day(b) ? (day(a) < day(b) ? 1 : -1) : sameDay(a, b)));
}
