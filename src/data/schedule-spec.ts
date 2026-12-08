/**
 * Schedule strings in schedules.json. Pure (no Node imports) so the form, the server and the launchd script share it.
 *   "daily 07:00" · "weekdays 07:00" · "weekly mon 07:00"
 *   cron-lite "M H DOM MON DOW": numbers, lists (1,3) and ranges (1-5) or *; minute and hour must be fixed.
 */
export interface CalendarInterval { Minute: number; Hour: number; Day?: number; Month?: number; Weekday?: number }

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MAX_RUNS = 48;

const clock = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;

function hhmm(s: string): [number, number] {
  const m = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) throw new Error(`"${s}" is not a time like 07:00.`);
  return [Number(m[1]), Number(m[2])];
}

function field(s: string, lo: number, hi: number, name: string): number[] | null {
  if (s === "*") return null;
  const out = new Set<number>();
  for (const part of s.split(",")) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`Cron ${name} "${s}" uses something this app does not support (only numbers, 1,2 lists and 1-5 ranges).`);
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a < lo || b > hi || a > b) throw new Error(`Cron ${name} must be between ${lo} and ${hi}.`);
    for (let i = a; i <= b; i++) out.add(i);
  }
  return [...out];
}

/** Parses a schedule string into launchd calendar intervals plus a short label for the panel. Throws a plain-English error. */
export function parseSchedule(spec: string): { intervals: CalendarInterval[]; when: string } {
  const s = spec.trim().toLowerCase().replace(/\s+/g, " ");
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^daily (\S+)$/))) {
    const [h, mi] = hhmm(m[1]);
    return { intervals: [{ Minute: mi, Hour: h }], when: `Daily · ${clock(h, mi)}` };
  }
  if ((m = s.match(/^weekdays (\S+)$/))) {
    const [h, mi] = hhmm(m[1]);
    return { intervals: [1, 2, 3, 4, 5].map((d) => ({ Minute: mi, Hour: h, Weekday: d })), when: `Weekdays · ${clock(h, mi)}` };
  }
  if ((m = s.match(/^weekly ([a-z]{3}) (\S+)$/))) {
    const d = DAYS.indexOf(m[1]);
    if (d < 0) throw new Error(`"${m[1]}" is not a day. Use mon, tue, wed, thu, fri, sat or sun.`);
    const [h, mi] = hhmm(m[2]);
    return { intervals: [{ Minute: mi, Hour: h, Weekday: d }], when: `${m[1][0].toUpperCase()}${m[1].slice(1)} · ${clock(h, mi)}` };
  }
  const parts = s.split(" ");
  if (parts.length !== 5) throw new Error('Use "daily 07:00", "weekdays 07:00", "weekly mon 07:00" or a 5-part cron like "0 7 * * 1-5".');
  const [mins, hours, days, months, wdays] = [
    field(parts[0], 0, 59, "minute"), field(parts[1], 0, 23, "hour"), field(parts[2], 1, 31, "day"), field(parts[3], 1, 12, "month"), field(parts[4], 0, 7, "weekday"),
  ];
  if (!mins || !hours) throw new Error("Cron minute and hour must be fixed numbers, so Felix runs at set times and not every minute.");
  const wd = wdays && [...new Set(wdays.map((d) => d % 7))];
  let out: CalendarInterval[] = [];
  for (const Hour of hours) for (const Minute of mins) out.push({ Minute, Hour });
  const expand = (vals: number[] | null | undefined, key: "Day" | "Month" | "Weekday") => {
    if (vals) out = out.flatMap((iv) => vals.map((v) => ({ ...iv, [key]: v })));
  };
  expand(days, "Day");
  expand(months, "Month");
  expand(wd, "Weekday");
  if (out.length > MAX_RUNS) throw new Error(`That cron makes ${out.length} start times; the limit is ${MAX_RUNS}.`);
  return { intervals: out, when: `Cron · ${parts.join(" ")}` };
}

export interface ScheduleEntry { id: string; name: string; prompt: string; schedule: string; created?: string }

/** Validates one entry from the form or the file. Returns the cleaned entry or throws a plain-English error. */
export function validateEntry(x: unknown): Omit<ScheduleEntry, "id" | "created"> {
  const o = (x ?? {}) as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim() : "";
  const prompt = typeof o.prompt === "string" ? o.prompt.trim() : "";
  const schedule = typeof o.schedule === "string" ? o.schedule.trim() : "";
  if (!name || name.length > 80) throw new Error("Give the job a name of up to 80 characters.");
  if (!prompt || prompt.length > 2000) throw new Error("Say what Felix should do, in up to 2,000 characters.");
  if (prompt.startsWith("-")) throw new Error("The task cannot start with a dash.");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(name + prompt)) throw new Error("The name or task has hidden control characters.");
  parseSchedule(schedule);
  return { name, prompt, schedule };
}

/** The next time any of the calendar intervals fires after `from`, or null. Looks 8 days ahead. */
export function nextRun(intervals: CalendarInterval[], from = new Date()): Date | null {
  let best: Date | null = null;
  for (let d = 0; d < 9; d++) {
    for (const iv of intervals) {
      const t = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d, iv.Hour, iv.Minute);
      if (t <= from || (iv.Day !== undefined && t.getDate() !== iv.Day) || (iv.Month !== undefined && t.getMonth() + 1 !== iv.Month) || (iv.Weekday !== undefined && t.getDay() !== iv.Weekday % 7)) continue;
      if (!best || t < best) best = t;
    }
  }
  return best;
}
