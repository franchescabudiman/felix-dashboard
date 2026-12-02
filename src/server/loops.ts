import fs from "node:fs/promises";
import { FLOWCHART, LOOP_DIRS, LOOP_HUBS, buildFeed, darkHtml, isLoopNotePath, setReview, type LoopFeed } from "./loop-notes.ts";
import { felixFile, httpError, readFelix, writeAtomic } from "./felix-dir.ts";

/** The only paths Mac mode opens for this page: the loop folders, note files directly inside them, the hubs and the flowchart. */
const LOOP_PATH = { test: (p: string) => p === FLOWCHART || Object.values(LOOP_HUBS).includes(p) || Object.values(LOOP_DIRS).includes(p) || isLoopNotePath(p) };
/** The only files Mac mode writes: a note directly inside a loop folder (never a hub, the flowchart or a folder). */
const LOOP_NOTE = { test: isLoopNotePath };
/** No symlink is ever followed (felixFile); a folder or unreadable file reads as missing. */
const read = (rel: string) => readFelix(rel, LOOP_PATH).catch(() => null);

let writing: Promise<unknown> = Promise.resolve();
/**
 * Mac mode: flips one loop note's review line (atomic rewrite, like the approvals write). Runs one at a time so two clicks
 * never read the same file. shortcut: no check against Felix editing the file in the same instant (the cloud path has a sha check); add one if that ever shows up.
 */
export async function reviewNote(rel: unknown, action: unknown) {
  if (!isLoopNotePath(rel)) throw httpError(400, "That is not a Swify loop note, so nothing was changed.");
  if (action !== "reviewed" && action !== "pending") throw httpError(400, "Action must be reviewed or pending.");
  const p = writing.then(async () => {
    const abs = await felixFile(rel, LOOP_NOTE); // no symlink anywhere on the way
    if (!abs) throw httpError(404, "Note not found.");
    // latin1 maps every byte to one char and back, so untouched bytes are written back exactly.
    const text = setReview(await fs.readFile(abs, "latin1"), action);
    await writeAtomic(abs, Buffer.from(text, "latin1"));
    return { ok: true, review: action };
  });
  writing = p.catch(() => {});
  return p;
}

/** Mac mode: the published flowchart (dark, ready for the iframe), or null when it is not in Felix's folder yet. */
export async function flowchart() {
  const html = await read(FLOWCHART);
  return html === null ? null : darkHtml(html);
}

/** Mac mode: loop notes and hub notes from Felix's folder. Only the loop folders and the two hub notes are read. */
export async function loopFeed(): Promise<LoopFeed> {
  return buildFeed(async (dir) => {
    const abs = await felixFile(dir, LOOP_PATH);
    return abs ? fs.readdir(abs).catch(() => []) : [];
  }, read);
}
