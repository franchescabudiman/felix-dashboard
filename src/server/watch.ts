import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { dashDir, felixDir } from "./felix-dir.ts";

/** Pushes "this panel changed" to open pages. Uses file watchers on folders (atomic renames replace files), no polling. */
const WATCH: [dir: () => string, file: string, topics: string[]][] = [
  [() => path.join(felixDir(), "memory"), "blockers.md", ["approvals"]],
  [() => path.join(felixDir(), "swify", "memory"), "blockers.md", ["approvals"]],
  [() => felixDir(), "schedules.json", ["schedules"]],
  [() => path.join(felixDir(), "outputs", "dashboard"), "workflows.json", ["schedules"]],
  [() => path.join(felixDir(), "outputs", "knowledge-graph"), "graph.json", ["knowledge"]],
  [dashDir, "events.jsonl", ["tasks", "subagents", "activity", "stats", "approvals"]],
  [dashDir, "sent-approvals.json", ["approvals"]],
  [dashDir, "sent-manual.json", ["approvals"]],
  [dashDir, "usage.json", ["usage"]],
  [dashDir, "conversations.json", ["conversations"]],
  [dashDir, "calendar.json", ["calendar"]],
];

const subs = new Set<(topic: string) => void>();
let watchers: fsSync.FSWatcher[] = [];
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function fire(topic: string) {
  clearTimeout(timers.get(topic));
  timers.set(topic, setTimeout(() => subs.forEach((s) => s(topic)), 150));
}

async function start() {
  await fs.mkdir(dashDir(), { recursive: true }).catch(() => {});
  const byDir = new Map<string, [string, string[]][]>();
  for (const [dir, file, topics] of WATCH) byDir.set(dir(), [...(byDir.get(dir()) ?? []), [file, topics]]);
  for (const [dir, files] of byDir) {
    try {
      const w = fsSync.watch(dir, (_ev, name) => {
        for (const [file, topics] of files) if (!name || name === file) topics.forEach(fire);
      });
      w.on("error", () => {});
      watchers.push(w);
    } catch {
      /* folder missing (e.g. no swify/ yet): that panel simply refreshes on page load */
    }
  }
}

export function subscribe(fn: (topic: string) => void) {
  subs.add(fn);
  if (subs.size === 1 && watchers.length === 0) void start();
  return () => {
    subs.delete(fn);
    if (subs.size === 0) {
      watchers.forEach((w) => w.close());
      watchers = [];
    }
  };
}
