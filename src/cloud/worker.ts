import { validateEntry, type ScheduleEntry } from "../data/schedule-spec.ts";
import type { Approval, Conversation } from "../data/types.ts";
import {
  BLOCKER_FILES, HANDOFF_RE, ID_RE, denied, derive, fromSnapshot, httpError, parseBlocks, parseLines, setStatus, toApproval, toGraph,
  toManual, toSchedule, upcoming, type Block, type Decision, type Origin, type Raw, type Snapshot,
} from "../server/parse.ts";
import { cached, github, toBin, utf8, type GhEnv, type GitHub } from "./github.ts";

/**
 * The cloud dashboard's API (/api/cloud/*). Runs in the Cloudflare Pages worker (src/cloud/entry.ts, behind Access) and,
 * on the Mac, behind the loopback-only Next route src/app/api/cloud/[...path]/route.ts. Web APIs only.
 * It reads Felix's private repo and writes only: the `status:` line of a Felix approval, the dashboard inbox
 * (memory/inbox/chat.md) and schedules.json. Swify's files are never written. It never calls a model; a chat message
 * may fire Felix's own Claude Code routine (the user pressed Send).
 */
export interface Env extends GhEnv {
  ICAL_URL?: string;
  ROUTINE_ID?: string;
  ROUTINE_FIRE_TOKEN?: string;
  /** Tests only: the fake routine endpoint. */
  ROUTINE_API?: string;
  /** Felix's main-lane session in the Claude app (plain text). Shown as "Open in Claude"; empty hides the button. */
  MAIN_SESSION_URL?: string;
}

const SESSION_RE = /^https:\/\/claude\.ai\/(?!\/)[\w\-./?=&%]+$/;
/** The main session link, only if it is a claude.ai address. */
const mainSession = (env: Env) => (SESSION_RE.test(env.MAIN_SESSION_URL ?? "") ? env.MAIN_SESSION_URL! : null);

const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { "cache-control": "no-store" } });
const errorJson = (e: unknown) => {
  const status = (e as { status?: number }).status;
  return json({ error: status ? (e as Error).message : "Something went wrong in the cloud dashboard." }, status ?? 500);
};
const word = (d: Decision) => (d === "approved" ? "Approved" : "Rejected");
const DASH = "dashboard: ";
const INBOX = "memory/inbox/chat.md";
const REPLIES = "memory/inbox/replies";
const CONV_RE = /^[a-z0-9-]{1,40}$/;
export const ACTIONS_ID = "dashboard-actions";
const MAX_BODY = 16_384;
const MAX_MESSAGE = 4_000;
const DAY = 86_400_000;

/** Writes: POST, JSON, sent by this site's own pages (Origin host = Host), body capped. */
async function readWrite(req: Request): Promise<Record<string, unknown>> {
  let originHost = "";
  try {
    originHost = new URL(req.headers.get("origin") ?? "").host;
  } catch {
    /* missing or "null" */
  }
  const site = req.headers.get("sec-fetch-site");
  if (req.method !== "POST" || !originHost || originHost !== new URL(req.url).host || (site && site !== "same-origin")
    || !(req.headers.get("content-type") ?? "").startsWith("application/json")) {
    throw httpError(403, "Refused: this action only works from the dashboard itself.");
  }
  const tooBig = () => httpError(413, "That request is too large.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw tooBig();
  const reader = req.body?.getReader();
  let text = "";
  const dec = new TextDecoder();
  for (let size = 0; reader;) {
    const r = await reader.read();
    if (r.done) break;
    size += r.value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw tooBig();
    }
    text += dec.decode(r.value, { stream: true });
  }
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* fall through */
  }
  throw httpError(400, "The request was not valid JSON.");
}

/** A repo path the read view may open: .md, no "..", not a denied folder, under one of `roots`. */
function safePath(rel: string, roots: RegExp): string | null {
  if (!rel || rel.includes("\\") || rel.startsWith("/") || rel.split("/").some((s) => s === ".." || s === "." || s === "")) return null;
  return rel.endsWith(".md") && !denied(rel) && roots.test(rel) ? rel : null;
}
const NOTE_ROOTS = /^(swify\/)?memory\//;
const DETAIL_ROOTS = /^((swify\/)?memory|outputs)\//;

// ---------- Approvals ----------

