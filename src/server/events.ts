import fs from "node:fs/promises";
import path from "node:path";
import { derive, parseLines, type FelixEvent } from "./parse.ts";

export { derive, parseLines, type Derived, type FelixEvent } from "./parse.ts";
import { dashDir } from "./felix-dir.ts";

/**
 * The hook event log, .dashboard/events.jsonl. Lines are written by felix/scripts/dashboard-event.js
 * (Claude Code hooks) and by this server (approval_decided). Read by tailing: only new bytes are read.
 */
const FILE = "events.jsonl";
const KEEP = 5000;
const tail = { file: "", offset: 0, partial: "", events: [] as FelixEvent[] };

let reading: Promise<unknown> = Promise.resolve();
/** All events so far. Reads run one at a time: two at once would both add the same new lines. */
export function readEvents(): Promise<FelixEvent[]> {
  const p = reading.then(readNew);
  reading = p.catch(() => {});
  return p;
}

/** New lines since the last read. Starts over when the file is replaced or truncated. */
async function readNew(): Promise<FelixEvent[]> {
  const file = path.join(dashDir(), FILE);
  const st = await fs.stat(file).catch(() => null);
  if (!st) {
    Object.assign(tail, { file, offset: 0, partial: "", events: [] });
    return [];
  }
  if (tail.file !== file || st.size < tail.offset) Object.assign(tail, { file, offset: 0, partial: "", events: [] });
  if (st.size > tail.offset) {
    const fh = await fs.open(file, "r");
    try {
      const buf = Buffer.alloc(st.size - tail.offset);
      await fh.read(buf, 0, buf.length, tail.offset);
      tail.offset = st.size;
      const text = tail.partial + buf.toString("utf8");
      const cut = text.lastIndexOf("\n") + 1;
      tail.partial = text.slice(cut);
      tail.events.push(...parseLines(text.slice(0, cut)));
      if (tail.events.length > KEEP) tail.events.splice(0, tail.events.length - KEEP);
    } finally {
      await fh.close();
    }
  }
  return tail.events;
}

export async function appendEvent(e: Omit<FelixEvent, "ts">) {
  await fs.mkdir(dashDir(), { recursive: true });
  await fs.appendFile(path.join(dashDir(), FILE), JSON.stringify({ ts: new Date().toISOString(), ...e }) + "\n", { mode: 0o600 });
}

export async function derived(now = new Date()) {
  return derive(await readEvents(), now);
}
