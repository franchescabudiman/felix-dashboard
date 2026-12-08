import { validateEntry, type ScheduleEntry } from "../data/schedule-spec.ts";
import { LANES, laneOf, type Approval, type Conversation, type Lane } from "../data/types.ts";
import {
  BLOCKER_FILES, DETAILS_PATH, WORKFLOWS_FILE, HANDOFF_RE, NOTE_PATH, ID_RE, checkChoice, decisionText, derive, fromSnapshot, httpError, parseBlocks, parseLines, parseProgress, safeRel, setStatus, toApproval, toGraph,
  toManual, toSchedule, upcoming, type Block, type Decision, type Origin, type Raw, type Snapshot,
} from "../server/parse.ts";
import { FLOWCHART, buildFeed, darkHtml, isLoopNotePath, setReview } from "../server/loop-notes.ts";
import { github, toBin, utf8, type GhEnv, type GitHub } from "./github.ts";
import { newestFirst } from "../lib/time.ts";

/**
 * The cloud dashboard's API (/api/cloud/*). Runs in the Cloudflare Pages worker (src/cloud/entry.ts, behind Access) and,
 * on the Mac, behind the loopback-only Next route src/app/api/cloud/[...path]/route.ts. Web APIs only.
 * It reads Felix's private repo and writes only: the `status:` line of a Felix approval, the dashboard inbox
 * (memory/inbox/chat.md), schedules.json and the `- review:` line of a Swify loop note. Swify's other files are never written. It never calls a model; a chat message
 * may wake Felix's main lane through its routine trigger (the user pressed Send); the message text is never sent there.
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
const DASH = "dashboard: ";
const INBOX = "memory/inbox/chat.md";
const REPLIES = "memory/inbox/replies";
const STATUS = "memory/inbox/status";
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
    const m = c.message.match(/^dashboard: (Approved|Rejected) ([A-Za-z0-9._-]+)(?: \((?:Swify|choice \w+|Swify, choice \w+)\))?(?:\s+created: (\S+))?/);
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
      else items.push({ ...toApproval(b.fields, origin, b.options), resolved: b.resolved });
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
  const a = toApproval(b.fields, origin, b.options);
  const created = a.created.slice(0, 10);
  const r = recs.get(id);
  if (r && r.created === created && (origin === "swify" || a.status === r.decision)) throw httpError(409, `${id} was already ${r.decision} from the dashboard.`);
  if (a.status !== "pending") throw httpError(409, `${id} is already ${a.status}, not pending.`);
  const choice = checkChoice(b.options, decision, body.choice);
  const told = decisionText(id, decision, origin, choice);
  const message = `${DASH}${told}\n\ncreated: ${created}`;
  // Felix's file: only that block's status line changes (setStatus keeps every other byte). Swify's file: never written;
  // the decision goes to the dashboard inbox for Felix to relay to Swify Manager, as on the Mac.
  const saved = origin === "felix"
    ? await gh.put(BLOCKER_FILES.felix, setStatus(file!.bin, id, decision, choice), file!.sha, message)
    : await appendTurn(gh, { conversation: ACTIONS_ID, via: "note", status: "noted", text: told }, message);
  return { ok: true, origin, sent: told, at: saved.at };
}

// ---------- Inbox: chat turns and Felix's reply files ----------

/**
 * memory/inbox/chat.md holds one ```turn block per message:
 *   id (<conversation>-<n>), conversation, n, at, via (note; older turns may say routine), status (noted),
 *   lane (felix | swify | local | routine; missing means felix, or routine on a via: routine turn; every turn of a conversation has the first turn's lane),
 *   woke (when the main lane was poked to answer now), reply (memory/inbox/replies/<id>.md), text (JSON string)
 * The main-lane Felix answers each "noted" turn by writing its reply file: at its next turn, or at once when woken.
 */
export interface Turn { id: string; conversation: string; n: number; at: string; lane: Lane; via: "routine" | "note"; status: string; session_url?: string; woke?: string; reply: string; text: string }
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

