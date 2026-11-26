import fs from "node:fs/promises";
import path from "node:path";
import type { Approval } from "../data/types.ts";
import { denied, felixDir, httpError, readDash, realInside, writeAtomic, writeDash } from "./felix-dir.ts";

/** Blocker files holding ```approval blocks (format: felix/CLAUDE.md, Escalation). Felix's file may be edited here; Swify's never is. */
export const BLOCKER_FILES = { felix: "memory/blockers.md", swify: "swify/memory/blockers.md" } as const;
export type Origin = keyof typeof BLOCKER_FILES;
export type Decision = "approved" | "rejected";
export type RealApproval = Approval & { origin: Origin };

const OPEN = /^[ \t]*```approval[ \t]*\r?$/;
const CLOSE = /^[ \t]*```[ \t]*\r?$/;
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** One YAML scalar: "double" or 'single' quoted, or plain with an optional trailing "  # comment". */
function scalar(raw: string): string {
  const v = raw.trim();
  const dq = v.match(/^"(?:[^"\\]|\\.)*"/);
  if (dq) {
    try {
      return JSON.parse(dq[0]);
    } catch {
      return dq[0].slice(1, -1);
    }
  }
  const sq = v.match(/^'((?:[^']|'')*)'/);
  if (sq) return sq[1].replace(/''/g, "'");
  return v.replace(/\s+#.*$/, "").trim();
}

export interface Block { fields: Record<string, string>; start: number; end: number }

/** Every closed ```approval block, with its line range. Keys keep their first value. */
export function parseBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!OPEN.test(lines[i])) continue;
    const fields: Record<string, string> = {};
    let j = i + 1;
    for (; j < lines.length && !CLOSE.test(lines[j]); j++) {
      const m = lines[j].replace(/\r$/, "").match(/^\s*([a-z_]+):(.*)$/);
      if (m && !(m[1] in fields)) fields[m[1]] = scalar(m[2]);
    }
    if (j >= lines.length) break; // unclosed block: not an approval yet
    out.push({ fields, start: i, end: j });
    i = j;
  }
  return out;
}

/**
 * Returns `text` with only the `status:` value of approval `id` changed from pending to `decision`.
 * Every other byte stays as it was. Refuses unknown, duplicated and non-pending ids.
 */