/**
 * What the dashboard decided, from its own commit messages: "dashboard: Approved <id>[ (Swify)]" + "created: <date>".
 * Felix decisions are commits to Felix's blockers.md, Swify ones commits to the inbox; history is read per file.
 * shortcut: decisions older than 30 days are forgotten, so a still-pending item would show again; Felix resolves long before.
 */
interface Rec { decision: Decision; created: string; sha: string; at: string }
async function decisions(gh: GitHub): Promise<Map<string, Rec>> {
  const out = new Map<string, Rec>();
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [felix, swify] = await Promise.all([gh.commits(BLOCKER_FILES.felix, since), gh.commits(INBOX, since)]);
  for (const c of [...felix, ...swify].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const m = c.message.match(/^dashboard: (Approved|Rejected) ([A-Za-z0-9._-]+)(?: \(Swify\))?(?:\s+created: (\S+))?/);
    if (m && !out.has(m[2])) out.set(m[2], { decision: m[1] === "Approved" ? "approved" : "rejected", created: m[3] ?? "", sha: c.sha, at: c.at });
  }
  return out;
}

/** Blocks below a "## Resolved" heading count as resolved. */
function withResolved(text: string): (Block & { resolved: boolean })[] {
  const lines = text.split("\n");
  const cut = lines.findIndex((l) => /^#+\s*Resolved/i.test(l));
  return parseBlocks(text).map((b) => ({ ...b, resolved: cut >= 0 && b.start > cut }));
}

export type CloudApproval = Approval & { origin: Origin; saved?: { decision: Decision; at: string; pickedUp: boolean } };

async function approvalItems(gh: GitHub) {
  const [felix, swify] = await Promise.all([gh.text(BLOCKER_FILES.felix), gh.text(BLOCKER_FILES.swify)]);
  const items: (CloudApproval & { resolved: boolean })[] = [];
  let invalid = 0;
  for (const [origin, text] of [["felix", felix], ["swify", swify]] as const) {
    for (const b of withResolved(text ?? "")) {
      if (!b.fields.id || !ID_RE.test(b.fields.id) || !b.fields.status) invalid++;
      else items.push({ ...toApproval(b.fields, origin), resolved: b.resolved });
    }
  }
  return { items, invalid };
}

/**
 * Needs Franchesca: pending and not decided here. Decided here: "saved" until Felix picks it up (a later commit adds a
 * line naming the id to a daily log, the block is resolved, or Swify's status changes), then "picked up" for 24 h.
 * Only logs count: generated files such as the knowledge graph page repeat every note's text, ids included.
 */
const LOGS = /^(swify\/)?memory\/log\//;
async function visibleApprovals(gh: GitHub): Promise<CloudApproval[]> {
  const [{ items }, recs] = await Promise.all([approvalItems(gh), decisions(gh)]);
  const out: CloudApproval[] = [];
  for (const { resolved, ...a } of items) {
    let r = recs.get(a.id);
    const created = a.created.slice(0, 10);
    if (r && r.created !== created) r = undefined; // a reopened item (new created date) starts over
    if (r && a.origin === "felix" && a.status !== r.decision) r = undefined; // Felix set it back to pending
    if (!r) {
      if (a.status === "pending" && !resolved) out.push(a);
      continue;
    }
    const pickedUp = resolved || (a.origin === "swify" && a.status !== "pending") || (await gh.added(r.sha, LOGS)).some((l) => l.includes(a.id));
    if (pickedUp && Date.now() - Date.parse(r.at) > DAY) continue;
    out.push({ ...a, saved: { decision: r.decision, at: r.at, pickedUp } });
  }
  return out;
}

async function decide(gh: GitHub, body: Record<string, unknown>) {
  const id = String(body.id ?? "");
  const decision = body.decision as Decision;
  if (!ID_RE.test(id)) throw httpError(400, "That approval id is not valid.");
  if (decision !== "approved" && decision !== "rejected") throw httpError(400, "Decision must be approved or rejected.");
  const [file, swifyText, recs] = await Promise.all([gh.file(BLOCKER_FILES.felix), gh.text(BLOCKER_FILES.swify), decisions(gh)]);
  const hits = [
    ...parseBlocks(file ? file.bin : "").filter((b) => b.fields.id === id).map((b) => ({ b, origin: "felix" as const })),
    ...parseBlocks(swifyText ?? "").filter((b) => b.fields.id === id).map((b) => ({ b, origin: "swify" as const })),
  ];
  if (hits.length === 0) throw httpError(404, `No approval with id ${id}.`);
  if (hits.length > 1) throw httpError(409, `The id ${id} appears more than once, so nothing was changed.`);
  const { b, origin } = hits[0];
  const a = toApproval(b.fields, origin);
  const created = a.created.slice(0, 10);
  const r = recs.get(id);
  if (r && r.created === created && (origin === "swify" || a.status === r.decision)) throw httpError(409, `${id} was already ${r.decision} from the dashboard.`);
  if (a.status !== "pending") throw httpError(409, `${id} is already ${a.status}, not pending.`);
  const message = `${DASH}${word(decision)} ${id}${origin === "swify" ? " (Swify)" : ""}\n\ncreated: ${created}`;
  // Felix's file: only that block's status line changes (setStatus keeps every other byte). Swify's file: never written;
  // the decision goes to the dashboard inbox for Felix to relay to Swify Manager, as on the Mac.
  const saved = origin === "felix"
    ? await gh.put(BLOCKER_FILES.felix, setStatus(file!.bin, id, decision), file!.sha, message)
    : await appendTurn(gh, { conversation: ACTIONS_ID, via: "note", status: "noted", text: `${word(decision)} ${id} (Swify)` }, message);
  return { ok: true, origin, sent: `${word(decision)} ${id}${origin === "swify" ? " (Swify)" : ""}`, at: saved.at };
}

// ---------- Inbox: chat turns and Felix's reply files ----------

/**
 * memory/inbox/chat.md holds one ```turn block per message:
 *   id (<conversation>-<n>), conversation, n, at, via (routine / note), status (queued / fired / failed / noted),
 *   session_url (routine only), reply (memory/inbox/replies/<id>.md), text (JSON string)
 * Felix answers a "noted" turn at its next turn by writing the reply file; a fired routine session answers its own.
 */
export interface Turn { id: string; conversation: string; n: number; at: string; via: "routine" | "note"; status: string; session_url?: string; reply: string; text: string }
const HEADER = `---
type: inbox
status: active
updated: ${"DATE"}
tags: [inbox, dashboard]
related: ["[[felix-dashboard]]"]
---
# Dashboard inbox
Messages Franchesca sent from the F.E.L.I.X. dashboard. Written by the dashboard; Felix answers each turn whose status is
"noted" by writing its reply file, and never edits this file. Turns with via: routine are answered by their own session.
`;
const KEEP_TURNS = 200;

const turnText = (t: Turn) => ["```turn", ...Object.entries(t).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${k}: ${k === "text" ? JSON.stringify(v) : v}`), "```"].join("\n");

export function parseTurns(text: string): Turn[] {
  return parseBlocks(text, "turn").flatMap(({ fields: f }) =>
    CONV_RE.test(f.conversation ?? "") && /^\d+$/.test(f.n ?? "")
      ? [{ id: f.id, conversation: f.conversation, n: Number(f.n), at: f.at, via: f.via === "routine" ? "routine" : "note", status: f.status, session_url: f.session_url || undefined, reply: f.reply, text: f.text ?? "" } as Turn]
      : []);
}

/** Rewrites the inbox with `turns` (oldest dropped past 200; git history keeps them). */
const inboxText = (turns: Turn[]) => HEADER.replace("DATE", new Date().toISOString().slice(0, 10)) + "\n" + turns.slice(-KEEP_TURNS).map(turnText).join("\n\n") + "\n";

/**
 * Adds a turn (n = next in its conversation) with a sha-checked commit. Appends are safe to redo, so a clash with a
 * Felix commit is retried twice from a fresh read.
 */
async function appendTurn(gh: GitHub, t: Omit<Turn, "id" | "n" | "at" | "reply">, message: string, rateCheck?: (turns: Turn[]) => void) {
  for (let attempt = 0; ; attempt++) {
    const file = await gh.file(INBOX);
    const turns = file ? parseTurns(utf8(file.bin)) : [];
    rateCheck?.(turns);
    const n = Math.max(0, ...turns.filter((x) => x.conversation === t.conversation).map((x) => x.n)) + 1;
    const id = `${t.conversation}-${n}`;
    const turn: Turn = { id, conversation: t.conversation, n, at: new Date().toISOString(), via: t.via, status: t.status, reply: `${REPLIES}/${id}.md`, text: t.text };
    try {
      const saved = await gh.put(INBOX, toBin(inboxText([...turns, turn])), file?.sha, message);
      return { ...saved, turn };
    } catch (e) {
      if ((e as { status?: number }).status !== 409 || attempt >= 2) throw e;
    }
  }
}

/** Sets status (and session link) on one turn, retrying a clash like appendTurn. */
async function updateTurn(gh: GitHub, id: string, patch: Partial<Turn>) {
  for (let attempt = 0; ; attempt++) {
    const file = await gh.file(INBOX);
    const turns = file ? parseTurns(utf8(file.bin)) : [];
    if (!turns.some((t) => t.id === id)) throw httpError(404, "That message is no longer in the inbox.");
    try {
      return await gh.put(INBOX, toBin(inboxText(turns.map((t) => (t.id === id ? { ...t, ...patch } : t)))), file!.sha, `${DASH}chat ${id} ${patch.status}`);
    } catch (e) {
      if ((e as { status?: number }).status !== 409 || attempt >= 2) throw e;
    }
  }
}

const stripFront = (md: string) => md.replace(/^---\n[\s\S]*?\n---\n?/, "").trim();
const readReply = (gh: GitHub, path: string) => gh.text(path).then((t) => (t === null ? null : stripFront(t)));

const ROUTINE_PER_HOUR = 30;
const CONTEXT_CHARS = 12_000;

/** What the routine session gets: recent turns from the repo (conversation memory), the message, and where to answer. */
async function routineText(gh: GitHub, turns: Turn[], t: Turn) {
  const earlier = turns.filter((x) => x.conversation === t.conversation && x.n < t.n).slice(-4);
  const lines: string[] = [];
  for (const x of earlier) {
    const reply = await readReply(gh, x.reply).catch(() => null);
    lines.push(`Franchesca: ${x.text.slice(0, 1500)}`, `Felix: ${reply ? reply.slice(0, 1500) : "(no reply)"}`);
  }
  let context = lines.join("\n");
  if (context.length > CONTEXT_CHARS) context = "…" + context.slice(-CONTEXT_CHARS);
  return [
    `Message from Franchesca through the F.E.L.I.X. dashboard (conversation ${t.conversation}, turn ${t.n}).`,
    context ? `\nEarlier in this conversation:\n${context}\n` : "",
    `Franchesca says:\n${t.text}\n`,
    `Write your concise reply (plain markdown, no secrets) to ${t.reply}, then run bash scripts/backup.sh so it reaches GitHub. The dashboard shows that file as your answer.`,
  ].join("\n");
}

/** Fires Felix's routine (POST /v1/claude_code/routines/{id}/fire). The token stays here; it is never returned or logged. */
async function fire(env: Env, text: string): Promise<string> {
  const base = (env.ROUTINE_API || "https://api.anthropic.com").replace(/\/$/, "");
  const res = await fetch(`${base}/v1/claude_code/routines/${encodeURIComponent(env.ROUTINE_ID!)}/fire`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.ROUTINE_FIRE_TOKEN}`, "anthropic-version": "2026-10-21", "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!res) throw httpError(502, "Could not reach Claude to start Felix.");
  if (res.status === 429) throw httpError(429, "Claude's limit for Felix's routine was reached. Try again later.");
  if (!res.ok) throw httpError(502, `Claude did not start Felix (${res.status}). Check the routine in docs/cloud-deploy.md, step 5.`);
  const j = (await res.json().catch(() => ({}))) as { claude_code_session_url?: string };
  const url = j.claude_code_session_url ?? "";
  if (!SESSION_RE.test(url)) throw httpError(502, "Claude started Felix but sent back no session link.");
  return url;
}

async function send(gh: GitHub, env: Env, body: Record<string, unknown>) {
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const conversation = String(body.conversationId ?? "");
  if (!message) throw httpError(400, "Type a message first.");
  if (message.length > MAX_MESSAGE) throw httpError(413, `Keep messages under ${MAX_MESSAGE.toLocaleString("en-US")} characters.`);
  if (!CONV_RE.test(conversation) || conversation === ACTIONS_ID) throw httpError(400, "That conversation id is not valid.");
  const routine = !!(env.ROUTINE_ID && env.ROUTINE_FIRE_TOKEN);
  if (!routine) {
    const { turn } = await appendTurn(gh, { conversation, via: "note", status: "noted", text: message }, `${DASH}note ${conversation}`);
    return { state: "noted", turn: { id: turn.id, n: turn.n, reply: turn.reply } };
  }
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(env.ROUTINE_ID!)) throw httpError(503, "The routine id setting is not valid.");
  // Saved as "queued" before firing: a clash refuses here, before any session starts, and the hour count includes it.
  const rate = (turns: Turn[]) => {
    const hour = turns.filter((x) => x.via === "routine" && x.status !== "failed" && Date.now() - Date.parse(x.at) < 3_600_000).map((x) => Date.parse(x.at)).sort();
    if (hour.length >= ROUTINE_PER_HOUR) {
      const at = new Date(hour[hour.length - ROUTINE_PER_HOUR] + 3_600_000);
      throw httpError(429, `Felix's routine takes ${ROUTINE_PER_HOUR} messages an hour. Try again after ${at.toISOString().slice(11, 16)} UTC.`);
    }
  };
  const { turn } = await appendTurn(gh, { conversation, via: "routine", status: "queued", text: message }, `${DASH}chat ${conversation}`, rate);
  const turns = parseTurns((await gh.text(INBOX)) ?? "");
  let url: string;
  try {
    url = await fire(env, await routineText(gh, turns, turn));
  } catch (e) {
    await updateTurn(gh, turn.id, { status: "failed" }).catch(() => {});
    throw e;
  }
  // The session is running whatever happens next; a failed bookkeeping commit only costs the History link.
  const kept = await updateTurn(gh, turn.id, { status: "fired", session_url: url }).then(() => true, () => false);
  return { state: "working", turn: { id: turn.id, n: turn.n, reply: turn.reply, sessionUrl: url }, ...(kept ? {} : { warning: "Felix started, but the session link was not saved to History." }) };
}