/** A turn with no `lane:` line: routine reports (via: routine) are the Routines lane, everything else Felix's. */
const defaultLane = (via?: string): Lane => (via === "routine" ? "routine" : "felix");
// The default lane is left out, so turns written before lanes existed stay byte for byte the same.
const turnText = (t: Turn) => ["```turn", ...Object.entries(t).filter(([k, v]) => v !== undefined && v !== "" && !(k === "lane" && v === defaultLane(t.via))).map(([k, v]) => `${k}: ${k === "text" ? JSON.stringify(v) : v}`), "```"].join("\n");

export function parseTurns(text: string): Turn[] {
  return parseBlocks(text, "turn").flatMap(({ fields: f }) =>
    CONV_RE.test(f.conversation ?? "") && /^\d+$/.test(f.n ?? "")
      ? [{ id: f.id, conversation: f.conversation, n: Number(f.n), at: f.at, lane: f.lane ? laneOf(f.lane) : defaultLane(f.via), via: f.via === "routine" ? "routine" : "note", status: f.status, session_url: f.session_url || undefined, woke: f.woke || undefined, reply: f.reply, text: f.text ?? "" } as Turn]
      : []);
}

/** Rewrites the inbox with `turns` (oldest dropped past 200; git history keeps them). */
const inboxText = (turns: Turn[]) => HEADER.replace("DATE", new Date().toISOString().slice(0, 10)) + "\n" + turns.slice(-KEEP_TURNS).map(turnText).join("\n\n") + "\n";

/**
 * Adds a turn (n = next in its conversation) with a sha-checked commit. Appends are safe to redo, so a clash with a
 * Felix commit is retried twice from a fresh read.
 */
async function appendTurn(gh: GitHub, t: Omit<Turn, "id" | "n" | "at" | "reply" | "lane"> & { lane?: Lane }, message: string, rateCheck?: (turns: Turn[]) => void) {
  for (let attempt = 0; ; attempt++) {
    const file = await gh.file(INBOX);
    const turns = file ? parseTurns(utf8(file.bin)) : [];
    rateCheck?.(turns);
    const n = Math.max(0, ...turns.filter((x) => x.conversation === t.conversation).map((x) => x.n)) + 1;
    const id = `${t.conversation}-${n}`;
    // A follow-up stays in its thread's lane, whatever the page says.
    const lane = turns.find((x) => x.conversation === t.conversation)?.lane ?? t.lane ?? "felix";
    const turn: Turn = { id, conversation: t.conversation, n, at: new Date().toISOString(), lane, via: t.via, status: t.status, reply: `${REPLIES}/${id}.md`, text: t.text };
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
      return await gh.put(INBOX, toBin(inboxText(turns.map((t) => (t.id === id ? { ...t, ...patch } : t)))), file!.sha, `${DASH}chat ${id} ${Object.keys(patch).join(" ")}`);
    } catch (e) {
      if ((e as { status?: number }).status !== 409 || attempt >= 2) throw e;
    }
  }
}

const stripFront = (md: string) => md.replace(/^---\n[\s\S]*?\n---\n?/, "").trim();
const readReply = (gh: GitHub, path: string, ms?: number) => gh.text(path, ms).then((t) => (t === null ? null : stripFront(t)));
/** Reply text by blob sha: a reply is read from GitHub only when it is new or changed. shortcut: keeps the last 500, plenty for 150 shown. */
const replyBySha = new Map<string, string>();
async function replyAt(gh: GitHub, path: string, sha: string): Promise<string> {
  const hit = replyBySha.get(sha);
  if (hit !== undefined) return hit;
  const f = await gh.file(path); // its own sha, so a reply changed since the listing is stored under the right key
  if (!f) return "";
  const text = stripFront(utf8(f.bin));
  replyBySha.set(f.sha, text);
  if (replyBySha.size > 500) replyBySha.delete(replyBySha.keys().next().value!);
  return text;
}
/** How long the page may see an older copy of a thing Felix just pushed (a reply, a status line, the inbox). */
const FRESH_MS = 2_000;