export function setStatus(text: string, id: string, decision: Decision): string {
  const hits = parseBlocks(text).filter((b) => b.fields.id === id);
  if (hits.length === 0) throw httpError(404, `No approval with id ${id}.`);
  if (hits.length > 1) throw httpError(409, `The id ${id} appears more than once, so nothing was changed. Ask Felix to fix blockers.md.`);
  const b = hits[0];
  if (b.fields.status !== "pending") throw httpError(409, `${id} is already ${b.fields.status || "missing a status"}, not pending.`);
  const lines = text.split("\n");
  const k = lines.findIndex((l, n) => n > b.start && n < b.end && /^\s*status:/.test(l));
  lines[k] = lines[k].replace(/^(\s*status:\s*)(["']?)pending\2/, `$1$2${decision}$2`);
  return lines.join("\n");
}

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;

export function toApproval(f: Record<string, string>, origin: Origin): RealApproval {
  const amount = Number(f.amount) || 0;
  const money = amount ? usd(amount) : "";
  const title = f.title || f.id;
  const created = /^\d{4}-\d{2}-\d{2}/.test(f.created ?? "") && !Number.isNaN(Date.parse(f.created)) ? new Date(f.created).toISOString() : "";
  const tell = origin === "swify" ? `Approved ${f.id} (Swify)", and Felix passes it to Swify Manager.` : `Approved ${f.id}".`;
  return {
    id: f.id,
    origin,
    title,
    project: f.project || origin,
    summary: [money, f.drafted_by && `drafted by ${f.drafted_by}`].filter(Boolean).join(" · "),
    details: [f.summary, money && `${money} total`].filter(Boolean).join(" · "),
    amount: amount || undefined,
    currency: amount ? "USD" : undefined,
    draftedBy: f.drafted_by || "felix",
    created,
    status: f.status === "approved" || f.status === "rejected" ? f.status : "pending",
    action: `${(f.summary || title).replace(/[.!?]*$/, ".")}${money ? ` Amount: ${money}.` : ""} Tells Felix "${tell}`,
    detailsPath: f.details_path || undefined,
  };
}

async function readBlockers(origin: Origin): Promise<string> {
  try {
    return await fs.readFile(path.join(/*turbopackIgnore: true*/ felixDir(), BLOCKER_FILES[origin]), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return ""; // Swify may have no blockers file yet
    throw e;
  }
}

/** All approval blocks from both files, plus blocks that are missing an id (for Settings health). */
export async function loadApprovals(): Promise<{ items: RealApproval[]; invalid: number }> {
  const items: RealApproval[] = [];
  let invalid = 0;
  for (const origin of Object.keys(BLOCKER_FILES) as Origin[]) {
    for (const b of parseBlocks(await readBlockers(origin))) {
      if (!b.fields.id || !ID_RE.test(b.fields.id) || !b.fields.status) invalid++;
      else items.push(toApproval(b.fields, origin));
    }
  }
  return { items, invalid };
}

export async function findApproval(id: string): Promise<RealApproval> {
  if (!ID_RE.test(id)) throw httpError(400, "That approval id is not valid.");
  const hits = (await loadApprovals()).items.filter((a) => a.id === id);
  if (hits.length === 0) throw httpError(404, `No approval with id ${id}.`);
  if (hits.length > 1) throw httpError(409, `The id ${id} appears more than once, so nothing was changed.`);
  return hits[0];
}

/**
 * Approve or reject. Felix's file: rewrite that block's status in place (atomic), then tell Felix.
 * Swify's file: never written; only tell Felix "Approved {id} (Swify)" so it relays to Swify Manager.
 * `claim` reserves the agent runner first, so nothing is written when Felix is busy.
 */
/** Ids Felix was told about, so nothing is sent twice (Swify's file never changes here, so this is its only record). */
const SENT = "sent-approvals.json";
export const readSent = () => readDash<Record<string, { decision: Decision; at: string }>>(SENT, {});

/**
 * `resend`: Felix's status was saved earlier but telling Felix failed; send the message again without writing.
 * Throws 502 with `resend: true` when the status is saved but Felix could not be told.
 */
export async function decide(id: string, decision: Decision, claim: () => Promise<{ send(message: string): Promise<void>; release(): void }>, resend = false) {
  const a = await findApproval(id);
  const sent = await readSent();
  if (sent[id]) throw httpError(409, `${id} was already sent to Felix (${sent[id].decision}).`);
  const rewrite = a.origin === "felix" && !(resend && a.status === decision);
  if (rewrite && a.status !== "pending") throw httpError(409, `${id} is already ${a.status}, not pending.`);
  if (a.origin === "swify" && a.status !== "pending") throw httpError(409, `${id} is already ${a.status} in Swify's file.`);
  const runner = await claim();
  const word = decision === "approved" ? "Approved" : "Rejected";
  try {
    if (rewrite) {
      const file = await realInside(BLOCKER_FILES.felix);
      if (!file) throw httpError(404, "Felix's blockers file is missing.");
      // latin1 maps every byte to one char and back, so untouched bytes are written back exactly.
      const raw = await fs.readFile(file, "latin1");
      await writeAtomic(file, Buffer.from(setStatus(raw, id, decision), "latin1"));
    }
  } catch (e) {
    runner.release();
    throw e;
  }
  try {
    await runner.send(a.origin === "felix" ? `${word} ${id}` : `${word} ${id} (Swify)`);
  } catch (e) {
    const why = (e as Error).message;
    if (a.origin === "felix") throw Object.assign(httpError(502, `Status saved, but Felix was not told: ${why}`), { resend: true });
    throw httpError(502, `Felix was not told: ${why} Nothing was saved, so you can try again.`);
  }
  await writeDash(SENT, { ...(await readSent()), [id]: { decision, at: new Date().toISOString() } });
  return a;
}

/** Markdown of an approval's details_path: must be a .md file inside Felix's folder, never a secrets folder. */
export async function readDetails(a: Approval): Promise<string | null> {
  if (!a.detailsPath) return null;
  const abs = await realInside(a.detailsPath);
  const rel = abs ? path.relative(await fs.realpath(felixDir()), abs) : "";
  if (!abs || !abs.endsWith(".md") || denied(rel)) return null;
  return fs.readFile(abs, "utf8");
}
