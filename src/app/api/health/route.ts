import fs from "node:fs/promises";
import path from "node:path";
import { loadApprovals } from "@/server/approvals";
import { readEvents } from "@/server/events";
import { dashDir, felixDir, localOnly } from "@/server/felix-dir";
import { calendarHealth } from "@/server/ical";
import { findClaude } from "@/server/launchd";
import { readSchedules } from "@/server/schedules";
import { currentUsage } from "@/server/usage";

export const dynamic = "force-dynamic";

type Health = { ok: boolean; reason: string };
const ago = (iso?: string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 2 ? "just now" : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const safe = async (f: () => Promise<Health>): Promise<Health> => f().catch((e: Error) => ({ ok: false, reason: e.message || "Could not be read." }));

/** Health of every real source, for Settings -> Connected sources. Reads files only; never runs Claude Code. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  const dir = felixDir();
  const ok = await fs.access(path.join(dir, "CLAUDE.md")).then(() => true, () => false);

  const [knowledge, approvals, events, schedules, calendar, usage, agent] = await Promise.all([
    safe(async () => {
      const st = await fs.stat(path.join(dir, "outputs/knowledge-graph/graph.json")).catch(() => null);
      return st ? { ok: true, reason: `Graph updated ${ago(st.mtime.toISOString())}.` } : { ok: false, reason: "graph.json is missing. Felix's backup builds it (scripts/build-graph.py)." };
    }),
    safe(async () => {
      const { items, invalid } = await loadApprovals();
      const pending = items.filter((a) => a.status === "pending").length;
      if (invalid) return { ok: false, reason: `${invalid} approval block${invalid === 1 ? " is" : "s are"} missing an id or status in blockers.md.` };
      return { ok: true, reason: `${pending} pending in Felix's and Swify's blockers.md.` };
    }),
    safe(async () => {
      const ev = await readEvents();
      const exists = await fs.access(path.join(dashDir(), "events.jsonl")).then(() => true, () => false);
      if (!exists) return { ok: false, reason: "No event log yet. Add the hooks in docs/felix-hooks.md." };
      return { ok: true, reason: ev.length ? `Last event ${ago(ev.at(-1)?.ts)}.` : "Event log is empty so far." };
    }),
    safe(async () => {
      const { entries, invalid } = await readSchedules();
      if (invalid) return { ok: false, reason: `${invalid} job${invalid === 1 ? "" : "s"} in schedules.json could not be read and will not run.` };
      return { ok: true, reason: `${entries.length} job${entries.length === 1 ? "" : "s"} in schedules.json${process.platform === "darwin" ? "." : ". launchd runs them on the Mac only."}` };
    }),
    safe(calendarHealth),
    safe(async () => {
      const u = await currentUsage();
      return { ok: !u.estimated, reason: u.estimated ? `Last exact numbers ${ago(u.asOf)}, so they show as est.` : `Exact, from Claude Code ${ago(u.asOf)}.` };
    }),
    safe(async () => {
      const bin = await findClaude();
      return bin ? { ok: true, reason: `Claude Code found (${path.basename(bin)}). Runs only when you send, approve or retry.` } : { ok: false, reason: "Claude Code was not found. Install it or set FELIX_CLAUDE_BIN." };
    }),
  ]);
  return Response.json({
    dir, ok,
    sources: { knowledge, approvals, tasks: events, subagents: events, activity: events, stats: events, schedules, calendar, usage, conversations: agent },
  });
}
