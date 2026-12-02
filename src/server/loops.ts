import fs from "node:fs/promises";
import path from "node:path";
import { FLOWCHART, buildFeed, darkHtml, isLoopNotePath, setReview, type LoopFeed } from "./loop-notes.ts";
import { felixDir, httpError, realInside, writeAtomic } from "./felix-dir.ts";

/** Real path of `rel` in Felix's folder only if no symlink is on the way (its real path is exactly the path asked for). */
const plain = async (rel: string) => {
  const abs = await realInside(rel);
  return abs && path.relative(await fs.realpath(felixDir()), abs) === path.normalize(rel) ? abs : null;
};
const read = async (rel: string) => {
  const abs = await plain(rel);
  return abs ? fs.readFile(abs, "utf8").catch(() => null) : null;
};

let writing: Promise<unknown> = Promise.resolve();
/**
 * Mac mode: flips one loop note's review line (atomic rewrite, like the approvals write). Runs one at a time so two clicks
 * never read the same file. shortcut: no check against Felix editing the file in the same instant (the cloud path has a sha check); add one if that ever shows up.
 */
export async function reviewNote(rel: unknown, action: unknown) {
  if (!isLoopNotePath(rel)) throw httpError(400, "That is not a Swify loop note, so nothing was changed.");
  if (action !== "reviewed" && action !== "pending") throw httpError(400, "Action must be reviewed or pending.");
  const p = writing.then(async () => {
    const abs = await plain(rel);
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
    const abs = await realInside(dir);
    return abs ? fs.readdir(abs).catch(() => []) : [];
  }, read);
}
