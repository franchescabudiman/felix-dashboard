import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { parseSchedule, validateEntry, type ScheduleEntry } from "../data/schedule-spec.ts";
import { felixDir, httpError, writeAtomic } from "./felix-dir.ts";

/** Felix's recurring jobs, ${FELIX_DIR}/schedules.json: a JSON array of { id, name, prompt, schedule, created }. */
export const schedulesFile = () => path.join(felixDir(), "schedules.json");

/** Valid entries plus a count of entries that failed validation. Creates the file as [] only when it is missing. */
export async function readSchedules(): Promise<{ entries: ScheduleEntry[]; invalid: number }> {
  let raw: string;
  try {
    raw = await fs.readFile(schedulesFile(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    await fs.writeFile(schedulesFile(), "[]\n", { flag: "wx" }).catch(() => {});
    return { entries: [], invalid: 0 };
  }
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    throw httpError(500, "schedules.json is not valid JSON. Ask Felix to fix it.");
  }
  if (!Array.isArray(list)) throw httpError(500, "schedules.json should be a list.");
  const entries: ScheduleEntry[] = [];
  let invalid = 0;
  for (const x of list) {
    try {
      const id = (x as ScheduleEntry).id;
      if (typeof id !== "string" || !/^[a-z0-9-]{1,64}$/.test(id)) throw new Error("bad id");
      entries.push({ ...validateEntry(x), id, created: (x as ScheduleEntry).created });
    } catch {
      invalid++;
    }
  }
  return { entries, invalid };
}

export const toSchedule = (e: ScheduleEntry) => ({ id: e.id, name: e.name, task: e.prompt, schedule: e.schedule, when: parseSchedule(e.schedule).when });

/** Adds one job. Keeps every existing entry (valid or not) exactly as it was. */
export async function createSchedule(input: unknown): Promise<ScheduleEntry> {
  let clean;
  try {
    clean = validateEntry(input);
  } catch (e) {
    throw httpError(400, (e as Error).message);
  }
  await readSchedules(); // creates the file if missing, refuses a broken one
  const list = JSON.parse(await fs.readFile(schedulesFile(), "utf8")) as ScheduleEntry[];
  const slug = clean.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "job";
  const entry: ScheduleEntry = { id: `${slug}-${randomBytes(2).toString("hex")}`, ...clean, created: new Date().toISOString() };
  await writeAtomic(schedulesFile(), JSON.stringify([...list, entry], null, 2) + "\n");
  return entry;
}