const WAKES_PER_HOUR = 30; // Claude's limit per routine

/** "ready", "" (not set up at all: plain notes), or why a half-done setup cannot wake Felix. */
function wakeSetup(env: Env): string {
  if (!env.ROUTINE_ID && !env.ROUTINE_FIRE_TOKEN) return "";
  if (!env.ROUTINE_ID || !/^[A-Za-z0-9_-]{1,100}$/.test(env.ROUTINE_ID)) return "Wake-up not set up: ROUTINE_ID is missing or not a valid routine id";
  if (!env.ROUTINE_FIRE_TOKEN) return "Wake-up not set up: ROUTINE_FIRE_TOKEN is missing";
  return "ready";
}

/**
 * Pokes Felix's main lane through its routine's API trigger (POST /v1/claude_code/routines/{id}/fire). The body only
 * names the inbox turn, never the message: the main lane reads memory/inbox/chat.md itself. The token stays here; it is
 * never returned or logged. Whatever the reply contains (a session link or not) is ignored: the answer comes as a file.
 */
async function wake(env: Env, turnId: string): Promise<void> {
  const base = (env.ROUTINE_API || "https://api.anthropic.com").replace(/\/$/, "");
  const res = await fetch(`${base}/v1/claude_code/routines/${encodeURIComponent(env.ROUTINE_ID!)}/fire`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.ROUTINE_FIRE_TOKEN}`, "anthropic-version": "2026-10-21", "content-type": "application/json" },
    body: JSON.stringify({ text: `dashboard note ${turnId}` }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!res?.ok) throw new Error(res ? `Claude answered ${res.status}` : "Claude could not be reached");
}

/**
 * Sends a chat message: always saved first as a note in Felix's inbox (sha-checked commit). If the wake-up trigger is
 * set (ROUTINE_ID + ROUTINE_FIRE_TOKEN), it then pokes the main lane so it answers now. Fail-safe: if the poke is off,
 * over the hourly limit or fails, the note stays and Felix answers at its next turn, and the reply says which.
 */
async function send(gh: GitHub, env: Env, body: Record<string, unknown>) {
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const conversation = String(body.conversationId ?? "");
  if (!message) throw httpError(400, "Type a message first.");
  if (message.length > MAX_MESSAGE) throw httpError(413, `Keep messages under ${MAX_MESSAGE.toLocaleString("en-US")} characters.`);
  if (!CONV_RE.test(conversation) || conversation === ACTIONS_ID) throw httpError(400, "That conversation id is not valid.");
  let hourCount = 0;
  const count = (turns: Turn[]) => void (hourCount = turns.filter((x) => x.woke && Date.now() - Date.parse(x.woke) < 3_600_000).length);
  if (body.lane !== undefined && !(LANES as readonly unknown[]).includes(body.lane)) throw httpError(400, "That lane is not valid.");
  const { turn } = await appendTurn(gh, { conversation, lane: laneOf(body.lane), via: "note", status: "noted", text: message }, `${DASH}note ${conversation}`, count);
  const out = { turn: { id: turn.id, n: turn.n, reply: turn.reply } };
  const setup = wakeSetup(env);
  if (setup !== "ready") return { state: "noted", ...out, ...(setup ? { why: `${setup}.` } : {}) };
  if (hourCount >= WAKES_PER_HOUR) return { state: "noted", ...out, why: `Felix was woken ${WAKES_PER_HOUR} times in the last hour, Claude's limit.` };
  try {
    await wake(env, turn.id);
  } catch (e) {
    return { state: "noted", ...out, why: `Felix could not be woken (${(e as Error).message}).` };
  }
  // shortcut: if this bookkeeping commit fails, the hourly count misses one wake; Claude still enforces its own limit.
  await updateTurn(gh, turn.id, { woke: new Date().toISOString() }).catch(() => {});
  return { state: "woke", ...out };
}