async function history(gh: GitHub, env: Env): Promise<Conversation[]> {
  const main = mainSession(env);
  const turns = parseTurns((await gh.text(INBOX)) ?? "");
  const have = new Set((await gh.list(REPLIES)).map((n) => `${REPLIES}/${n}`));
  const convs = new Map<string, Turn[]>();
  for (const t of turns) convs.set(t.conversation, [...(convs.get(t.conversation) ?? []), t]);
  const latest = [...convs.values()].sort((a, b) => Date.parse(b.at(-1)!.at) - Date.parse(a.at(-1)!.at)).slice(0, 15);
  return Promise.all(latest.map(async (ts) => {
    const messages: Conversation["messages"] = [];
    for (const t of ts.slice(-10)) {
      messages.push({ role: "user", text: t.text });
      const reply = have.has(t.reply) ? await cached(`r:${t.reply}`, () => readReply(gh, t.reply), 600_000).catch(() => null) : null;
      if (reply) messages.push({ role: "felix", text: reply });
      else if (t.status === "failed") messages.push({ role: "felix", text: "Not sent: Felix was not started for this message." });
      else if (t.via === "routine") messages.push({ role: "felix", text: "No reply yet.", ...(t.session_url ? { href: t.session_url } : {}) });
      else messages.push({ role: "felix", text: "Waiting for Felix. Felix answers at its next turn.", ...(main ? { href: main, linkText: "Open in Claude" } : {}) });
    }
    const first = ts[0];
    return { id: first.conversation, title: first.conversation === ACTIONS_ID ? "Approvals and retries" : first.text.slice(0, 48), updated: ts.at(-1)!.at, messages };
  }));
}

