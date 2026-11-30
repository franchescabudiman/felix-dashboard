import fs from "node:fs/promises";
import path from "node:path";
import type { Approval } from "../data/types.ts";
import { denied, felixDir, httpError, readDash, realInside, writeAtomic, writeDash } from "./felix-dir.ts";

import { BLOCKER_FILES, ID_RE, checkChoice, decisionText, parseBlocks, setStatus, toApproval, type Decision, type Origin, type RealApproval } from "./parse.ts";

export { BLOCKER_FILES, ID_RE, parseBlocks, setStatus, toApproval, type Block, type Decision, type Origin, type RealApproval } from "./parse.ts";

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
      else items.push(toApproval(b.fields, origin, b.options));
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
 * What the dashboard told Felix, per approval id. Swify's file never changes here, so this is its only record.
 * "sending": Felix is working on it (pid = this server); "sent": the run ended with no error; "unsent": it failed.
 */
const SENT = "sent-approvals.json";
export interface SentRecord { decision: Decision; choice?: string; created: string; state: "sending" | "sent" | "unsent"; at: string; pid: number; error?: string }
type Sent = Record<string, SentRecord>;

export async function readSent(): Promise<Sent> {
  let v: unknown;
  try {
    v = await readDash<unknown>(SENT, {});
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Sent;
  throw httpError(500, `The file .dashboard/${SENT} in Felix's folder is damaged (it is not valid JSON), so nothing was changed. Fix that file, then try again.`);
}

/** The record for this round of the approval: same created date and, in Felix's file, the status still matches. A reopened item gets none. */
function recordFor(sent: Sent, a: RealApproval): SentRecord | undefined {
  const r = sent[a.id];
  if (!r || r.created !== a.created || (a.origin === "felix" && a.status !== r.decision)) return undefined;
  if (r.state === "sending" && r.pid !== process.pid) return { ...r, state: "unsent", error: failed(a, "Felix did not finish.", "The dashboard stopped while Felix was working.") };
  return r;
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
/** Plain-English reason a send did not go through; for Felix's file the status is already saved. */
const failed = (a: RealApproval, head: string, why: string) => `${a.origin === "felix" ? `Status saved, but ${head}` : head} ${sentence(why)}`;

/** Items that need Franchesca: pending and not yet told, being told right now (`sending`), or failed to tell (`unsent`). */
export async function visibleApprovals() {
  const [{ items }, sent] = await Promise.all([loadApprovals(), readSent()]);
  return items.flatMap((a) => {
    const r = recordFor(sent, a);
    if (r?.state === "sending") return [{ ...a, sending: true }];
    if (r?.state === "unsent") return [{ ...a, unsent: { decision: r.decision, error: r.error ?? "Felix was not told." } }];
    return a.status === "pending" && !r ? [a] : [];
  });
}

let writing: Promise<unknown> = Promise.resolve();
/** Saves one record. Writes run one at a time so two updates never drop each other. */
function mark(a: RealApproval, decision: Decision, state: SentRecord["state"], error?: string, choice?: string) {
  const p = writing.then(async () => {
    const r: SentRecord = { decision, ...(choice ? { choice } : {}), created: a.created, state, at: new Date().toISOString(), pid: process.pid, ...(error ? { error } : {}) };
    await writeDash(SENT, { ...(await readSent()), [a.id]: r });
  });
  writing = p.catch(() => {});
  return p;
}

/**
 * Approve or reject. Felix's file: rewrite that block's status in place (atomic), then tell Felix.
 * Swify's file: never written; only tell Felix "Approved {id} (Swify)" so it relays to Swify Manager.
 * `claim` reserves the agent runner first, so nothing is written when Felix is busy.
 * Returns once Felix is clearly working; `settled` resolves when the run is over (true = told, false = failed and marked unsent).
 * `resend`: only for an id marked unsent with the same decision; sends again without writing Felix's file.
 * Throws 502 when Felix could not be told (Felix's status stays saved); `resend: true` means the unsent mark was saved.
 */
export async function decide(
  id: string,
  decision: Decision,
  claim: () => Promise<{ send(message: string): Promise<{ ended: Promise<string | undefined> }>; release(): void }>,
  resend = false,
  choice?: unknown,
) {
  const a = await findApproval(id);
  const r = recordFor(await readSent(), a);
  if (r?.state === "sending") throw httpError(409, `${id} is being sent to Felix right now.`);
  if (r?.state === "sent") throw httpError(409, `${id} was already sent to Felix (${r.decision}).`);
  if (resend && !(r?.state === "unsent" && r.decision === decision)) throw httpError(409, `There is no failed send of ${id} to repeat.`);
  // An approval with options is approved by picking one; a resend repeats the choice already saved.
  const picked = resend ? r?.choice : checkChoice(a.options ?? [], decision, choice);
  const rewrite = a.origin === "felix" && !resend;
  if (rewrite && a.status !== "pending") throw httpError(409, `${id} is already ${a.status}, not pending.`);
  if (a.origin === "swify" && a.status !== "pending") throw httpError(409, `${id} is already ${a.status} in Swify's file.`);
  const runner = await claim();
  const told = decisionText(id, decision, a.origin, picked);
  try {
    await mark(a, decision, "sending", undefined, picked);
    if (rewrite) {
      const file = await realInside(BLOCKER_FILES.felix);
      if (!file) throw httpError(404, "Felix's blockers file is missing.");
      // latin1 maps every byte to one char and back, so untouched bytes are written back exactly.
      const raw = await fs.readFile(file, "latin1");
      await writeAtomic(file, Buffer.from(setStatus(raw, id, decision, picked), "latin1"));
    }
  } catch (e) {
    runner.release();
    throw e; // a leftover "sending" mark is inert: Felix's status is still pending, so the mark no longer matches
  }
  let ended: Promise<string | undefined>;
  try {
    ({ ended } = await runner.send(told));
  } catch (e) {
    const msg = failed(a, "Felix was not told.", (e as Error).message);
    const saved = await mark(a, decision, "unsent", msg, picked).then(() => true, () => false);
    throw Object.assign(httpError(502, msg), saved ? { resend: true } : {});
  }
  // "sent" only once the run is over with no error; a late failure brings the item back as unsent.
  const settled = ended.then(async (err) => {
    await mark(a, decision, err ? "unsent" : "sent", err && failed(a, "Felix did not finish.", err), picked);
    return !err;
  }).catch(() => false);
  return { approval: a, settled, told };
}

/** Markdown of an approval's details_path: must be a .md file inside Felix's folder, never a secrets folder. */
export async function readDetails(a: Approval): Promise<string | null> {
  if (!a.detailsPath) return null;
  const abs = await realInside(a.detailsPath);
  const rel = abs ? path.relative(await fs.realpath(felixDir()), abs) : "";
  if (!abs || !abs.endsWith(".md") || denied(rel)) return null;
  return fs.readFile(abs, "utf8");
}