async function history(gh: GitHub, env: Env): Promise<Conversation[]> {
  const main = mainSession(env);
  // Each call costs 2 GitHub reads (inbox, reply listing) plus one per new or changed reply: the listing gives every blob sha.
  const [text, files] = await Promise.all([gh.text(INBOX, FRESH_MS), gh.listed(REPLIES, FRESH_MS)]);
  const turns = parseTurns(text ?? "");
  const shas = new Map(files.map((f) => [`${REPLIES}/${f.name}`, f.sha]));
  const convs = new Map<string, Turn[]>();
  for (const t of turns) convs.set(t.conversation, [...(convs.get(t.conversation) ?? []), t]);
  // shortcut: the newest 15 threads across all lanes (each costs reply reads); raise it or read per lane if a quiet lane drops off.
  const latest = [...convs.values()].sort((a, b) => Date.parse(b.at(-1)!.at) - Date.parse(a.at(-1)!.at)).slice(0, 15);
  return Promise.all(latest.map(async (ts) => {
    const messages: Conversation["messages"] = [];
    let reply = ""; // the last turn's; an empty reply file still counts as waiting
    for (const t of ts.slice(-10)) {
      messages.push({ role: "user", text: t.text });
      const sha = shas.get(t.reply);
      reply = sha ? await replyAt(gh, t.reply, sha).catch(() => "") : "";
      if (reply) messages.push({ role: "felix", text: reply });
      else if (t.status === "failed") messages.push({ role: "felix", text: "Not sent: Felix was not started for this message." });
      else if (t.via === "routine") messages.push({ role: "felix", text: "No reply yet.", ...(t.session_url ? { href: t.session_url } : {}) }); // older turns
      else messages.push({ role: "felix", text: "Waiting for Felix. Felix answers at its next turn.", ...(main ? { href: main, linkText: "Open in Claude" } : {}) });
    }
    const first = ts[0], last = ts.at(-1)!;
    const status = reply || last.status === "failed" ? "answered" : "waiting";
    return { id: first.conversation, title: first.conversation === ACTIONS_ID ? "Approvals and retries" : first.text.slice(0, 48), lane: first.lane, status, ...(status === "waiting" ? { waitingTurn: last.n } : {}), updated: last.at, messages };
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

/**
 * Felix's backup copies each machine's hook event log and usage snapshot to outputs/dashboard/, one file per machine
 * or cloud session (events-<lane>.jsonl, usage-<lane>.json), so lanes never edit the same file. These are merged here.
 * The older single files (events.jsonl, usage.json) still count. See docs/felix-hooks.md.
 */
const DASH_DIR = "outputs/dashboard";
const EVENT_FILE = /^events(-[A-Za-z0-9._-]+)?\.jsonl$/;
const USAGE_FILE = /^usage(-[A-Za-z0-9._-]+)?\.json$/;
// Cloud files are named <kind>-cloud-<YYYYMMDD>-<session>. Every file with the newest date is read (within a day the
// order is only the random session id, so the live main lane could be any of them), then older days, newest first, up
// to 12 files in all. The Mac's own file and the older single files are always read.
// shortcut: cloud files from more than 12 files back are ignored. They pile up one per session per day in
// outputs/dashboard/; clearing old ones is a deletion, so it needs Franchesca's OK.
// shortcut: at most 30 cloud files are read, to protect the GitHub read budget. GitHub's folder listing has no change
// times, so if more than 30 sessions share the newest date, 30 are picked by session id and the main lane's file can
// be missed; upgrade by having backup.sh give the main lane a fixed name if wake-up sessions ever get that busy.
const MAX_FILES = 12;
const CAP_FILES = 30;
const NO_EVENTS = "No live activity yet: Felix's activity log isn't switched on in the cloud.";

async function shared(gh: GitHub, re: RegExp) {
  const all = (await gh.list(DASH_DIR)).filter((n) => re.test(n));
  // Within a day the order is the session id, which says nothing; that is fine because every newest-day file is read.
  const cloud = newestFirst(all.filter((n) => /-cloud-/.test(n)), (n) => n.match(/-cloud-(\d{8})-/)?.[1] ?? "", (a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const newest = cloud[0]?.match(/-cloud-(\d{8})-/)?.[1];
  const picked = cloud.filter((n, i) => i < MAX_FILES || n.includes(`-cloud-${newest}-`)).slice(0, CAP_FILES);
  const names = [...all.filter((n) => !/-cloud-/.test(n)), ...picked];
  return (await Promise.all(names.map((n) => gh.text(`${DASH_DIR}/${n}`)))).filter((t): t is string => t !== null);
}

async function log(gh: GitHub) {
  const texts = await shared(gh, EVENT_FILE);
  if (!texts.length) return { missing: NO_EVENTS }; // a calm empty state, not an error (no red console noise)
  // One session writes a new dated file each day with the same tail, so identical lines are counted once.
  const lines = [...new Set(texts.flatMap((t) => t.split("\n")))].join("\n");
  const events = parseLines(lines).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const { lastEvent: _l, ...d } = derive(events);
  // Approvals decided here today, too (the Mac logs its own as events).
  const today = new Date().toDateString();
  d.stats.approvals += [...(await decisions(gh)).values()].filter((r) => new Date(r.at).toDateString() === today).length;
  return d;
}

async function usage(gh: GitHub) {
  const snaps = (await shared(gh, USAGE_FILE)).flatMap((raw) => {
    try {
      const s = JSON.parse(raw) as Snapshot;
      return s?.ts && (s.five_hour || s.seven_day) ? [s] : [];
    } catch {
      return [];
    }
  });
  const s = snaps.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0];
  if (!s) return { missing: "No usage numbers in the cloud yet: they come from the Mac's Claude Code status line." };
  return { ...fromSnapshot(s), estimated: true }; // always an estimate here: a copy from the last backup
}

async function health(gh: GitHub, env: Env) {
  const safe = async (f: () => Promise<{ ok: boolean; reason: string }>) => f().catch((e: Error) => ({ ok: false, reason: e.message || "Could not be read." }));
  const repo = await safe(async () => ((await gh.text("CLAUDE.md")) !== null ? { ok: true, reason: "" } : { ok: false, reason: "The repo has no CLAUDE.md. Check GITHUB_REPO." }));
  const events = await safe(async () => ((await shared(gh, EVENT_FILE)).length ? { ok: true, reason: "From Felix's last backup." } : { ok: false, reason: NO_EVENTS }));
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
    safe(async () => ("missing" in (await usage(gh)) ? { ok: false, reason: "No usage numbers in the cloud yet: they come from the Mac's Claude Code status line." } : { ok: true, reason: "Estimate from Felix's last backup, shown as est." })),
  ]);
  const setup = wakeSetup(env);
  return {
    dir: `GitHub · ${env.GITHUB_REPO || "franchescabudiman/felix"} (${gh.branch})`, ok: repo.ok, reason: repo.reason,
    sources: {
      knowledge, approvals, tasks: events, subagents: events, activity: events, stats: events, schedules: sched, calendar: cal, usage: use,
      conversations: setup === "ready"
        ? { ok: true, reason: "Each message goes to Felix's inbox and Felix is woken to answer it; replies appear here." }
        : setup
        ? { ok: false, reason: `${setup}. Messages are saved and Felix answers at its next turn.` }
        : { ok: true, reason: `Messages go to Felix's inbox; Felix answers at its next turn and the reply appears here.${mainSession(env) ? "" : " Add MAIN_SESSION_URL to show Open in Claude."}` },
    },
  };
}

// ---------- Businesses (Swify loop results and flowchart) ----------

/** Reads only the two loop folders, the two hub notes and the flowchart file (allowlist in src/server/loop-notes.ts). */
const loopFeed = (gh: GitHub) => buildFeed((dir) => gh.list(dir), (path) => gh.text(path));

/**
 * Flips one loop note's review line with a sha-checked commit on main. Only the loop note allowlist is writable; the
 * server re-validates the path and action. On a conflict (Felix committed in between) it re-reads and retries once.
 */
async function reviewNote(gh: GitHub, body: Record<string, unknown>) {
  const { path, action } = body;
  if (typeof path !== "string" || !safeRel(path, { test: isLoopNotePath })) throw httpError(400, "That is not a Swify loop note, so nothing was changed.");
  if (action !== "reviewed" && action !== "pending") throw httpError(400, "Action must be reviewed or pending.");
  for (let retried = false; ; retried = true) {
    const f = await gh.file(path);
    if (!f) throw httpError(404, "Note not found.");
    const next = setReview(f.bin, action);
    try {
      const saved = await gh.put(path, next, f.sha, `${DASH}${action === "reviewed" ? "Reviewed" : "Review pending"} ${path}`);
      return { ok: true, review: action, at: saved.at };
    } catch (e) {
      if (retried || (e as { status?: number }).status !== 409) throw e;
    }
  }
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
        const md = a?.detailsPath && safeRel(a.detailsPath, DETAILS_PATH) ? await gh.text(a.detailsPath) : null;
        if (md === null) throw httpError(404, "No details file for that approval.");
        return json({ markdown: md });
      }
      case "GET /manual": {
        const { items } = toManual((await gh.text(BLOCKER_FILES.felix)) ?? "");
        return json(items.filter((m) => m.status !== "done"));
      }
      case "GET /manual/details": {
        const m = toManual((await gh.text(BLOCKER_FILES.felix)) ?? "").items.find((x) => x.id === q("id"));
        const md = m && safeRel(m.handoff, HANDOFF_RE) ? await gh.text(m.handoff) : null;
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
        const path = rel.startsWith("swify/memory/") ? rel : `memory/${rel}`;
        const md = safeRel(path, NOTE_PATH) ? await gh.text(path) : null;
        if (md === null) throw httpError(404, "Note not found.");
        return json({ markdown: md });
      }
      case "GET /businesses/flowchart": {
        const html = await gh.text(FLOWCHART);
        return json({ html: html === null ? null : darkHtml(html) });
      }
      case "GET /businesses/loops": return json(await loopFeed(gh));
      case "POST /businesses/review": return json(await reviewNote(gh, body));
      case "GET /workflows": {
        const raw = await gh.text(WORKFLOWS_FILE);
        if (raw === null) throw httpError(404, "workflows.json is missing. Run python3 scripts/build-workflows.py in Felix's folder.");
        return json(JSON.parse(raw));
      }
      case "GET /schedules": return json((await schedules(gh)).entries.map(toSchedule));
      case "POST /schedules": return json(await addSchedule(gh, body));
      case "GET /calendar": return json(await calendar(env, Math.min(10, Math.max(1, Number(q("limit")) || 3))));
      case "GET /usage": return json(await usage(gh));
      case "GET /log": return json(await log(gh));
      case "GET /chat/history": return json(await history(gh, env));
      case "GET /chat/config": return json({ mainSessionUrl: mainSession(env), routine: wakeSetup(env) === "ready" });
      case "POST /chat/send": return json(await send(gh, env, body));
      case "GET /chat/reply": {
        const id = `${q("conversation")}-${q("n")}`;
        if (!CONV_RE.test(q("conversation")) || !/^\d{1,6}$/.test(q("n"))) throw httpError(400, "That message id is not valid.");
        return json({ reply: await readReply(gh, `${REPLIES}/${id}.md`, FRESH_MS) });
      }
      case "GET /chat/status": {
        if (!CONV_RE.test(q("conversation")) || !/^\d{1,6}$/.test(q("n"))) throw httpError(400, "That message id is not valid.");
        return json({ status: parseProgress(await gh.text(`${STATUS}/${q("conversation")}-${q("n")}.json`, FRESH_MS)) });
      }
      default: return json({ error: "Not found." }, 404);
    }
  } catch (e) {
    return errorJson(e);
  }
}