// ---------- Other panels ----------

let ical: { at: number; text: string } | null = null;
async function calendar(env: Env, limit: number) {
  if (!env.ICAL_URL) return { setup: true, items: [] };
  if (!ical || Date.now() - ical.at > 10 * 60_000) {
    const res = await fetch(env.ICAL_URL.replace(/^webcal:\/\//i, "https://"), { headers: { accept: "text/calendar" }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    // Never echo the link: it is a secret.
    if (!res?.ok) throw httpError(502, `The calendar server did not answer${res ? ` (${res.status})` : ""}.`);
    const text = await res.text();
    if (text.length > 5_000_000 || !text.includes("BEGIN:VCALENDAR")) throw httpError(502, "The calendar link did not return a calendar.");
    ical = { at: Date.now(), text };
  }
  // shortcut: the worker runs in UTC, so a floating all-day event can show a day early west of UTC; pass a time zone if that bites.
  return { setup: false, items: upcoming(ical.text, new Date(), limit) };
}

async function schedules(gh: GitHub) {
  const raw = await gh.text("schedules.json");
  if (raw === null) return { entries: [] as ScheduleEntry[], invalid: 0 };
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

async function addSchedule(gh: GitHub, body: Record<string, unknown>) {
  let clean;
  try {
    clean = validateEntry(body);
  } catch (e) {
    throw httpError(400, (e as Error).message);
  }
  const file = await gh.file("schedules.json");
  let list: unknown = [];
  try {
    if (file) list = JSON.parse(utf8(file.bin));
  } catch {
    throw httpError(500, "schedules.json is not valid JSON. Ask Felix to fix it.");
  }
  if (!Array.isArray(list)) throw httpError(500, "schedules.json should be a list.");
  const slug = clean.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "job";
  const hex = [...crypto.getRandomValues(new Uint8Array(2))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const entry: ScheduleEntry = { id: `${slug}-${hex}`, ...clean, created: new Date().toISOString() };
  await gh.put("schedules.json", toBin(JSON.stringify([...list, entry], null, 2) + "\n"), file?.sha, `${DASH}add schedule ${entry.id}`);
  return { schedule: toSchedule(entry) };
}

/** Felix's backup copies its hook event log and usage snapshot here (docs/cloud-deploy.md, Felix changes). */
const EVENTS = "outputs/dashboard/events.jsonl";
const USAGE = "outputs/dashboard/usage.json";
const NO_EVENTS = "Felix's backup has not shared its event log yet (docs/cloud-deploy.md, Felix changes, step 2).";

async function log(gh: GitHub) {
  const text = await gh.text(EVENTS);
  if (text === null) throw httpError(404, NO_EVENTS);
  const { lastEvent: _l, ...d } = derive(parseLines(text));
  // Approvals decided here today, too (the Mac logs its own as events).
  const today = new Date().toDateString();
  d.stats.approvals += [...(await decisions(gh)).values()].filter((r) => new Date(r.at).toDateString() === today).length;
  return d;
}

async function usage(gh: GitHub) {
  const raw = await gh.text(USAGE);
  let s: Snapshot | null = null;
  try {
    s = raw ? JSON.parse(raw) : null;
  } catch {
    /* treated as missing */
  }
  if (!s?.ts || (!s.five_hour && !s.seven_day)) throw httpError(404, "No usage estimate in the cloud yet. It appears after Felix's backup shares the Mac's last numbers.");
  return { ...fromSnapshot(s), estimated: true }; // always an estimate here: a copy from the last backup
}

async function health(gh: GitHub, env: Env) {
  const safe = async (f: () => Promise<{ ok: boolean; reason: string }>) => f().catch((e: Error) => ({ ok: false, reason: e.message || "Could not be read." }));
  const repo = await safe(async () => ((await gh.text("CLAUDE.md")) !== null ? { ok: true, reason: "" } : { ok: false, reason: "The repo has no CLAUDE.md. Check GITHUB_REPO." }));
  const events = await safe(async () => ((await gh.text(EVENTS)) !== null ? { ok: true, reason: "From Felix's last backup." } : { ok: false, reason: NO_EVENTS }));
  const [knowledge, approvals, sched, cal, use] = await Promise.all([
    safe(async () => ((await gh.text("outputs/knowledge-graph/graph.json")) ? { ok: true, reason: "graph.json from GitHub." } : { ok: false, reason: "graph.json is missing in the repo." })),
    safe(async () => {
      const { items, invalid } = await approvalItems(gh);
      if (invalid) return { ok: false, reason: `${invalid} approval block${invalid === 1 ? " is" : "s are"} missing an id or status.` };
      return { ok: true, reason: `${items.filter((a) => a.status === "pending").length} pending in Felix's and Swify's blockers.md.` };
    }),
    safe(async () => {
      const { entries, invalid } = await schedules(gh);
      return invalid ? { ok: false, reason: `${invalid} job${invalid === 1 ? "" : "s"} in schedules.json could not be read.` } : { ok: true, reason: `${entries.length} job${entries.length === 1 ? "" : "s"}. Felix creates each cloud task at its next turn.` };
    }),
    safe(async () => (env.ICAL_URL ? (await calendar(env, 1), { ok: true, reason: "Calendar link set as a cloud secret." }) : { ok: false, reason: "Add the ICAL_URL secret (docs/cloud-deploy.md, step 4)." })),
    safe(async () => (await usage(gh), { ok: true, reason: "Estimate from Felix's last backup, shown as est." })),
  ]);
  const routine = env.ROUTINE_ID && env.ROUTINE_FIRE_TOKEN;
  return {
    dir: `GitHub · ${env.GITHUB_REPO || "franchescabudiman/felix"} (${gh.branch})`, ok: repo.ok, reason: repo.reason,
    sources: {
      knowledge, approvals, tasks: events, subagents: events, activity: events, stats: events, schedules: sched, calendar: cal, usage: use,
      conversations: routine
        ? { ok: true, reason: "Each message starts its own Felix routine session; replies appear here." }
        : { ok: true, reason: `Messages go to Felix's inbox; Felix answers at its next turn and the reply appears here.${mainSession(env) ? "" : " Add MAIN_SESSION_URL to show Open in Claude."}` },
    },
  };
}

// ---------- Router ----------

export async function handleApi(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const route = `${req.method} ${url.pathname.replace(/^\/api\/cloud/, "").replace(/\/$/, "")}`;
  const q = (k: string) => url.searchParams.get(k) ?? "";
  try {
    const gh = github(env);
    const isWrite = req.method !== "GET" && req.method !== "HEAD";
    const body = isWrite ? await readWrite(req) : {};
    switch (route) {
      case "GET /health": return json(await health(gh, env));
      case "GET /approvals": return json(await visibleApprovals(gh));
      case "POST /approvals/decide": return json(await decide(gh, body));
      case "GET /approvals/details": {
        const a = (await approvalItems(gh)).items.find((x) => x.id === q("id"));
        const path = a?.detailsPath && safePath(a.detailsPath, DETAIL_ROOTS);
        const md = path ? await gh.text(path) : null;
        if (md === null) throw httpError(404, "No details file for that approval.");
        return json({ markdown: md });
      }
      case "GET /manual": {
        const { items } = toManual((await gh.text(BLOCKER_FILES.felix)) ?? "");
        return json(items.filter((m) => m.status !== "done"));
      }
      case "GET /manual/details": {
        const m = toManual((await gh.text(BLOCKER_FILES.felix)) ?? "").items.find((x) => x.id === q("id"));
        const md = m && HANDOFF_RE.test(m.handoff) ? await gh.text(m.handoff) : null;
        if (md === null) throw httpError(404, "The handoff file for that item is missing.");
        return json({ markdown: md });
      }
      case "GET /knowledge/graph": {
        const raw = await gh.text("outputs/knowledge-graph/graph.json");
        if (raw === null) throw httpError(404, "graph.json is missing in Felix's repo.");
        return json(toGraph(JSON.parse(raw) as Raw));
      }
      case "GET /knowledge/note": {
        const rel = q("path");
        const path = safePath(rel.startsWith("swify/memory/") ? rel : `memory/${rel}`, NOTE_ROOTS);
        const md = path ? await gh.text(path) : null;
        if (md === null) throw httpError(404, "Note not found.");
        return json({ markdown: md });
      }
      case "GET /schedules": return json((await schedules(gh)).entries.map(toSchedule));
      case "POST /schedules": return json(await addSchedule(gh, body));
      case "GET /calendar": return json(await calendar(env, Math.min(10, Math.max(1, Number(q("limit")) || 3))));
      case "GET /usage": return json(await usage(gh));
      case "GET /log": return json(await log(gh));
      case "GET /chat/history": return json(await history(gh, env));
      case "GET /chat/config": return json({ mainSessionUrl: mainSession(env), routine: !!(env.ROUTINE_ID && env.ROUTINE_FIRE_TOKEN) });
      case "POST /chat/send": return json(await send(gh, env, body));
      case "GET /chat/reply": {
        const id = `${q("conversation")}-${q("n")}`;
        if (!CONV_RE.test(q("conversation")) || !/^\d{1,6}$/.test(q("n"))) throw httpError(400, "That message id is not valid.");
        return json({ reply: await cached(`p:${id}`, () => readReply(gh, `${REPLIES}/${id}.md`), 5_000) });
      }
      default: return json({ error: "Not found." }, 404);
    }
  } catch (e) {
    return errorJson(e);
  }
}
