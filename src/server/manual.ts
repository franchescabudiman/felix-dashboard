import fs from "node:fs/promises";
import path from "node:path";
import { felixDir, httpError, readDash, writeDash } from "./felix-dir.ts";
import { BLOCKER_FILES, ID_RE, toManual, type ManualItem } from "./parse.ts";

/**
 * Manual work on the Mac: ```manual blocks in Felix's blockers.md (cloud Felix writes them; FELIX local sets their status).
 * "Run on this Mac" hands one to the local runner. The dashboard never edits the block: what it told Felix is kept in
 * .dashboard/sent-manual.json with the same sending / sent / unsent rules as approvals.
 * shortcut: the Mac sees new items only after its Felix folder has pulled from GitHub; add a pull here if that lag hurts.
 */
const SENT = "sent-manual.json";
interface SentRecord { created: string; state: "sending" | "sent" | "unsent"; at: string; pid: number; error?: string }
export type MacManual = ManualItem & { sending?: boolean; sent?: boolean; unsent?: string };

export async function loadManual() {
  const text = await fs.readFile(path.join(/*turbopackIgnore: true*/ felixDir(), BLOCKER_FILES.felix), "utf8").catch(() => "");
  return toManual(text);
}

async function readSent(): Promise<Record<string, SentRecord>> {
  const v = await readDash<unknown>(SENT, {}).catch(() => null);
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, SentRecord>;
  throw httpError(500, `The file .dashboard/${SENT} in Felix's folder is damaged, so nothing was sent. Fix or remove that file, then try again.`);
}

/** The record for this round of the item (same created date); a "sending" left by a stopped server counts as unsent. */
function recordFor(sent: Record<string, SentRecord>, m: ManualItem): SentRecord | undefined {
  const r = sent[m.id];
  if (!r || r.created !== m.created) return undefined;
  return r.state === "sending" && r.pid !== process.pid ? { ...r, state: "unsent", error: "The dashboard stopped while Felix was working on it." } : r;
}

/** Every item that is not done, with what this Mac told Felix about it. */
export async function visibleManual(): Promise<MacManual[]> {
  const [{ items }, sent] = await Promise.all([loadManual(), readSent()]);
  return items.filter((m) => m.status !== "done").map((m) => {
    const r = recordFor(sent, m);
    return { ...m, ...(r?.state === "sending" ? { sending: true } : r?.state === "sent" ? { sent: true } : r?.state === "unsent" ? { unsent: r.error ?? "Felix was not told." } : {}) };
  });
}

let writing: Promise<unknown> = Promise.resolve();
function mark(m: ManualItem, state: SentRecord["state"], error?: string) {
  const p = writing.then(async () => writeDash(SENT, { ...(await readSent()), [m.id]: { created: m.created, state, at: new Date().toISOString(), pid: process.pid, ...(error ? { error } : {}) } }));
  writing = p.catch(() => {});
  return p;
}

/** The only text sent to Felix: the id and the handoff path, both validated by toManual. */
export const manualMessage = (m: ManualItem) =>
  `Manual work ${m.id}: follow ${m.handoff}. Set its status in memory/blockers.md to picked-up now, then to done or blocked when you finish, and record the result in today's log under "Local lane".`;

/**
 * Hands a waiting item to the local runner. Refuses unknown, duplicated, not-waiting and already-sent items.
 * `resend` only repeats a failed send. Returns once Felix is clearly working; `settled` marks sent or unsent at the end.
 */
export async function runManual(id: string, claim: () => Promise<{ send(message: string): Promise<{ ended: Promise<string | undefined> }>; release(): void }>, resend = false) {
  if (!ID_RE.test(id)) throw httpError(400, "That id is not valid.");
  const hits = (await loadManual()).items.filter((m) => m.id === id);
  if (hits.length === 0) throw httpError(404, `No manual work with id ${id}.`);
  if (hits.length > 1) throw httpError(409, `The id ${id} appears more than once, so nothing was sent.`);
  const m = hits[0];
  if (m.status !== "waiting") throw httpError(409, `${id} is already ${m.status}.`);
  const r = recordFor(await readSent(), m);
  if (r?.state === "sending" || r?.state === "sent") throw httpError(409, `${id} was already handed to Felix on this Mac.`);
  if (resend !== (r?.state === "unsent")) throw httpError(409, resend ? `There is no failed send of ${id} to repeat.` : `${id} failed to send before. Use Tell Felix again.`);
  const runner = await claim();
  try {
    await mark(m, "sending");
  } catch (e) {
    runner.release();
    throw e;
  }
  let ended: Promise<string | undefined>;
  try {
    ({ ended } = await runner.send(manualMessage(m)));
  } catch (e) {
    const msg = `Felix was not told. ${(e as Error).message}`;
    const saved = await mark(m, "unsent", msg).then(() => true, () => false);
    throw Object.assign(httpError(502, msg), saved ? { resend: true } : {});
  }
  const settled = ended.then(async (err) => {
    await mark(m, err ? "unsent" : "sent", err && `Felix did not finish. ${err}`);
    return !err;
  }).catch(() => false);
  return { item: m, settled };
}
