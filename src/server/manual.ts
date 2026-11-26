import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { felixDir, httpError, readDash, writeDash } from "./felix-dir.ts";
import { BLOCKER_FILES, ID_RE, toManual, type ManualItem } from "./parse.ts";

/**
 * Manual work on the Mac: ```manual blocks in Felix's blockers.md (cloud Felix writes them; FELIX local sets their status).
 * "Run on this Mac" hands one to the local runner. The dashboard never edits the block: what it told Felix is kept in
 * .dashboard/sent-manual.json with the same sending / sent / unsent rules as approvals.
 * New items come from cloud Felix through GitHub, so the list first pulls Felix's folder (see pullFelix).
 */
const SENT = "sent-manual.json";
interface SentRecord { created: string; state: "sending" | "sent" | "unsent"; at: string; pid: number; error?: string }
export type MacManual = ManualItem & { sending?: boolean; sent?: boolean; unsent?: string };

/**
 * `git pull --ff-only` in Felix's folder, at most once a minute (or every 10 s when the user presses "Check for new
 * work"). Never merges or overwrites: if the pull cannot fast-forward (local changes, offline), the copy on disk is
 * used and the reason is shown. No shell; git may not prompt for a password.
 */
let pulled: { at: number; error?: string; running?: Promise<void> } = { at: 0 };
export function pullFelix(force = false): Promise<{ at: number; error?: string }> {
  if (pulled.running) return pulled.running.then(() => pulled);
  if (Date.now() - pulled.at < (force ? 10_000 : 60_000)) return Promise.resolve(pulled);
  const running = new Promise<void>((done) => {
    execFile("git", ["-C", felixDir(), "pull", "--ff-only", "-q"], { timeout: 20_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (err, _out, stderr) => {
      const why = String(stderr || (err as NodeJS.ErrnoException | null)?.code || err?.message || "").trim().split("\n")[0].replace(/^(fatal|error):\s*/i, "").slice(0, 160);
      pulled = { at: Date.now(), ...(err ? { error: why ? (/[.!?]$/.test(why) ? why : `${why}.`) : "git pull failed." } : {}) };
      done();
    });
  });
  pulled = { ...pulled, running };
  return running.then(() => pulled);
}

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

/** Every item that is not done, with what this Mac told Felix about it, after pulling new work from GitHub. */
export async function visibleManual(force = false): Promise<{ items: MacManual[]; checked: { at: string; error?: string } }> {
  const pull = await pullFelix(force);
  const [{ items }, sent] = await Promise.all([loadManual(), readSent()]);
  const checked = { at: new Date(pull.at).toISOString(), ...(pull.error ? { error: pull.error } : {}) };
  return { checked, items: items.filter((m) => m.status !== "done").map((m) => {
    const r = recordFor(sent, m);
    return { ...m, ...(r?.state === "sending" ? { sending: true } : r?.state === "sent" ? { sent: true } : r?.state === "unsent" ? { unsent: r.error ?? "Felix was not told." } : {}) };
  }) };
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
